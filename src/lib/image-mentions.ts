/**
 * The image numbers a message mentions ("image 3", "images 1 and 2"), each once, lowest first. They are places in the
 * request's order, so the message box can say which picture each one is.
 */
export function mentionedImages(texts: readonly string[]): number[] {
	const found = new Set<number>();
	for (const t of texts) {
		// A list of numbers only after the plural: "image 3 and 5 cups" mentions one image.
		for (const m of t.matchAll(/\bimage\s+(\d{1,2})(?!\d)|\bimages\s+(\d{1,2}(?!\d)(?:\s*(?:,\s*and|,|and|&)\s*\d{1,2}(?!\d))*)/gi)) {
			for (const n of (m[1] ?? m[2]).match(/\d+/g) ?? []) found.add(Number(n));
		}
	}
	return [...found].filter((n) => n > 0).sort((a, b) => a - b);
}
