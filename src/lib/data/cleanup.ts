import { CLEANUP_CHAIN } from '#lib/config.ts';
import type { Attempt, CleanupResult, Draft } from '#lib/types.ts';
import { buildCleanupBody, cacheKey, parseDraft, type CleanupInput } from '#lib/data/cleanup-core.ts';
import { apiKey } from '#lib/data/context.ts';
import { readCache, writeCache } from '#lib/data/library.ts';
import { OpenRouterError, openrouter } from '#lib/data/openrouter.ts';
import { recordUsage } from '#lib/data/usage.ts';

interface ChatResponse {
	choices?: { message?: { content?: string | null } }[];
	usage?: { total_tokens?: number; cost?: number };
}

/** The chosen model first, then the free chain without it. */
export function cleanupChain(chosen?: string): string[] {
	return chosen ? [chosen, ...CLEANUP_CHAIN.filter((m) => m !== chosen)] : [...CLEANUP_CHAIN];
}

export async function cleanup(input: CleanupInput, chosen?: string): Promise<CleanupResult> {
	const attempts: Attempt[] = [];
	for (const model of cleanupChain(chosen)) {
		const key = await cacheKey(input, model);
		const hit = await readCache<Draft>('cleanup', key);
		if (hit) return { ok: true, draft: hit, model, cached: true, attempts };

		try {
			const res = await openrouter<ChatResponse>('/chat/completions', {
				key: apiKey(),
				body: buildCleanupBody(input, model),
				timeoutMs: 120_000
			});
			const content = res.choices?.[0]?.message?.content;
			if (!content) throw new Error('The reply was empty.');
			await recordUsage({
				at: new Date().toISOString(),
				kind: 'cleanup',
				model,
				costUsd: typeof res.usage?.cost === 'number' ? res.usage.cost : null,
				tokens: typeof res.usage?.total_tokens === 'number' ? res.usage.total_tokens : null
			});
			const draft = parseDraft(content, input);
			await writeCache('cleanup', key, draft);
			return { ok: true, draft, model, cached: false, attempts };
		} catch (e) {
			if (e instanceof OpenRouterError && e.kind === 'terminal') {
				attempts.push({ model, error: `${e.message} ${e.detail}`.trim() });
				return { ok: false, attempts, message: e.message };
			}
			attempts.push({ model, error: e instanceof OpenRouterError ? `${e.message} ${e.detail}`.trim() : (e as Error).message });
		}
	}
	return { ok: false, attempts, message: 'All free cleanup models failed.' };
}
