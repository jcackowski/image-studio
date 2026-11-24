import { serial, type Folder } from '#lib/data/folder.ts';

/** The library folder and OpenRouter key this page is using, set once setup is complete. */
let current: Folder | null = null;
let key = '';

export function useFolder(folder: Folder | null): void {
	current = folder;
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
