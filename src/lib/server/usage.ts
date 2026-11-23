import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { OPENROUTER_API_KEY } from '$app/env/private';
import type { AccountUsage, UsageEntry } from '../types';
import { fallbackTitle } from '../slug';
import { LIBRARY_ROOT, allResultRecords } from './library';
import { openrouter } from './openrouter';

/**
 * Append-only log of OpenRouter calls, one JSON object per line. It is kept apart from the
 * result records so spending stays on record after results are deleted or the trash is emptied.
 */
const DIR = path.join(LIBRARY_ROOT, 'usage');
const FILE = path.join(DIR, 'usage.jsonl');

let ready: Promise<void> | null = null;

/** Creates the log on first use, filled in from every existing result (including the trash). */
function ensureLog(): Promise<void> {
	ready ??= (async () => {
		if (existsSync(FILE)) return;
		await mkdir(DIR, { recursive: true });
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
					resultId: r.id,
					parentId: r.parentId ?? null,
					title: r.title || fallbackTitle(r.idea || r.prompt)
				} satisfies UsageEntry)
			);
		await writeFile(FILE, lines.length ? `${lines.join('\n')}\n` : '');
	})();
	return ready;
}

export async function recordUsage(entry: UsageEntry): Promise<void> {
	try {
		await ensureLog();
		await appendFile(FILE, `${JSON.stringify(entry)}\n`);
	} catch {
		// Usage tracking must never break a generation or cleanup.
	}
}

export async function readUsage(): Promise<UsageEntry[]> {
	await ensureLog();
	const text = await readFile(FILE, 'utf8');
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
	};
}

let accountCache: { at: number; value: AccountUsage } | null = null;

/** Spend on this OpenRouter key, from GET /api/v1/key. Includes use outside this app. */
export async function accountUsage(): Promise<AccountUsage> {
	if (accountCache && Date.now() - accountCache.at < 60_000) return accountCache.value;
	const res = await openrouter<KeyResponse>('/key', { key: OPENROUTER_API_KEY, timeoutMs: 15_000 });
	const d = res.data ?? {};
	const num = (v: unknown) => (typeof v === 'number' ? v : null);
	const value: AccountUsage = {
		usage: num(d.usage),
		usageDaily: num(d.usage_daily),
		usageWeekly: num(d.usage_weekly),
		usageMonthly: num(d.usage_monthly),
		limit: num(d.limit),
		limitRemaining: num(d.limit_remaining)
	};
	accountCache = { at: Date.now(), value };
	return value;
}
