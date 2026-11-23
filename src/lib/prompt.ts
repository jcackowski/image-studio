/**
 * Removes the "Image N is …" lines that the request builder appends to a prompt,
 * so a saved prompt can be reused with a new set of references.
 */
export function stripReferenceLines(prompt: string): string {
	const blocks = prompt.split(/\n\n/);
	while (blocks.length > 1) {
		const last = blocks[blocks.length - 1];
		const lines = last.split('\n').filter((l) => l.trim() !== '');
		if (lines.length === 0 || !lines.every((l) => /^Image \d+ is /.test(l))) break;
		blocks.pop();
	}
	return blocks.join('\n\n').trim();
}
