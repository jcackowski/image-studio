import { LAYOUT_ASPECTS } from '#lib/config.ts';
import type { Aspect, DraftReference } from '#lib/types.ts';

const BLOCK_HEADING = /^(From image \d+, keep these exactly as they are:|Keep these in this image:|Rules for every image in this workspace:)$/;

/**
 * Removes the "Image N is …" lines, the workspace's rules and the Keep block that the request builder appends
 * to a prompt, leaving the description of the image (used as its alt text).
 */
export function stripReferenceLines(prompt: string): string {
	const blocks = prompt.split(/\n\n/);
	while (blocks.length > 1) {
		const last = blocks[blocks.length - 1];
		const lines = last.split('\n').filter((l) => l.trim() !== '');
		const refLines = lines.length > 0 && lines.every((l) => /^Image \d+ (\([^)]*\) )?is /.test(l));
		const added = lines.length > 0 && BLOCK_HEADING.test(lines[0]);
		if (!refLines && !added) break;
		blocks.pop();
	}
	return blocks.join('\n\n').trim();
}

/** True when the pins keep the layout, so the refined result is changed in place rather than redrawn. */
export function keepsLayout(pins: readonly Aspect[]): boolean {
	return LAYOUT_ASPECTS.every((a) => pins.includes(a));
}

/**
 * The refined result as a reference: the image to edit when the pins keep the layout, otherwise a subject
 * whose kept aspects are listed in the Keep block.
 */
export function refinedRef(refId: string, seq: number, pins: readonly Aspect[]): DraftReference {
	if (keepsLayout(pins)) return { id: refId, role: 'edit-target', note: `result #${seq}, to be changed` };
	return { id: refId, role: 'subject', note: pins.length ? `result #${seq}; keep only what the Keep lines list` : `result #${seq}, for reference` };
}
