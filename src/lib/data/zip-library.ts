import { BlobReader, BlobWriter, configure, ERR_BAD_FORMAT, ERR_EOCDR_NOT_FOUND, ERR_UNSAFE_FILENAME, Uint8ArrayReader, ZipReader, ZipWriter, type Entry, type FileEntry } from '@zip.js/zip.js/index-native.js';
import { formatBytes } from '#lib/bytes.ts';
import { segments, walk, type Folder } from '#lib/data/folder.ts';

/**
 * A library as one zip, at the same paths as in the folder, except `cache/`, which is rebuilt as needed: writing it,
 * checking one before anything is restored, and restoring it into a folder. Works on any Folder and stream, and knows
 * nothing about where the library lives (backup.ts does). zip.js runs in the page (no workers), so it needs no worker
 * or blob: script past the CSP, and it uses the browser's own CompressionStream.
 */
configure({ useWebWorkers: false });

/** The rebuildable folder left out of every backup. */
const CACHE = 'cache';
/** Folders only a library has: a zip holding none of them isn't a backup of one. */
const LIBRARY_DIRS = new Set(['workspaces', 'outputs', 'refs']);
/** Image files are stored as they are: compressing them again saves almost nothing. */
const STORED = /\.(png|jpe?g|webp|gif|avif)$/i;

export interface BackupProgress {
	files: number;
	totalFiles: number;
	bytes: number;
	totalBytes: number;
}

export interface BackupOptions {
	signal?: AbortSignal;
	onProgress?: (p: BackupProgress) => void;
}

function inCache(path: string): boolean {
	return path === CACHE || path.startsWith(`${CACHE}/`);
}

/** Every file a backup holds, in a fixed order. */
export async function backupPaths(folder: Folder): Promise<string[]> {
	return (await walk(folder, '')).filter((p) => !inCache(p)).sort();
}

/**
 * Writes the library as a zip into `target`. On failure or cancel `target` is aborted, so a file behind it can be
 * thrown away. Reads one file at a time, so memory use stays at about the largest file.
 */
export async function writeBackup(folder: Folder, target: WritableStream<Uint8Array>, opts: BackupOptions = {}): Promise<void> {
	// The zip writer takes its own lock on the stream it writes to, so it gets one passed through to `out`, which
	// this function keeps the only handle on and can always abort.
	const out = target.getWriter();
	const sink = new WritableStream<Uint8Array>({ write: (c) => out.write(c), close: () => out.close(), abort: (r) => out.abort(r) });
	try {
		const paths = await backupPaths(folder);
		const sizes = await Promise.all(paths.map((p) => folder.size(p)));
		const progress: BackupProgress = { files: 0, totalFiles: paths.length, bytes: 0, totalBytes: sizes.reduce<number>((a, b) => a + (b ?? 0), 0) };
		opts.onProgress?.({ ...progress });
		const zip = new ZipWriter(sink);
		for (const path of paths) {
			opts.signal?.throwIfAborted();
			const data = await folder.read(path);
			if (data === null) continue;
			await zip.add(path, new Uint8ArrayReader(data), { level: STORED.test(path) ? 0 : undefined, signal: opts.signal });
			progress.files++;
			progress.bytes += data.length;
			opts.onProgress?.({ ...progress });
		}
		opts.signal?.throwIfAborted();
		await zip.close();
	} catch (e) {
		await out.abort(e).catch(() => {});
		throw e;
	}
}

/** A file in a backup, checked and ready to restore. */
export interface BackupFile {
	path: string;
	size: number;
	entry: FileEntry;
}

export interface CheckedBackup {
	files: BackupFile[];
	totalBytes: number;
	close: () => Promise<void>;
}

export const NOT_A_ZIP = "This file isn't a zip file. Choose a backup made with Back up library.";
export const NOT_A_LIBRARY = "This zip doesn't hold an AI Image Studio library. Choose a backup made with Back up library.";

/** The entry's path inside the library, or null for a folder entry; throws for a path that would reach outside it. */
const unsafe = (filename: string) => new Error(`This zip holds a file outside the library (${filename}), so nothing was restored.`);

function entryPath(entry: Entry): string | null {
	const name = entry.filename.replace(/\/+$/, '');
	if (entry.filename.startsWith('/') || entry.filename.startsWith('\\') || /^[A-Za-z]:/.test(entry.filename)) throw unsafe(entry.filename);
	try {
		segments(name);
	} catch {
		throw unsafe(entry.filename);
	}
	return entry.directory ? null : name;
}

/**
 * Reads a backup's list of files, without writing anything, and refuses one that isn't a zip, holds a path that
 * would reach outside the library, holds no library, or needs more than `free` bytes (null: not checked).
 */
export async function checkBackup(file: Blob, free: number | null): Promise<CheckedBackup> {
	const reader = new ZipReader(new BlobReader(file));
	const close = () => reader.close().catch(() => {});
	try {
		let entries: Entry[];
		try {
			entries = await reader.getEntries();
		} catch (e) {
			const message = (e as Error).message;
			if (message === ERR_EOCDR_NOT_FOUND || message === ERR_BAD_FORMAT) throw new Error(NOT_A_ZIP);
			// zip.js itself refuses names that would leave the folder, before the check below sees them.
			if (message === ERR_UNSAFE_FILENAME) throw unsafe((e as { filename?: string }).filename ?? 'unknown');
			throw new Error(`This zip can't be read: ${(e as Error).message}`);
		}
		const files: BackupFile[] = [];
		for (const entry of entries) {
			const path = entryPath(entry);
			if (path === null || inCache(path)) continue;
			files.push({ path, size: entry.uncompressedSize, entry: entry as FileEntry });
		}
		if (!files.some((f) => LIBRARY_DIRS.has(f.path.split('/')[0]))) throw new Error(NOT_A_LIBRARY);
		const totalBytes = files.reduce((a, f) => a + f.size, 0);
		if (free !== null && totalBytes > free) {
			throw new Error(`This backup needs ${formatBytes(totalBytes)}, but the browser has only ${formatBytes(free)} free for this site. Free some space and try again.`);
		}
		return { files, totalBytes, close };
	} catch (e) {
		await close();
		throw e;
	}
}

/** Writes a checked backup's files into `folder`. A file whose content doesn't match its listed size stops it. */
export async function restoreInto(folder: Folder, backup: CheckedBackup, opts: BackupOptions = {}): Promise<void> {
	const progress: BackupProgress = { files: 0, totalFiles: backup.files.length, bytes: 0, totalBytes: backup.totalBytes };
	opts.onProgress?.({ ...progress });
	for (const f of backup.files) {
		opts.signal?.throwIfAborted();
		const blob = await f.entry.getData(new BlobWriter(), { signal: opts.signal });
		if (blob.size !== f.size) throw new Error(`The backup is damaged: ${f.path} doesn't match its listed size.`);
		await folder.write(f.path, new Uint8Array(await blob.arrayBuffer()));
		progress.files++;
		progress.bytes += f.size;
		opts.onProgress?.({ ...progress });
	}
}
