import type { Session } from '#lib/types.ts';

/** What applying a recipe changes in a session, for the dialog to list before you confirm. */
export interface ApplyChanges {
	/** Labels of the recipe's references the session didn't already have. */
	refsAdded: string[];
	/** The next message stops working on an image. */
	newShot: boolean;
}

/** Compares a session before and after applying a recipe. */
export function applyChanges(before: Session, after: Session, recipeId: string): ApplyChanges {
	const had = new Set([...before.references, ...before.recipes.flatMap((r) => r.references)].map((r) => r.id));
	const refsAdded = (after.recipes.find((r) => r.id === recipeId)?.references ?? []).filter((r) => !had.has(r.id)).map((r) => r.label);
	return { refsAdded, newShot: before.working.kind === 'image' && after.working.kind === 'new-shot' };
}
