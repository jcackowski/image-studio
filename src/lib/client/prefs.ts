/**
 * Small per-browser preferences (layout, widths, collapsed sections, theme, last workspace) in localStorage.
 * Storage can be unavailable (private window, blocked site data): reads then return null and writes do nothing,
 * so a preference just lasts until the page closes.
 */

/** localStorage, or null when the browser won't give access to it. */
export function prefStore(): Storage | null {
	try {
		return localStorage;
	} catch {
		return null;
	}
}

export function readPref(key: string): string | null {
	try {
		return prefStore()?.getItem(key) ?? null;
	} catch {
		return null;
	}
}

/** Saves a preference; null removes it. */
export function writePref(key: string, value: string | null): void {
	try {
		if (value === null) prefStore()?.removeItem(key);
		else prefStore()?.setItem(key, value);
	} catch {
		// Not remembered; the choice still applies for this visit.
	}
}
