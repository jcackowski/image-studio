import { serial, type Folder } from '#lib/data/folder.ts';

/** The library folder and OpenRouter key this page is using, set once setup is complete. */
let current: Folder | null = null;
let key = '';

const changeListeners = new Set<() => void>();

/** Runs `listener` whenever the folder is written to or another folder is connected, so caches of its contents can be dropped. */
export function onFolderChange(listener: () => void): void {
	changeListeners.add(listener);
}

/** Tells every cache that the folder may have changed, e.g. after edits made outside the app. */
export function folderChanged(): void {
	for (const listener of changeListeners) listener();
}

/** The folder, with every change announced to onFolderChange listeners as it happens. */
function announcing(folder: Folder): Folder {
	const after = <A extends unknown[]>(fn: (...args: A) => Promise<void>) => async (...args: A) => {
		try {
			await fn(...args);
		} finally {
			folderChanged();
		}
	};
	return {
		read: (path) => folder.read(path),
		list: (dir) => folder.list(dir),
		size: (path) => folder.size(path),
		write: after((path: string, data: Uint8Array | string) => folder.write(path, data)),
		append: after((path: string, text: string) => folder.append(path, text)),
		remove: after((path: string, opts?: { recursive?: boolean }) => folder.remove(path, opts)),
		makeDir: after((path: string) => folder.makeDir(path))
	};
}

export function useFolder(folder: Folder | null): void {
	current = folder && announcing(folder);
	folderChanged();
}

export function folder(): Folder {
	if (!current) throw new Error('No library folder is connected.');
	return current;
}

export function setApiKey(value: string): void {
	key = value.trim();
}

export function apiKey(): string {
	if (!key) throw new Error('No OpenRouter key has been entered.');
	return key;
}

/** Every change to the folder goes through this queue, so two never interleave in this tab. */
export const queued = serial();
