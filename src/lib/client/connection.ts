import { createContext } from 'svelte';
import type { LibraryPlace } from '#lib/client/library-place.ts';

/** The library folder and OpenRouter key the app runs with, provided by the root layout to the Settings view. */
export interface Connection {
	/** A picked folder, or the library's folder in browser storage. */
	readonly folder: FileSystemDirectoryHandle | null;
	/** Where the library lives; the same for every visit in this browser. */
	readonly place: LibraryPlace;
	readonly key: string;
	/** False when the key is only kept in memory ("Remember on this device" unticked). */
	readonly remembered: boolean;
	/** Starts the app again with this folder and key; the studio reloads from the folder. */
	connect(folder: FileSystemDirectoryHandle, key: string, remember: boolean): void;
	/** The key was deleted from this browser; nothing can call OpenRouter until another is entered. */
	keyRemoved(): void;
	/** Saves the key in use in this browser, or forgets it so it lasts only until the page closes. */
	rememberKey(remember: boolean): Promise<void>;
}

export const [getConnection, setConnection] = createContext<Connection>();
