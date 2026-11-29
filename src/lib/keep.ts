import { recipeAspects } from '#lib/recipe-rules.ts';
import { ASPECTS } from '#lib/types.ts';
import type { KeepEntry, SessionRecipe } from '#lib/types.ts';

/*
 * What a message keeps, as it is sent and recorded: the aspects the session's recipes' Always lines cover, each from
 * its recipe. Subject comes from every recipe that covers it (one per character); any other aspect from the last
 * recipe that covers it. Entries are in aspect order, subjects in recipe order.
 */
export function recipeKeep(recipes: readonly Pick<SessionRecipe, 'id' | 'always'>[]): KeepEntry[] {
	const out: KeepEntry[] = [];
	for (const aspect of ASPECTS) {
		const covering = recipes.filter((r) => recipeAspects(r).includes(aspect));
		const from = aspect === 'subject' ? covering : covering.slice(-1);
		for (const r of from) out.push({ aspect, from: { kind: 'recipe', id: r.id } });
	}
	return out;
}
