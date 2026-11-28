import type { FolderWording } from '#lib/data/folder-fsa.ts';

/**
 * The library's place in the browser's private storage (the Origin Private File System), for browsers without a
 * folder picker. The storage's root holds the library folder, `library.txt` naming which folder that is (a restore
 * writes a new folder and then switches to it), and temporary backup zips while they are made.
 */

const POINTER = 'library.txt';
const DEFAULT_NAME = 'library';
/** Library folder names this app makes: `library`, or `library-<time>` from a restore. */
const LIBRARY_NAME = /^library(-[0-9A-Za-z-]+)?$/;

export const BROWSER_WORDING: FolderWording = {
	gone: "The library stored in this browser can't be read. If this site's data was cleared, the library was deleted with it; restore it from a backup.",
	denied: "This browser no longer lets the page use the library stored in it. Reload the page; if it keeps happening, restore the library from a backup."
};

/** The name the folder is shown by, in place of a picked folder's name. */
export const BROWSER_LIBRARY_LABEL = 'This browser';

export function storageRoot(): Promise<FileSystemDirectoryHandle> {
	return navigator.storage.getDirectory();
}

/** The library folder's name: the one `library.txt` holds, or `library` when it holds none or something else. */
export function libraryName(pointer: string | null): string {
	const name = pointer?.trim() ?? '';
	return LIBRARY_NAME.test(name) ? name : DEFAULT_NAME;
}

async function readPointer(root: FileSystemDirectoryHandle): Promise<string | null> {
	try {
		return await (await (await root.getFileHandle(POINTER)).getFile()).text();
	} catch {
		return null;
	}
}

/** The library folder in browser storage, made if it isn't there yet. */
export async function browserLibrary(): Promise<FileSystemDirectoryHandle> {
	const root = await storageRoot();
	return root.getDirectoryHandle(libraryName(await readPointer(root)), { create: true });
}

/** A new, empty folder next to the library, for a restore to fill before switching to it. */
export async function newBrowserLibrary(stamp: string): Promise<FileSystemDirectoryHandle> {
	const root = await storageRoot();
	const name = `${DEFAULT_NAME}-${stamp}`;
	await root.removeEntry(name, { recursive: true }).catch(() => {});
	return root.getDirectoryHandle(name, { create: true });
}

/**
 * Makes `next` the library and deletes the folder it replaces. `library.txt` is replaced only once its new content
 * is written, so until then the old library stays the one that opens.
 */
export async function switchBrowserLibrary(next: FileSystemDirectoryHandle): Promise<void> {
	const root = await storageRoot();
	const old = libraryName(await readPointer(root));
	const w = await (await root.getFileHandle(POINTER, { create: true })).createWritable();
	await w.write(next.name);
	await w.close();
	if (old !== next.name) await root.removeEntry(old, { recursive: true }).catch(() => {});
}

/** Deletes a folder a restore was filling, after it failed. */
export async function discardBrowserLibrary(folder: FileSystemDirectoryHandle): Promise<void> {
	await (await storageRoot()).removeEntry(folder.name, { recursive: true }).catch(() => {});
}

/** Free space the browser reports for this site, or null when it doesn't say. */
export async function freeSpace(): Promise<number | null> {
	try {
		const { quota, usage } = await navigator.storage.estimate();
		return quota === undefined ? null : Math.max(0, quota - (usage ?? 0));
	} catch {
		return null;
	}
}
