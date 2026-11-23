import { segments, type Folder, type FolderEntry } from './folder';

/** A Folder held in memory, for tests. Folders exist while they hold at least one file. */
export function memoryFolder(initial: Record<string, Uint8Array | string> = {}): Folder & { files: Map<string, Uint8Array> } {
	const files = new Map<string, Uint8Array>();
	const encode = (data: Uint8Array | string) => (typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data));
	const key = (path: string) => segments(path).join('/');
	for (const [path, data] of Object.entries(initial)) files.set(key(path), encode(data));

	const isDir = (path: string) => [...files.keys()].some((f) => f.startsWith(`${path}/`));

	return {
		files,
		async read(path) {
			const bytes = files.get(key(path));
			return bytes ? new Uint8Array(bytes) : null;
		},
		async write(path, data) {
			const k = key(path);
			if (isDir(k)) throw new Error(`${path} is a folder.`);
			files.set(k, encode(data));
		},
		async append(path, text) {
			const k = key(path);
			const old = files.get(k) ?? new Uint8Array();
			const add = encode(text);
			const next = new Uint8Array(old.length + add.length);
			next.set(old);
			next.set(add, old.length);
			files.set(k, next);
		},
		async list(dir) {
			const prefix = dir === '' ? '' : `${key(dir)}/`;
			const seen = new Map<string, FolderEntry>();
			for (const f of files.keys()) {
				if (!f.startsWith(prefix)) continue;
				const [name, ...rest] = f.slice(prefix.length).split('/');
				if (!seen.has(name)) seen.set(name, { name, kind: rest.length ? 'directory' : 'file' });
			}
			return [...seen.values()];
		},
		async remove(path, opts = {}) {
			const k = key(path);
			if (files.delete(k)) return;
			if (!isDir(k)) return;
			if (!opts.recursive) throw new Error(`${path} is not empty.`);
			for (const f of [...files.keys()]) if (f.startsWith(`${k}/`)) files.delete(f);
		},
		async size(path) {
			return files.get(key(path))?.length ?? null;
		}
	};
}
