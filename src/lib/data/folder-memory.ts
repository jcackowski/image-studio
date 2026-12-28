import { segments, type Folder, type FolderEntry } from '#lib/data/folder.ts';

/** A Folder held in memory, for tests. Folders exist while they hold a file, or once made with makeDir. */
export function memoryFolder(initial: Record<string, Uint8Array | string> = {}): Folder & { files: Map<string, Uint8Array>; dirs: Set<string> } {
	const files = new Map<string, Uint8Array>();
	/** Each file's change count, standing in for a last-modified time: it grows with every write or append. */
	const modified = new Map<string, number>();
	let clock = 0;
	const touch = (k: string) => modified.set(k, ++clock);
	/** Folders made with makeDir, which exist even when empty. */
	const dirs = new Set<string>();
	const encode = (data: Uint8Array | string) => (typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data));
	const key = (path: string) => segments(path).join('/');
	for (const [path, data] of Object.entries(initial)) {
		files.set(key(path), encode(data));
		touch(key(path));
	}

	const isDir = (path: string) => dirs.has(path) || [...files.keys(), ...dirs].some((f) => f.startsWith(`${path}/`));

	return {
		files,
		dirs,
		async read(path) {
			const bytes = files.get(key(path));
			return bytes ? new Uint8Array(bytes) : null;
		},
		async write(path, data) {
			const k = key(path);
			if (isDir(k)) throw new Error(`${path} is a folder.`);
			files.set(k, encode(data));
			touch(k);
		},
		async append(path, text) {
			const k = key(path);
			const old = files.get(k) ?? new Uint8Array();
			const add = encode(text);
			const next = new Uint8Array(old.length + add.length);
			next.set(old);
			next.set(add, old.length);
			files.set(k, next);
			touch(k);
		},
		async list(dir, opts = {}) {
			const prefix = dir === '' ? '' : `${key(dir)}/`;
			const seen = new Map<string, FolderEntry>();
			for (const f of files.keys()) {
				if (!f.startsWith(prefix)) continue;
				const [name, ...rest] = f.slice(prefix.length).split('/');
				if (seen.has(name)) continue;
				const isFile = rest.length === 0;
				seen.set(name, isFile && opts.modified ? { name, kind: 'file', modified: modified.get(f), read: async () => new Uint8Array(files.get(f)!) } : { name, kind: isFile ? 'file' : 'directory' });
			}
			for (const d of dirs) {
				if (!d.startsWith(prefix)) continue;
				const [name] = d.slice(prefix.length).split('/');
				if (!seen.has(name)) seen.set(name, { name, kind: 'directory' });
			}
			return [...seen.values()];
		},
		async remove(path, opts = {}) {
			const k = key(path);
			if (files.delete(k)) return;
			if (!isDir(k)) return;
			const inside = (x: string) => x === k || x.startsWith(`${k}/`);
			if (!opts.recursive && [...files.keys(), ...dirs].some((x) => x !== k && inside(x))) throw new Error(`${path} is not empty.`);
			for (const f of [...files.keys()]) if (inside(f)) files.delete(f);
			for (const d of [...dirs]) if (inside(d)) dirs.delete(d);
		},
		async size(path) {
			return files.get(key(path))?.length ?? null;
		},
		async makeDir(path) {
			const k = key(path);
			if (files.has(k)) throw new Error(`${path} is a file.`);
			dirs.add(k);
		}
	};
}
