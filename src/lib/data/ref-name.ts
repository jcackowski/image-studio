import { CLEANUP_CHAIN } from '#lib/config.ts';
import { runChain, type ChainResult } from '#lib/data/chat-chain.ts';
import { readCache, writeCache } from '#lib/data/library.ts';
import { buildRefNameBody, parseRefName, refNameCacheKey } from '#lib/data/ref-name-core.ts';

/**
 * Names a reference image in kebab case with the free vision models (the Clean up chain); never a paid model.
 * A name is saved per image and model, so the same image pasted again needs no call. `workspace` and `session` (null
 * outside a session) are logged with each call.
 */
export function nameRef(ref: { id: string; url: string }, workspace: string | null, session: string | null): Promise<ChainResult<string>> {
	return runChain<string>(CLEANUP_CHAIN, {
		kind: 'naming',
		workspace,
		session,
		body: (model, params) => buildRefNameBody(ref.url, model, params),
		parse: parseRefName,
		timeoutMs: 60_000,
		cache: {
			read: async (model) => readCache<string>('ref-name', await refNameCacheKey(ref.id, model)),
			write: async (model, name) => writeCache('ref-name', await refNameCacheKey(ref.id, model), name)
		}
	});
}
