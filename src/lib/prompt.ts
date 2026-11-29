import type { DraftReference, OutputSidecar } from '#lib/types.ts';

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

/** A result's alt text: the description it was made from, or an imported image's title. */
export function resultAlt(item: Pick<OutputSidecar, 'prompt' | 'title' | 'imported'>): string {
	return item.imported ? item.title : stripReferenceLines(item.prompt);
}

/** The image worked on as a reference: always the image to edit. */
export function refinedRef(refId: string, seq: number): DraftReference {
	return { id: refId, role: 'edit-target', note: `result #${seq}, to be changed` };
}
