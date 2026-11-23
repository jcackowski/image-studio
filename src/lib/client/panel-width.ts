/** Widths of the resizable sidebar and work-ticket rail, kept in browser storage. */

export type WidthStore = Pick<Storage, 'getItem' | 'setItem'>;

/** A width kept between min and max, in whole pixels. */
export function clampWidth(px: number, min: number, max: number): number {
	return Math.round(Math.min(max, Math.max(min, px)));
}

/** The saved width for a key, or null when there is none or it isn't a positive number. */
export function readWidth(store: WidthStore | null, key: string): number | null {
	try {
		const raw = store?.getItem(key);
		if (raw == null) return null;
		const px = Number(raw);
		return Number.isFinite(px) && px > 0 ? px : null;
	} catch {
		return null;
	}
}

/** Saves a width; storage being unavailable only means it isn't remembered. */
export function writeWidth(store: WidthStore | null, key: string, px: number): void {
	try {
		store?.setItem(key, String(px));
	} catch {
		// Storage can be unavailable; the width still applies for this visit.
	}
}
