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
	writePref(THEME_KEY, next === 'system' ? null : next);
}
