import { CLEANUP_CHAIN } from '#lib/config.ts';
import type { Aspect } from '#lib/types.ts';
import { runChain, type ChainResult } from '#lib/data/chat-chain.ts';
import { readCache, writeCache } from '#lib/data/library.ts';
import { buildRecipeLineBody, parseRecipeLine, recipeLineCacheKey } from '#lib/data/recipe-lines-core.ts';

/**
 * Writes one recipe Always line from one image, or updates `current` to match it, with the free vision models
 * (the Clean up chain); never a paid model. Lines are saved per image, aspect, current text and model, so asking
 * again needs no call. `workspace` and `session` (the session it is saved from) are logged with each call.
 */
export function rewriteRecipeLine(image: { id: string; url: string }, aspect: Aspect, current: string, workspace: string | null, session: string | null): Promise<ChainResult<string>> {
	return runChain<string>(CLEANUP_CHAIN, {
		kind: 'recipe',
		workspace,
		session,
		body: (model, params) => buildRecipeLineBody(image.url, aspect, current, model, params),
		parse: parseRecipeLine,
		timeoutMs: 90_000,
		cache: {
			read: async (model) => readCache<string>('recipe-lines', await recipeLineCacheKey(image.id, aspect, current, model)),
			write: async (model, line) => writeCache('recipe-lines', await recipeLineCacheKey(image.id, aspect, current, model), line)
		}
	});
}
