import { CLEANUP_CHAIN } from '#lib/config.ts';
import type { Aspect, KeepItem } from '#lib/types.ts';
import { runChain, type ChainResult } from '#lib/data/chat-chain.ts';
import { readCache, writeCache } from '#lib/data/library.ts';
import { buildRecipeLinesBody, parseRecipeLines, recipeLinesCacheKey } from '#lib/data/recipe-lines-core.ts';

/**
 * Drafts a recipe's Always lines for the given aspects from one image, with the free vision models (the Clean up
 * chain); never a paid model. Lines are saved per image, aspects and model, so asking again needs no call.
 * `workspace` and `session` (the session it is saved from) are logged with each call.
 */
export function draftRecipeLines(image: { id: string; url: string }, aspects: Aspect[], workspace: string | null, session: string | null): Promise<ChainResult<KeepItem[]>> {
	return runChain<KeepItem[]>(CLEANUP_CHAIN, {
		kind: 'recipe',
		workspace,
		session,
		body: (model, params) => buildRecipeLinesBody(image.url, aspects, model, params),
		parse: (content) => parseRecipeLines(content, aspects),
		timeoutMs: 90_000,
		cache: {
			read: async (model) => readCache<KeepItem[]>('recipe-lines', await recipeLinesCacheKey(image.id, aspects, model)),
			write: async (model, lines) => writeCache('recipe-lines', await recipeLinesCacheKey(image.id, aspects, model), lines)
		}
	});
}
