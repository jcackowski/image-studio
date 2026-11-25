import { recipeProblem } from '#lib/recipe-rules.ts';
import type { Recipe, RecipeContent } from '#lib/types.ts';

/** What the editor changes before Save: the name, the summary and the content. */
export interface RecipeDraft extends RecipeContent {
	name: string;
	summary: string;
}

function draftOf(r: Recipe): RecipeDraft {
	return {
		name: r.name,
		summary: r.summary,
		always: r.always.map((l) => ({ ...l })),
		notes: r.notes,
		references: r.references.map((x) => ({ ...x })),
		starter: r.starter,
		defaults: { ...r.defaults, keepFromImage: [...r.defaults.keepFromImage] }
	};
}

/** A comparable form of a draft: trimmed name and summary, everything else as it is. */
function key(d: RecipeDraft): string {
	return JSON.stringify({ ...d, name: d.name.trim(), summary: d.summary.trim() });
}

/**
 * One recipe being edited: the saved recipe, and a draft that the editor's fields change. Nothing is written until
 * Save; `dirty` says whether the draft differs from what is saved.
 */
export class RecipeEditorState {
	/** The recipe as last read or saved. */
	saved: Recipe = $state.raw(undefined as unknown as Recipe);
	draft = $state<RecipeDraft>(undefined as unknown as RecipeDraft);
	/** Small previews of references added in this visit, by reference id; the others show their file. */
	previews = $state<Record<string, string>>({});

	readonly dirty = $derived(key(this.draft) !== key(draftOf(this.saved)));
	/** Why the draft's content can't be saved, or null. The name is checked by the studio, against every recipe. */
	readonly contentProblem = $derived(recipeProblem(this.draft));

	constructor(recipe: Recipe) {
		this.reset(recipe);
	}

	/** Starts again from a recipe as saved, dropping any changes. */
	reset(recipe: Recipe) {
		this.saved = recipe;
		this.draft = draftOf(recipe);
	}

	/** The recipe to save: the saved one with the draft's fields. */
	toSave(): Recipe {
		const d = $state.snapshot(this.draft);
		return { ...this.saved, ...d, name: d.name.trim(), summary: d.summary.trim() };
	}
}
