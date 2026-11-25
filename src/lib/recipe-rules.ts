import { ASPECT_INFO } from '#lib/config.ts';
import { fromImage } from '#lib/keep.ts';
import { ASPECTS } from '#lib/types.ts';
import type { Aspect, KeepItem, RecipeContent, Ref, Session } from '#lib/types.ts';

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

/** One line per aspect in aspect order: the first with a description wins, trimmed; empty lines are dropped. */
function linesInOrder(lines: readonly KeepItem[]): KeepItem[] {
	return ASPECTS.flatMap((aspect) => {
		const line = lines.find((l) => l.aspect === aspect && l.detail.trim() !== '');
		return line ? [{ aspect, detail: line.detail.trim() }] : [];
	});
}

/**
 * A recipe's content saved from a session. References: `workingRef` (the image worked on, added as a reference)
 * first, then the board's and the session recipes' references whose ids are in `refIds`, in that order, each once.
 * Always: the given lines. Defaults: the session's image model, aspect and resolution, and the aspects it keeps
 * from the image.
 */
export function contentFromSession(session: Session, opts: { workingRef: Ref | null; refIds: string[]; always: KeepItem[] }): RecipeContent {
	const chosen = new Set(opts.refIds);
	const candidates = [...session.references, ...session.recipes.flatMap((r) => r.references)].filter((r) => chosen.has(r.id));
	const references: Ref[] = [];
	for (const ref of [...(opts.workingRef ? [opts.workingRef] : []), ...candidates]) {
		if (!references.some((r) => r.id === ref.id)) references.push({ ...ref });
	}
	return {
		always: linesInOrder(opts.always),
		notes: '',
		references,
		starter: '',
		defaults: { target: session.target, aspect: session.aspect, resolution: session.resolution, keepFromImage: fromImage(session.keep) }
	};
}

/**
 * Which Always lines a recipe saved from this session needs, by where the session keeps each aspect from.
 * `draft`: aspects kept from the image, to describe from it (subject when nothing is kept at all).
 * `fromRecipes`: aspects kept from a recipe, as that recipe's own line; subject kept from several recipes
 * joins their lines with "; ". Both are in aspect order.
 */
export function linesToDraft(session: Session): { draft: Aspect[]; fromRecipes: KeepItem[] } {
	if (!session.keep.length) return { draft: ['subject'], fromRecipes: [] };
	const fromRecipes: KeepItem[] = [];
	for (const aspect of ASPECTS) {
		const details = session.keep
			.filter((e) => e.aspect === aspect && e.from.kind === 'recipe')
			.map((e) => session.recipes.find((r) => e.from.kind === 'recipe' && r.id === e.from.id))
			.map((r) => r?.always.find((l) => l.aspect === aspect)?.detail.trim() ?? '')
			.filter((d) => d !== '');
		if (details.length) fromRecipes.push({ aspect, detail: details.join('; ') });
	}
	return { draft: fromImage(session.keep), fromRecipes };
}
