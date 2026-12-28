/** "W:H" as a number (width over height), or null when it isn't a ratio (such as "auto"). */
export function ratioOf(value: string): number | null {
	const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(value);
	if (!m) return null;
	const w = Number(m[1]);
	const h = Number(m[2]);
	return w > 0 && h > 0 ? w / h : null;
}

/**
 * The shape (width over height) of a thumbnail's box for an image made at `aspect`: a landscape image's own, and a
 * square for the rest, so no thumbnail is taller than it is wide. An aspect that isn't a ratio gets a square too.
 */
export function thumbAspect(aspect: string | undefined): number {
	return Math.max(1, ratioOf(aspect ?? '') ?? 1);
}

/** Of `values` (a model's aspect ratios), the one closest in shape to a width × height image; null when none is a ratio. */
export function nearestAspect(width: number, height: number, values: readonly string[]): string | null {
	const target = Math.log(width / height);
	let best: string | null = null;
	let gap = Infinity;
	for (const value of values) {
		const r = ratioOf(value);
		if (r === null) continue;
		const d = Math.abs(Math.log(r) - target);
		if (d < gap) {
			best = value;
			gap = d;
		}
	}
	return best;
}
