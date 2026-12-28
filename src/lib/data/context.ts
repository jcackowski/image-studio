import { serial, type Folder } from '#lib/data/folder.ts';

/** The library folder and OpenRouter key this page is using, set once setup is complete. */
let current: Folder | null = null;
/** The folder `current` announces changes to. */
let connected: Folder | null = null;
let key = '';

/** A change to the folder, as the rest of the page hears about it. */
export type FolderChange =
	| { kind: 'write'; path: string; data: Uint8Array | string }
	| { kind: 'append'; path: string }
	| { kind: 'remove'; path: string }
	| { kind: 'makeDir'; path: string }
	/** A change to this path failed partway, so what it now holds isn't known. */
	| { kind: 'stale'; path: string }
	/** Files may have been changed outside the app (e.g. in Explorer): check what changed. */
	| { kind: 'reread' }
	/** Another folder, or none, is connected: anything kept from the old one is gone. */
	| { kind: 'reset' };

const changeListeners = new Set<(change: FolderChange) => void>();

/** Runs `listener` for every change to the folder, so caches of its contents can follow it. */
export function onFolderChange(listener: (change: FolderChange) => void): void {
	changeListeners.add(listener);
}

function announce(change: FolderChange): void {
	for (const listener of changeListeners) listener(change);
}

/** Asks every cache to check the folder for changes made outside the app. The shell calls it when the window regains focus. */
export function rereadFolder(): void {
	announce({ kind: 'reread' });
}

/**
 * The folder, with every change announced to onFolderChange listeners once it has been made. A change that
 * fails is announced as `stale`, since it may have left the file changed partway.
 */
function announcing(folder: Folder): Folder {
	const announced = async (path: string, change: () => Promise<void>, done: FolderChange) => {
		try {
			await change();
		} catch (e) {
			announce({ kind: 'stale', path });
			throw e;
		}
		announce(done);
	};
	return {
		read: (path) => folder.read(path),
		list: (dir, opts) => folder.list(dir, opts),
		size: (path) => folder.size(path),
		write: (path, data) => announced(path, () => folder.write(path, data), { kind: 'write', path, data }),
		append: (path, text) => announced(path, () => folder.append(path, text), { kind: 'append', path }),
		remove: (path, opts) => announced(path, () => folder.remove(path, opts), { kind: 'remove', path }),
		makeDir: (path) => announced(path, () => folder.makeDir(path), { kind: 'makeDir', path })
	};
}

/** Connects a folder, or none. Connecting the one already connected changes nothing, so what was read of it is kept. */
export function useFolder(folder: Folder | null): void {
	if (folder && folder === connected) return;
	connected = folder;
	current = folder && announcing(folder);
	announce({ kind: 'reset' });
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
