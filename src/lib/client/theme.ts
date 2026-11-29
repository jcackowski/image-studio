import { readPref, writePref } from '#lib/client/prefs.ts';

export type Theme = 'system' | 'light' | 'dark';

/** The storage key. static/theme-init.js reads the same key before first paint, so keep the two in step. */
export const THEME_KEY = 'theme';

export function readTheme(): Theme {
	const t = readPref(THEME_KEY);
	return t === 'light' || t === 'dark' ? t : 'system';
}

/** Applies a theme to the page and remembers it; 'system' follows the operating system. */
export function setTheme(next: Theme): void {
	const root = document.documentElement;
	if (next === 'system') delete root.dataset.theme;
	else root.dataset.theme = next;
	applyThemeColor(next);
	writePref(THEME_KEY, next === 'system' ? null : next);
}

/**
 * Points the browser's theme-color (an installed app's title bar) at the theme: each tag in
 * app.html names its scheme, and only the pinned scheme's applies; 'system' goes back to the
 * operating system's choice. static/theme-init.js does the same for a pinned theme before first paint.
 */
function applyThemeColor(theme: Theme): void {
	for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
		const scheme = meta.dataset.scheme;
		meta.media =
			theme === 'system' ? `(prefers-color-scheme: ${scheme})` : scheme === theme ? 'all' : 'not all';
	}
}
