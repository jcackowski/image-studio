import { segments, type Folder, type FolderEntry } from './folder';

/** How many times a write is tried when close() reports that the file changed underneath it. */
const WRITE_ATTEMPTS = 3;

/** Errors that mean "nothing there" rather than a real failure. */
function isMissing(e: unknown): boolean {
	return e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError');
}

/** A Folder over a directory the user picked (File System Access API, Chrome and Edge). */
export function handleFolder(root: FileSystemDirectoryHandle): Folder {
	async function dir(parts: string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
		let d = root;
		for (const p of parts) {
			try {
				d = await d.getDirectoryHandle(p, { create });
			} catch (e) {
				if (!create && isMissing(e)) return null;
				throw e;
			}
		}
		return d;
	}

	async function file(path: string, create: boolean): Promise<FileSystemFileHandle | null> {
		const parts = segments(path);
		const name = parts.pop();
		if (!name) throw new Error('A file path is required.');
		const parent = await dir(parts, create);
		if (!parent) return null;
		try {
			return await parent.getFileHandle(name, { create });
		} catch (e) {
			if (!create && isMissing(e)) return null;
			throw e;
		}
	}

	/**
	 * Writes through a stream; the browser applies the changes to the file only on close().
	 * On Windows, close() sometimes fails with InvalidStateError on a file that was just created,
	 * leaving it empty; the write is then simply done again.
	 */
	async function writeStream(handle: FileSystemFileHandle, keepExistingData: boolean, fill: (w: FileSystemWritableFileStream) => Promise<void>) {
		for (let attempt = 1; ; attempt++) {
			const w = await handle.createWritable({ keepExistingData });
			try {
				await fill(w);
				await w.close();
				return;
			} catch (e) {
				await w.abort().catch(() => {});
				if (!(e instanceof DOMException && e.name === 'InvalidStateError') || attempt >= WRITE_ATTEMPTS) throw e;
			}
		}
	}

	return {
		async read(path) {
			const h = await file(path, false);
			if (!h) return null;
			return new Uint8Array(await (await h.getFile()).arrayBuffer());
		},
		async write(path, data) {
			const h = (await file(path, true))!;
			await writeStream(h, false, (w) => w.write(data as FileSystemWriteChunkType));
		},
		async append(path, text) {
			const h = (await file(path, true))!;
			await writeStream(h, true, async (w) => {
				await w.seek((await h.getFile()).size);
				await w.write(text);
			});
		},
		async list(path) {
			const d = await dir(segments(path), false);
			if (!d) return [];
			const out: FolderEntry[] = [];
			for await (const [name, h] of d.entries()) out.push({ name, kind: h.kind });
			return out;
		},
		async remove(path, opts = {}) {
			const parts = segments(path);
			const name = parts.pop();
			if (!name) throw new Error('Refusing to remove the library folder itself.');
			const parent = await dir(parts, false);
			if (!parent) return;
			try {
				await parent.removeEntry(name, { recursive: !!opts.recursive });
			} catch (e) {
				if (!isMissing(e)) throw e;
			}
		},
		async size(path) {
			const h = await file(path, false);
			return h ? (await h.getFile()).size : null;
		}
	};
}
