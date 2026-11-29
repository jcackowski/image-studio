import { CLEANUP_CHAIN } from '#lib/config.ts';
import type { CleanupResult, Draft } from '#lib/types.ts';
import { buildCleanupBody, cacheKey, parseDraft, type CleanupInput } from '#lib/data/cleanup-core.ts';
import { runChain } from '#lib/data/chat-chain.ts';
import { readCache, writeCache } from '#lib/data/library.ts';

/** The chosen model first, then the free chain without it. */
export function cleanupChain(chosen?: string): string[] {
	return chosen ? [chosen, ...CLEANUP_CHAIN.filter((m) => m !== chosen)] : [...CLEANUP_CHAIN];
}

/**
 * Rewrites the idea with the chosen model, then the free chain. `only` tries that one model and nothing
 * else (the paid fallback). Aborting `signal` stops it. `workspace` and `session` are logged with each call.
 */
export async function cleanup(
	input: CleanupInput,
	chosen?: string,
	opts: { only?: string; signal?: AbortSignal; workspace?: string | null; session?: string | null } = {}
): Promise<CleanupResult> {
	const res = await runChain<Draft>(opts.only ? [opts.only] : cleanupChain(chosen), {
		kind: 'cleanup',
		workspace: opts.workspace ?? null,
		session: opts.session ?? null,
		body: (model, params) => buildCleanupBody(input, model, params),
		parse: (content) => parseDraft(content, input),
		signal: opts.signal,
		cache: {
			read: async (model) => readCache<Draft>('cleanup', await cacheKey(input, model)),
			write: async (model, draft) => writeCache('cleanup', await cacheKey(input, model), draft)
		}
	});
	return res.ok ? { ok: true, draft: res.value, model: res.model, cached: res.cached, attempts: res.attempts } : res;
}
