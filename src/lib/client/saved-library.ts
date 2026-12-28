import { readAhead } from '#lib/data/api.ts';
import type { Folder } from '#lib/data/folder.ts';
import type { LibraryPlace } from '#lib/client/library-place.ts';
import { loadSaved } from '#lib/client/settings.ts';

/** What an earlier visit left: the library's folder, when it can be found, and the key ('' when it isn't kept). */
export interface SavedLibrary {
	folder: FileSystemDirectoryHandle | null;
	key: string;
}

export async function findSaved(place: LibraryPlace): Promise<SavedLibrary> {
	const saved = await loadSaved();
	return { folder: await place.find(saved.folder).catch(() => null), key: saved.key };
}

/** The folder being read ahead, and the handle it was opened from. */
let ahead: { handle: FileSystemDirectoryHandle; folder: Folder } | null = null;

/**
 * Finds the saved library and, when the browser still allows it, starts reading its records, the slowest part of
 * opening it. Called while the view's code is still downloading, so the two overlap. It only reads, so it needs no
 * claim on the library; when this tab turns out not to get one, useFolder(null) drops what was read.
 */
export async function findSavedAhead(place: LibraryPlace): Promise<SavedLibrary> {
	const found = await findSaved(place);
	if (found.folder && (await place.usable(found.folder).catch(() => false))) {
		ahead = { handle: found.folder, folder: place.open(found.folder) };
		readAhead(ahead.folder);
	}
	return found;
}

/** The folder as the app reads and writes it: the one being read ahead when it is this one, which keeps what was read. */
export function openFolder(place: LibraryPlace, handle: FileSystemDirectoryHandle): Folder {
	const folder = ahead?.handle === handle ? ahead.folder : place.open(handle);
	ahead = null;
	return folder;
}
