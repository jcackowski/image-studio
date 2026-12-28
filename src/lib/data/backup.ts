import { timeStamp } from '#lib/data/folder.ts';
import { folder, queued } from '#lib/data/context.ts';
import { handleFolder } from '#lib/data/folder-fsa.ts';
import { folderContents } from '#lib/data/library.ts';
import { BROWSER_WORDING, discardBrowserLibrary, freeSpace, newBrowserLibrary, storageRoot, switchBrowserLibrary } from '#lib/data/browser-storage.ts';
import type { BackupOptions } from '#lib/data/zip-library.ts';

/**
 * Backing up and restoring the connected library: the zip is built in a temporary file in browser storage, and a
 * restore fills a new folder (browser storage) or an empty picked folder. The zip itself is zip-library.ts.
 */
/** Temporary zips in browser storage, made while a backup runs and kept until it has been saved. */
const TEMP_ZIP = /^backup-.+\.zip\.part$/;

/** The zip code, downloaded when a backup or restore first needs it: it is large, and most visits need neither. */
async function zipLibrary() {
	try {
		return await import('#lib/data/zip-library.ts');
	} catch {
		throw new Error("The part of the app that reads and writes zip files couldn't be loaded. Check the connection, then reload the page and try again.");
	}
}

/** Deletes temporary backup zips left in browser storage. */
export async function discardBackupFiles(): Promise<void> {
	const root = await storageRoot();
	const names: string[] = [];
	for await (const [name, h] of root.entries()) if (h.kind === 'file' && TEMP_ZIP.test(name)) names.push(name);
	await Promise.all(names.map((n) => root.removeEntry(n).catch(() => {})));
}

/** A plain message for a failed backup or restore; an AbortError (cancelled) passes through. */
function explainStorage(e: unknown): unknown {
	if (e instanceof DOMException && e.name === 'QuotaExceededError') return new Error("There isn't enough free space on this device. Free some space and try again.");
	return e;
}

/**
 * Zips the connected library into a temporary file in browser storage, never all in memory, and returns it.
 * Changes to the library wait until it is done, so the zip never holds a half-changed file. The file stays until
 * discardBackupFiles().
 */
export function backUpLibrary(opts: BackupOptions = {}): Promise<File> {
	return queued(async () => {
		const { writeBackup } = await zipLibrary();
		await discardBackupFiles();
		const root = await storageRoot();
		const name = `backup-${timeStamp()}.zip.part`;
		try {
			const handle = await root.getFileHandle(name, { create: true });
			await writeBackup(folder(), await handle.createWritable(), opts);
			return await handle.getFile();
		} catch (e) {
			await root.removeEntry(name).catch(() => {});
			throw explainStorage(e);
		}
	});
}

/** Where a restore goes: a new library in browser storage, or an empty folder the user picked. */
export type RestoreTarget = { source: 'browser' } | { source: 'picked'; folder: FileSystemDirectoryHandle };

/**
 * Restores a backup and returns the folder now holding the library, for the app to connect to. Into browser storage,
 * the backup is written into a new folder that replaces the library only once every file is in; a failure deletes
 * the new folder and leaves the old library as it was. A picked folder must be empty. Nothing is written until the
 * zip has been checked. Writes go to a folder that isn't connected yet, so they aren't announced; connecting to it
 * afterwards starts every cache afresh.
 */
export function restoreLibrary(file: Blob, target: RestoreTarget, opts: BackupOptions = {}): Promise<FileSystemDirectoryHandle> {
	// Queued so a running change to the connected library finishes before its folder can be replaced.
	return queued(async () => {
		const { checkBackup, restoreInto } = await zipLibrary();
		if (target.source === 'picked') {
			const into = handleFolder(target.folder);
			if ((await folderContents(into)) !== 'empty') throw new Error(`"${target.folder.name}" already has files in it. Choose an empty folder to restore into.`);
			const checked = await checkBackup(file, null);
			try {
				await restoreInto(into, checked, opts);
			} catch (e) {
				throw explainStorage(e);
			} finally {
				await checked.close();
			}
			return target.folder;
		}
		const checked = await checkBackup(file, await freeSpace());
		let next: FileSystemDirectoryHandle | null = null;
		try {
			next = await newBrowserLibrary(timeStamp());
			await restoreInto(handleFolder(next, BROWSER_WORDING), checked, opts);
			await switchBrowserLibrary(next);
			return next;
		} catch (e) {
			if (next) await discardBrowserLibrary(next);
			throw explainStorage(e);
		} finally {
			await checked.close();
		}
	});
}
