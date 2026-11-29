import type { SessionItem } from '#lib/types.ts';

/** From this many redraws on, the whole-image path warns that quality is dropping. */
export const REDRAW_WARN = 5;

/**
 * How many times an image has been redrawn whole by a model since its shot's first image or the imported image it
 * started from. A typed change or a restyle redraws the whole picture; a marked change whose areas were blended in
 * (`kept: 'areas'`) leaves the rest as it was and doesn't count, but one that kept the model's whole image does.
 * The walk stops at the start of the shot, an imported image, or a parent that isn't in `items`.
 */
export function redraws(item: SessionItem, items: readonly SessionItem[]): number {
	const byUid = new Map(items.map((i) => [i.uid, i]));
	let count = 0;
	let at: SessionItem | undefined = item;
	const seen = new Set<string>();
	while (at && at.parentId !== null && at.imported === null && !seen.has(at.uid)) {
		seen.add(at.uid);
		if (at.marked?.kept !== 'areas') count++;
		at = byUid.get(at.parentId);
	}
	return count;
}
