import { LAYOUT_ASPECTS } from '#lib/config.ts';
import { ASPECTS } from '#lib/types.ts';
import type { Aspect, Draft, DraftReference, KeepItem } from '#lib/types.ts';

const KEEP_HEADING = /^(From image \d+, keep these exactly as they are:|Keep these in this image:)$/;

/**
 * Removes the "Image N is …" lines and the Keep block that the request builder appends to a prompt,
 * so a saved prompt can be reused with a new set of references.
 */
export function stripReferenceLines(prompt: string): string {
	const blocks = prompt.split(/\n\n/);
	while (blocks.length > 1) {
		const last = blocks[blocks.length - 1];
		const lines = last.split('\n').filter((l) => l.trim() !== '');
		const refLines = lines.length > 0 && lines.every((l) => /^Image \d+ (\([^)]*\) )?is /.test(l));
		const keepBlock = lines.length > 0 && KEEP_HEADING.test(lines[0]);
		if (!refLines && !keepBlock) break;
		blocks.pop();
	}
	return blocks.join('\n\n').trim();
}

/** True when the pins keep the layout, so the refined result is changed in place rather than redrawn. */
export function keepsLayout(pins: readonly Aspect[]): boolean {
	return LAYOUT_ASPECTS.every((a) => pins.includes(a));
}

/** Pins in the fixed aspect order, without duplicates or unknown names. */
export function orderPins(pins: readonly string[]): Aspect[] {
	return ASPECTS.filter((a) => pins.includes(a));
}

/**
 * The refined result as a reference: the image to edit when the pins keep the layout, otherwise a subject
 * whose kept aspects are listed in the Keep block.
 */
export function refinedRef(refId: string, seq: number, pins: readonly Aspect[]): DraftReference {
	if (keepsLayout(pins)) return { id: refId, role: 'edit-target', note: `result #${seq}, to be changed` };
	return { id: refId, role: 'subject', note: pins.length ? `result #${seq}; keep only what the Keep lines list` : `result #${seq}, for reference` };
}

/**
 * Applies the pinned aspects to a draft. The refined result becomes the image to edit when the pins keep
 * the layout, otherwise a subject whose kept aspects are listed in the Keep block; any other image to edit
 * becomes a subject. The Keep block gets one item per pin, keeping details already written for it.
 */
export function applyRefine(draft: Draft, refId: string, seq: number, pins: readonly Aspect[]): Draft {
	const edit = keepsLayout(pins);
	const mine = refinedRef(refId, seq, pins);
	const others = draft.references
		.filter((r) => r.id !== refId)
		.map((r) => (!edit && r.role === 'edit-target' ? { ...r, role: 'subject' as const } : r));
	const index = draft.references.findIndex((r) => r.id === refId);
	const references = index === -1 ? [mine, ...others] : draft.references.map((r) => (r.id === refId ? mine : others.find((o) => o.id === r.id)!));

	const details = new Map((draft.keep?.ref === refId ? draft.keep.items : []).map((k) => [k.aspect, k.detail]));
	const items: KeepItem[] = orderPins(pins).map((aspect) => ({ aspect, detail: details.get(aspect) ?? '' }));
	const { keep: _old, ...rest } = draft;
	return { ...rest, references, ...(items.length ? { keep: { ref: refId, items } } : {}) };
}
