import { browserFolder, browserLibrary, pickedFolder } from '#lib/data/api.ts';
import type { Folder } from '#lib/data/folder.ts';
import { hasAccess, isPersisted, librarySource, persistStorage, requestAccess, saveFolder, type LibrarySource } from '#lib/client/settings.ts';

/**
 * Where the library lives, and everything that follows from it: how its folder is found on a visit, whether the
 * browser must allow it, what is kept for the next visit, and whether the browser is asked to keep its storage.
 * Chosen once per browser and handed down through the connection, so the rest of the app asks it rather than
 * checking which kind it is. What a view says about each kind is still the view's own wording.
 */
export interface LibraryPlace {
	readonly kind: LibrarySource;
	/** The folder to open on a visit: the handle `saved` from an earlier one, or browser storage's own folder. */
	find(saved: FileSystemDirectoryHandle | null): Promise<FileSystemDirectoryHandle | null>;
	/** Whether the folder can be used without asking. */
	usable(folder: FileSystemDirectoryHandle): Promise<boolean>;
	/** Asks the browser to let the page use the folder. Must run from a click. */
	allow(folder: FileSystemDirectoryHandle): Promise<boolean>;
	/** The handle to keep for the next visit or a trip to OpenRouter and back; null when there's nothing to keep. */
	keep(folder: FileSystemDirectoryHandle | null): FileSystemDirectoryHandle | null;
	/** Saves what keep() gives, so the next visit opens the same folder. */
	remember(folder: FileSystemDirectoryHandle): Promise<void>;
	/** The folder as the app reads and writes it. */
	open(folder: FileSystemDirectoryHandle): Folder;
	/**
	 * Asks the browser to keep this site's storage, and resolves whether it will; null where the library isn't in
	 * it. Firefox answers only once the person responds to its prompt, so callers never wait for this.
	 */
	persist(): Promise<boolean> | null;
	/** Whether the browser keeps this site's storage; null where the library isn't in it. */
	persisted(): Promise<boolean> | null;
}

/** A folder the user picks (Chrome, Edge): needs the browser's permission, and its handle is kept in IndexedDB. */
const picked: LibraryPlace = {
	kind: 'picked',
	find: async (saved) => saved,
	usable: (folder) => hasAccess(folder),
	allow: (folder) => requestAccess(folder),
	keep: (folder) => folder,
	remember: (folder) => saveFolder(folder),
	open: (folder) => pickedFolder(folder),
	persist: () => null,
	persisted: () => null
};

/** A folder in the browser's own storage (Firefox, Safari): always there to open, nothing to allow or keep. */
const browser: LibraryPlace = {
	kind: 'browser',
	find: () => browserLibrary(),
	usable: async () => true,
	allow: async () => true,
	keep: () => null,
	remember: async () => {},
	open: (folder) => browserFolder(folder),
	persist: () => persistStorage(),
	persisted: () => isPersisted()
};

/** This browser's library place, or null when it can use neither kind. */
export function libraryPlace(): LibraryPlace | null {
	const kind = librarySource();
	return kind === 'picked' ? picked : kind === 'browser' ? browser : null;
}
