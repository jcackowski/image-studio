import type { AccountUsage, UsageEntry } from '#lib/types.ts';
import { apiKey, folder, queued } from '#lib/data/context.ts';
import { readText } from '#lib/data/folder.ts';
import { openrouter } from '#lib/data/openrouter.ts';
import { checkUsageLine } from '#lib/data/validate.ts';

/**
 * Append-only log of OpenRouter calls, one JSON object per line, created by the first call. It is kept apart
 * from the result records so spending stays on record after results are deleted or the trash is emptied.
 */
const FILE = 'usage/usage.jsonl';

/** Checks a line and adds it to the log. Never throws: usage tracking must never break a generation or cleanup. */
export async function recordUsage(entry: UsageEntry): Promise<void> {
	try {
		const line = JSON.stringify(checkUsageLine(entry));
		await queued(() => folder().append(FILE, `${line}\n`));
	} catch (e) {
		console.warn(`A usage line wasn't logged: ${(e as Error).message}`);
	}
}

/** Every line of the log that passes its check; a damaged line, or one made by another version of the app, is skipped. */
export async function readUsage(): Promise<UsageEntry[]> {
	const text = (await readText(folder(), FILE)) ?? '';
	const out: UsageEntry[] = [];
	for (const line of text.split('\n')) {
		if (!line.trim()) continue;
		try {
			out.push(checkUsageLine(JSON.parse(line)));
		} catch {
			// Skip a damaged line.
		}
	}
	return out;
}

/**
 * What a session has cost: every call logged for it, images (deleted ones too) and the calls made behind the scenes
 * (Clean up, Plan, naming, recipe drafting). `unpriced` counts calls whose cost OpenRouter didn't report.
 */
export async function sessionSpend(session: string): Promise<{ usd: number; calls: number; unpriced: number }> {
	let usd = 0;
	let calls = 0;
	let unpriced = 0;
	for (const line of await readUsage()) {
		if (line.session !== session) continue;
		calls++;
		if (line.costUsd === null) unpriced++;
		else usd += line.costUsd;
	}
	return { usd, calls, unpriced };
}

interface KeyResponse {
	data?: {
		usage?: number;
		usage_daily?: number;
		usage_weekly?: number;
		usage_monthly?: number;
		limit?: number | null;
		limit_remaining?: number | null;
		limit_reset?: string | null;
		expires_at?: string | null;
	};
}

const num = (v: unknown) => (typeof v === 'number' ? v : null);
const text = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** A key's spending limit and expiry, from OpenRouter's free GET /key. */
export interface KeyInfo {
	limit: number | null;
	remaining: number | null;
	/** How often the limit resets (OpenRouter's wording, e.g. "monthly"), or null. */
	reset: string | null;
	expires: string | null;
}

/** The limit and expiry of a key. Throws OpenRouterError, with status 401 when OpenRouter doesn't accept the key. */
export async function keyInfo(key: string): Promise<KeyInfo> {
	const d = (await openrouter<KeyResponse>('/key', { key, timeoutMs: 15_000 })).data ?? {};
	return { limit: num(d.limit), remaining: num(d.limit_remaining), reset: text(d.limit_reset), expires: text(d.expires_at) };
}

let accountCache: { at: number; key: string; value: AccountUsage } | null = null;

/** Spend on this OpenRouter key, from GET /api/v1/key. Includes use outside this app. */
export async function accountUsage(): Promise<AccountUsage> {
	const key = apiKey();
	if (accountCache && accountCache.key === key && Date.now() - accountCache.at < 60_000) return accountCache.value;
	const res = await openrouter<KeyResponse>('/key', { key, timeoutMs: 15_000 });
	const d = res.data ?? {};
	const value: AccountUsage = {
		usage: num(d.usage),
		usageDaily: num(d.usage_daily),
		usageWeekly: num(d.usage_weekly),
		usageMonthly: num(d.usage_monthly),
		limit: num(d.limit),
		limitRemaining: num(d.limit_remaining)
	};
	accountCache = { at: Date.now(), key, value };
	return value;
}
