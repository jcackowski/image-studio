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

/** Chrome and Edge have the folder picker; Firefox and Safari don't. */
export function isSupported(): boolean {
	return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' && 'indexedDB' in window;
}

export async function pickFolder(): Promise<FileSystemDirectoryHandle> {
	return window.showDirectoryPicker!({ mode: 'readwrite', id: 'image-studio-library' });
}

export async function hasAccess(handle: FileSystemDirectoryHandle): Promise<boolean> {
	return (await handle.queryPermission({ mode: 'readwrite' })) === 'granted';
}

/** Must run from a click: the browser only asks the user during a user gesture. */
export async function requestAccess(handle: FileSystemDirectoryHandle): Promise<boolean> {
	return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}
