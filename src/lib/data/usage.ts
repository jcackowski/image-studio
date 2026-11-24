import type { AccountUsage, UsageEntry } from '#lib/types.ts';
import { fallbackTitle } from '#lib/slug.ts';
import { resultKey } from '#lib/series.ts';
import { apiKey, folder, queued } from '#lib/data/context.ts';
import { exists, readText, type Folder } from '#lib/data/folder.ts';
import { allResultRecords } from '#lib/data/library.ts';
import { openrouter } from '#lib/data/openrouter.ts';

/**
 * Append-only log of OpenRouter calls, one JSON object per line. It is kept apart from the
 * result records so spending stays on record after results are deleted or the trash is emptied.
 */
const FILE = 'usage/usage.jsonl';

const ready = new WeakMap<Folder, Promise<void>>();

/** Creates the log on first use, filled in from every existing result (including the trash). */
function ensureLog(): Promise<void> {
	const f = folder();
	let p = ready.get(f);
	if (!p) {
		p = queued(async () => {
			if (await exists(f, FILE)) return;
			const records = await allResultRecords();
			const lines = records
				.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
				.map((r) =>
					JSON.stringify({
						at: r.createdAt,
						kind: 'image',
						model: r.model,
						costUsd: r.costUsd ?? null,
						tokens: r.tokens ?? null,
						resultId: resultKey(r),
						workspace: r.workspace,
						parentId: r.parentId ?? null,
						title: r.title || fallbackTitle(r.idea || r.prompt)
					} satisfies UsageEntry)
				);
			await f.write(FILE, lines.length ? `${lines.join('\n')}\n` : '');
		});
		p.catch(() => ready.delete(f));
		ready.set(f, p);
	}
	return p;
}

/**
 * Creates the log if it is missing. Called before a generation request, so the fill-in from
 * existing results can't include the result that request is about to save.
 */
export async function prepareUsageLog(): Promise<void> {
	try {
		await ensureLog();
	} catch {
		// recordUsage tries again; usage tracking must never block a generation.
	}
}

export async function recordUsage(entry: UsageEntry): Promise<void> {
	try {
		await ensureLog();
		await queued(() => folder().append(FILE, `${JSON.stringify(entry)}\n`));
	} catch {
		// Usage tracking must never break a generation or cleanup.
	}
}

export async function readUsage(): Promise<UsageEntry[]> {
	await ensureLog();
	const text = (await readText(folder(), FILE)) ?? '';
	const out: UsageEntry[] = [];
	for (const line of text.split('\n')) {
		if (!line.trim()) continue;
		try {
			out.push(JSON.parse(line) as UsageEntry);
		} catch {
			// Skip a damaged line.
		}
	}
	return out;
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
