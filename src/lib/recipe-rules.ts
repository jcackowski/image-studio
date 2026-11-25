import { ASPECT_INFO } from '#lib/config.ts';
import { ASPECTS } from '#lib/types.ts';
import type { Aspect, RecipeContent } from '#lib/types.ts';

/** The rules a recipe follows, shared by the editor and the recipe store. */

export const MAX_RECIPE_NAME_LENGTH = 60;

/** Names are compared ignoring case and spaces, so "Ink Wash" and "inkwash" count as the same. */
function nameKey(name: string): string {
	return name.toLowerCase().replace(/\s+/g, '');
}

/**
 * Why a recipe name can't be used, or null when it can: it is required, at most 60 characters once trimmed,
 * and unique among `others` (callers pass every recipe, trashed ones included), leaving out `exceptId`.
 */
export function recipeNameProblem(name: string, others: { id: string; name: string }[], exceptId?: string): string | null {
	const n = name.trim();
	if (!n) return 'Enter a name for the recipe.';
	if (n.length > MAX_RECIPE_NAME_LENGTH) return `Use at most ${MAX_RECIPE_NAME_LENGTH} characters.`;
	if (others.some((o) => o.id !== exceptId && nameKey(o.name) === nameKey(n))) return `A recipe called "${n}" already exists.`;
	return null;
}

/** What a new recipe holds before anything is added. */
export function emptyContent(): RecipeContent {
	return { always: [], notes: '', references: [], starter: '', defaults: { target: '', aspect: '', resolution: '', keepFromImage: [] } };
}

const known = (aspect: unknown): aspect is Aspect => (ASPECTS as readonly unknown[]).includes(aspect);

/**
 * Why a recipe's content can't be saved, or null when it can: Always lines name known aspects, at most one
 * per aspect, each with a description; references appear once each; the aspects kept from the image by
 * default are known and listed once.
 */
export function recipeProblem(recipe: RecipeContent): string | null {
	const seen = new Set<Aspect>();
	for (const line of recipe.always) {
		if (!known(line.aspect)) return `Unknown aspect "${String(line.aspect)}".`;
		const label = ASPECT_INFO[line.aspect].label;
		if (seen.has(line.aspect)) return `${label} has more than one Always line.`;
		if (!line.detail.trim()) return `Describe ${label.toLowerCase()} or remove its line.`;
		seen.add(line.aspect);
	}
	const ids = recipe.references.map((r) => r.id);
	if (new Set(ids).size !== ids.length) return 'A reference is in the recipe more than once.';
	const kept = recipe.defaults.keepFromImage;
	const unknown = kept.find((a) => !known(a));
	if (unknown !== undefined) return `Unknown aspect "${String(unknown)}" to keep from the image.`;
	if (new Set(kept).size !== kept.length) return 'An aspect to keep from the image is listed more than once.';
	return null;
}

/** The aspects a recipe's Always lines cover, in aspect order. */
export function recipeAspects(recipe: Pick<RecipeContent, 'always'>): Aspect[] {
	return ASPECTS.filter((a) => recipe.always.some((l) => l.aspect === a && l.detail.trim() !== ''));
}
