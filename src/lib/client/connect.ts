import { checkKey, folderContents, type KeyInfo } from '#lib/data/api.ts';
import { authUrl, challengeFor, randomToken } from '#lib/client/oauth.ts';
import { savePending } from '#lib/client/settings.ts';
import type { LibraryPlace } from '#lib/client/library-place.ts';

/** The steps first-run Setup and the Settings view share: describing a key or folder, and Connect OpenRouter. */

export type FolderContents = 'library' | 'empty' | 'other';

/** What a folder holds, or null when it can't be read without asking the browser. */
export async function describeFolder(handle: FileSystemDirectoryHandle, place: LibraryPlace): Promise<FolderContents | null> {
	try {
		if (!(await place.usable(handle))) return null;
		return await folderContents(handle);
	} catch {
		return null;
	}
}

/** A key's limit and expiry, or why OpenRouter refuses it. Neither when OpenRouter can't be reached. */
export async function describeKey(key: string): Promise<{ info: KeyInfo | null; problem: string }> {
	try {
		const info = await checkKey(key);
		if (info) return { info, problem: '' };
		return { info: null, problem: 'OpenRouter no longer accepts this key. It may have expired or been deleted. Remove it and connect again.' };
	} catch {
		return { info: null, problem: '' };
	}
}

/** What to say when the folder picker didn't give a folder. */
export function pickerError(e: unknown): string {
	// The browser reports a closed picker and a blocked picker the same way, so neither is shown as an error.
	if ((e as DOMException).name === 'AbortError') return 'No folder was chosen. If no folder window opened, this browser window is blocking it; open the app in a normal Chrome or Edge window.';
	return `Could not open that folder: ${(e as Error).message}`;
}

/** Leaves for openrouter.ai, which sends the tab back to the app with a code for a new key. */
export async function startConnect(limit: number, remember: boolean, folder: FileSystemDirectoryHandle | null): Promise<void> {
	const verifier = randomToken(48);
	const state = randomToken(16);
	const challenge = await challengeFor(verifier);
	await savePending({ verifier, state, remember, folder, at: Date.now() });
	location.assign(authUrl({ callback: `${location.origin}/`, challenge, state, limit }));
}
