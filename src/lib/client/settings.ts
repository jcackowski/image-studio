/**
 * What this browser remembers between visits: the library folder's handle, the OpenRouter key (unless
 * "Remember on this device" is unticked) and a Connect OpenRouter sign-in in progress. All live in
 * IndexedDB and are cheap to rebuild: pick the folder and connect again.
 */

import type { Pending } from '#lib/client/oauth.ts';

declare global {
	interface Window {
		showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>;
	}
	interface FileSystemHandle {
		queryPermission(options?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
		requestPermission(options?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
	}
	interface FileSystemDirectoryHandle {
		entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
	}
}

const DB = 'image-studio';
const STORE = 'settings';

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const req = fn(db.transaction(STORE, mode).objectStore(STORE));
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
	} finally {
		db.close();
	}
}

export interface Saved {
	folder: FileSystemDirectoryHandle | null;
	key: string;
}

export async function loadSaved(): Promise<Saved> {
	try {
		const [folder, key] = await Promise.all([
			run<FileSystemDirectoryHandle | undefined>('readonly', (s) => s.get('folder')),
			run<string | undefined>('readonly', (s) => s.get('key'))
		]);
		return { folder: folder ?? null, key: key ?? '' };
	} catch {
		// Storage can be unavailable (private window, blocked site data); setup simply starts fresh.
		return { folder: null, key: '' };
	}
}

export async function saveFolder(handle: FileSystemDirectoryHandle): Promise<void> {
	await run('readwrite', (s) => s.put(handle, 'folder'));
}

export async function saveKey(key: string): Promise<void> {
	await run('readwrite', (s) => s.put(key, 'key'));
}

export async function forgetKey(): Promise<void> {
	await run('readwrite', (s) => s.delete('key'));
}

/**
 * Dev server only: `?dev-key` opens the library with this placeholder instead of an OpenRouter key.
 * It is never saved or checked, so OpenRouter calls fail with 401. `import.meta.env.DEV` is false in
 * the production build, which drops the check.
 */
export const DEV_KEY = 'dev-no-key';

export function devKeyRequested(url: URL): boolean {
	return import.meta.env.DEV && url.searchParams.has('dev-key');
}

/** A Connect OpenRouter sign-in in progress, kept while the tab is away on openrouter.ai. */
export interface PendingConnect extends Pending {
	/** A folder chosen before Connect, so it is still chosen on return. */
	folder: FileSystemDirectoryHandle | null;
}

export async function savePending(pending: PendingConnect): Promise<void> {
	await run('readwrite', (s) => s.put(pending, 'oauth'));
}

/** Reads the pending sign-in and deletes it, so a code is only ever used once. */
export async function takePending(): Promise<PendingConnect | null> {
	try {
		const pending = await run<PendingConnect | undefined>('readonly', (s) => s.get('oauth'));
		await run('readwrite', (s) => s.delete('oauth'));
		return pending ?? null;
	} catch {
		return null;
	}
}

/**
 * Where the library lives: a folder the user picks (`picked`), or a folder in the browser's own private storage
 * (`browser`, the Origin Private File System) where there is no folder picker.
 */
export type LibrarySource = 'picked' | 'browser';

/** What the browser offers, for choosing the library's source. */
export interface StorageCaps {
	picker: boolean;
	/** navigator.storage.getDirectory */
	opfs: boolean;
	/** FileSystemFileHandle.prototype.createWritable, the one write path the app uses. */
	writable: boolean;
	indexedDB: boolean;
}

/** The folder picker wherever it exists; browser storage where it doesn't; null when neither works. */
export function chooseSource(caps: StorageCaps): LibrarySource | null {
	if (!caps.indexedDB) return null;
	if (caps.picker) return 'picked';
	if (caps.opfs && caps.writable) return 'browser';
	return null;
}

function browserCaps(): StorageCaps {
	if (typeof window === 'undefined') return { picker: false, opfs: false, writable: false, indexedDB: false };
	return {
		picker: typeof window.showDirectoryPicker === 'function',
		opfs: typeof navigator.storage?.getDirectory === 'function',
		writable: typeof FileSystemFileHandle !== 'undefined' && typeof FileSystemFileHandle.prototype.createWritable === 'function',
		indexedDB: 'indexedDB' in window
	};
}

/** This browser's library source, worked out once. */
let source: LibrarySource | null | undefined;
export function librarySource(): LibrarySource | null {
	if (source === undefined) source = chooseSource(browserCaps());
	return source;
}

export function isSupported(): boolean {
	return librarySource() !== null;
}

export async function pickFolder(): Promise<FileSystemDirectoryHandle> {
	return window.showDirectoryPicker!({ mode: 'readwrite', id: 'image-studio-library' });
}

/** Browser storage needs no permission; a picked folder does. */
export async function hasAccess(handle: FileSystemDirectoryHandle): Promise<boolean> {
	if (librarySource() === 'browser') return true;
	return (await handle.queryPermission({ mode: 'readwrite' })) === 'granted';
}

/** Must run from a click: the browser only asks the user during a user gesture. */
export async function requestAccess(handle: FileSystemDirectoryHandle): Promise<boolean> {
	if (librarySource() === 'browser') return true;
	return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/**
 * Asks the browser to keep this site's storage rather than clear it when space runs low. Firefox asks the user;
 * Chrome and Safari decide on their own. Clearing the site's data still deletes it. Resolves whether it is kept.
 */
export async function persistStorage(): Promise<boolean> {
	try {
		return (await navigator.storage?.persist?.()) ?? false;
	} catch {
		return false;
	}
}

/** Whether the browser has agreed to keep this site's storage. */
export async function isPersisted(): Promise<boolean> {
	try {
		return (await navigator.storage?.persisted?.()) ?? false;
	} catch {
		return false;
	}
}
