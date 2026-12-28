import { SETTINGS_LABEL } from '#lib/labels.ts';
import { segments, type Folder, type FolderEntry } from '#lib/data/folder.ts';

/** How many times a write is tried when close() reports that the file changed underneath it. */
const WRITE_ATTEMPTS = 3;

/** The library folder itself can't be used: it was moved or deleted, or access was taken back. */
export class FolderUnavailableError extends Error {}

/** Errors that mean "nothing there" rather than a real failure. */
function isMissing(e: unknown): boolean {
	return e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError');
}

/** What to say when the library folder as a whole can't be used. */
export interface FolderWording {
	/** The folder itself is not there. */
	gone: string;
	/** The browser no longer lets the page use it. */
	denied: string;
}

/** The wording for a folder the user picked. */
export function pickedWording(name: string): FolderWording {
	return {
		gone: `The library folder "${name}" can't be found. It may have been moved, renamed or deleted. Use ${SETTINGS_LABEL} to choose it again.`,
		denied: `This page no longer has access to the library folder "${name}". Use ${SETTINGS_LABEL} to allow it again.`
	};
}

/**
 * A Folder over a directory handle (File System Access API): a folder the user picked, or one in the browser's
 * private storage. `wording` explains a folder that can't be used.
 */
export function handleFolder(root: FileSystemDirectoryHandle, wording: FolderWording = pickedWording(root.name)): Folder {
	const gone = () => new FolderUnavailableError(wording.gone);
	const denied = () => new FolderUnavailableError(wording.denied);

	/** Whether the folder itself has disappeared, as opposed to something inside it. */
	async function rootGone(): Promise<boolean> {
		try {
			await root.entries().next();
			return false;
		} catch (e) {
			return e instanceof DOMException && e.name === 'NotFoundError';
		}
	}

	/** "Not found" inside the folder is normal; the folder itself not being there is not. */
	async function missing(): Promise<null> {
		if (await rootGone()) throw gone();
		return null;
	}

	/** Turns browser errors about the folder as a whole into a plain explanation. */
	async function explain(e: unknown): Promise<never> {
		if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw denied();
		if (e instanceof DOMException && e.name === 'NotFoundError' && (await rootGone())) throw gone();
		throw e;
	}

	async function dir(parts: string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
		let d = root;
		for (const p of parts) {
			try {
				d = await d.getDirectoryHandle(p, { create });
			} catch (e) {
				if (!create && isMissing(e)) return missing();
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
			if (!create && isMissing(e)) return missing();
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

	const folder: Folder = {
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
		async list(path, opts = {}) {
			const d = await dir(segments(path), false);
			if (!d) return [];
			const handles: [string, FileSystemHandle][] = [];
			for await (const entry of d.entries()) handles.push(entry);
			// Reading each file's time is a separate call per file; done side by side, it costs a fraction of reading them.
			return Promise.all(
				handles.map(async ([name, h]): Promise<FolderEntry> => {
					if (!opts.modified || h.kind !== 'file') return { name, kind: h.kind };
					const file = await (h as FileSystemFileHandle).getFile();
					return { name, kind: 'file', modified: file.lastModified, read: async () => new Uint8Array(await file.arrayBuffer()) };
				})
			);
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
		},
		async makeDir(path) {
			await dir(segments(path), true);
		}
	};

	// Every operation reports a lost folder or lost access the same plain way.
	const wrapped = {} as Folder;
	for (const [key, fn] of Object.entries(folder) as [keyof Folder, (...a: unknown[]) => Promise<unknown>][]) {
		(wrapped as unknown as Record<string, unknown>)[key] = (...args: unknown[]) => fn(...args).catch((e) => (e instanceof FolderUnavailableError ? Promise.reject(e) : explain(e)));
	}
	return wrapped;
}
