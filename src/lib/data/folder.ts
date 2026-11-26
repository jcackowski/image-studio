/**
 * The library folder as the rest of the app sees it. Paths are relative, '/'-separated, and may
 * not contain empty, '.' or '..' segments, so nothing can reach outside the folder.
 */
export interface Folder {
	/** The file's bytes, or null when it doesn't exist. */
	read(path: string): Promise<Uint8Array | null>;
	/** Creates parent folders as needed. The file is replaced only once the write has finished. */
	write(path: string, data: Uint8Array | string): Promise<void>;
	/** Adds text to the end of a file, creating it if needed. */
	append(path: string, text: string): Promise<void>;
	/**
	 * Entries directly inside a folder ('' for the root); empty when the folder doesn't exist. With `modified`,
	 * each file also has its last-modified time, which costs a little more per file.
	 */
	list(dir: string, opts?: { modified?: boolean }): Promise<FolderEntry[]>;
	/** Removes a file, or a folder with `recursive`. Does nothing when it doesn't exist. */
	remove(path: string, opts?: { recursive?: boolean }): Promise<void>;
	/** The file's size, or null when it doesn't exist. */
	size(path: string): Promise<number | null>;
	/** Creates a folder (and its parents) if it doesn't exist yet. */
	makeDir(path: string): Promise<void>;
}

export interface FolderEntry {
	name: string;
	kind: 'file' | 'directory';
	/** When the file last changed, as a number that grows with each change; only on files listed with `modified`. */
	modified?: number;
}

/** Splits a relative path into checked segments. */
export function segments(path: string): string[] {
	if (path === '') return [];
	const parts = path.split('/');
	for (const p of parts) {
		if (p === '' || p === '.' || p === '..' || p.includes('\\')) throw new Error(`Invalid path: ${path}`);
	}
	return parts;
}

export async function readText(folder: Folder, path: string): Promise<string | null> {
	const bytes = await folder.read(path);
	return bytes === null ? null : new TextDecoder().decode(bytes);
}

/** Writes a value as indented JSON, the format of every record in the folder. */
export function writeJson(folder: Folder, path: string, value: unknown): Promise<void> {
	return folder.write(path, JSON.stringify(value, null, 2));
}

export async function exists(folder: Folder, path: string): Promise<boolean> {
	return (await folder.size(path)) !== null;
}

/** Every file path under a folder, recursively. */
export async function walk(folder: Folder, dir: string): Promise<string[]> {
	const out: string[] = [];
	for (const e of await folder.list(dir)) {
		const full = dir ? `${dir}/${e.name}` : e.name;
		if (e.kind === 'directory') out.push(...(await walk(folder, full)));
		else out.push(full);
	}
	return out;
}

/** The time as a folder name (2026-11-26T12-00-00-000Z), for folders made by one action, such as broken/<time>/. */
export function timeStamp(): string {
	return new Date().toISOString().replace(/[:.]/g, '-');
}

/** Copies a file. Returns false when the source doesn't exist. */
export async function copy(folder: Folder, from: string, to: string): Promise<boolean> {
	const bytes = await folder.read(from);
	if (bytes === null) return false;
	await folder.write(to, bytes);
	return true;
}

/** Moves a file: copies it, then removes the original. Returns false when the source doesn't exist. */
export async function move(folder: Folder, from: string, to: string): Promise<boolean> {
	if (!(await copy(folder, from, to))) return false;
	await folder.remove(from);
	return true;
}

/** Runs tasks one at a time, in the order they were queued, so folder changes never interleave. */
export function serial() {
	let last: Promise<unknown> = Promise.resolve();
	return <T>(task: () => Promise<T>): Promise<T> => {
		const run = last.then(task, task);
		last = run.catch(() => {});
		return run;
	};
}
