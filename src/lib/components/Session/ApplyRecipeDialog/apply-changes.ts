import { ASPECT_INFO } from '#lib/config.ts';
import { ASPECTS } from '#lib/types.ts';
import type { Aspect, KeepSource, Session } from '#lib/types.ts';

/** What applying a recipe changes in a session, for the dialog to list before you confirm. */
export interface ApplyChanges {
	/** Labels of the recipe's references the session didn't already have. */
	refsAdded: string[];
	/** Each aspect whose sources change, in aspect order: what it was kept from, and what it will be. "off" for none. */
	keep: { aspect: Aspect; label: string; from: string; to: string }[];
	/** The next message stops working on an image. */
	newShot: boolean;
}

/** Compares a session before and after applying a recipe. `imageName` names the working image as a source ("#4"). */
export function applyChanges(before: Session, after: Session, recipeId: string, imageName: string): ApplyChanges {
	const name = (s: Session, from: KeepSource) => (from.kind === 'image' ? imageName : (s.recipes.find((r) => r.id === from.id)?.name ?? 'a recipe'));
	const sources = (s: Session, aspect: Aspect) =>
		s.keep
			.filter((e) => e.aspect === aspect)
			.map((e) => name(s, e.from))
			.join(' and ') || 'off';
	const keep = ASPECTS.flatMap((aspect) => {
		const from = sources(before, aspect);
		const to = sources(after, aspect);
		return from === to ? [] : [{ aspect, label: ASPECT_INFO[aspect].label, from, to }];
	});
	const had = new Set([...before.references, ...before.recipes.flatMap((r) => r.references)].map((r) => r.id));
	const refsAdded = (after.recipes.find((r) => r.id === recipeId)?.references ?? []).filter((r) => !had.has(r.id)).map((r) => r.label);
	return { refsAdded, keep, newShot: before.working.kind === 'image' && after.working.kind === 'new-shot' };
}
