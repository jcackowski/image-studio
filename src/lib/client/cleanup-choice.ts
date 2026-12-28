/**
 * Which model Clean up starts with when a session hasn't chosen one: the paid default or the free ones. The first
 * Clean up in a browser asks, since the default is paid, and the answer is remembered here.
 */
import { CLEANUP_CHAIN, DEFAULT_CLEANUP_MODEL } from '#lib/config.ts';
import { readPref, writePref } from '#lib/client/prefs.ts';

export type CleanupChoice = 'paid' | 'free';

const KEY = 'cleanup-model';

/** The saved answer, or null when it hasn't been asked in this browser. */
export function readCleanupChoice(): CleanupChoice | null {
	const v = readPref(KEY);
	return v === 'paid' || v === 'free' ? v : null;
}

export function writeCleanupChoice(v: CleanupChoice): void {
	writePref(KEY, v);
}

/** The model Clean up starts with: the session's own choice, else the browser's, else the default. */
export function cleanupModelFor(own: string | null, choice: CleanupChoice | null): string {
	return own || (choice === 'free' ? CLEANUP_CHAIN[0] : DEFAULT_CLEANUP_MODEL);
}

/** Whether Clean up has to ask before it uses the paid default. */
export function mustAsk(own: string | null, choice: CleanupChoice | null): boolean {
	return !own && choice === null;
}
