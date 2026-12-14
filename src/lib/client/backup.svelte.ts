import { backUpLibrary, discardBackupFiles, imagesSince, onLibraryWrite, type BackupProgress } from '#lib/data/api.ts';
import { backupDue } from '#lib/client/backup-reminder.ts';
import { readPref, writePref } from '#lib/client/prefs.ts';
import { timestamp } from '#lib/slug.ts';
import { track } from '#lib/client/analytics.ts';

/**
 * Backing up the library, shared by Settings and the reminder banner so both show the same run, and what the reminder
 * needs to know. Times are kept in this browser's preferences, which are cleared with a browser-storage library.
 */

/** When the last backup was saved or shared. */
const LAST_KEY = 'backup-last';
/** What the reminder counts from: the last backup, a restore, or the library's first opening in this browser. */
const SINCE_KEY = 'backup-since';
/** When Later was chosen, with the image count then. */
const LATER_KEY = 'backup-later';
/** The app's last change to the library. */
const CHANGED_KEY = 'library-changed';

function readTime(key: string): number | null {
	const n = Number(readPref(key));
	return Number.isFinite(n) && n > 0 ? n : null;
}

function readLater(): { at: number; images: number } | null {
	try {
		const v = JSON.parse(readPref(LATER_KEY) ?? 'null');
		return typeof v?.at === 'number' && typeof v?.images === 'number' ? v : null;
	} catch {
		return null;
	}
}

/** Paths whose writes are new or changed image records. */
const RECORD = /^outputs\/[^/]+\/[^/]+\.json$/;

class LibraryBackup {
	phase = $state<'idle' | 'running' | 'ready'>('idle');
	progress = $state<BackupProgress | null>(null);
	error = $state('');
	notice = $state('');
	/** The finished zip, until it is dismissed or the next backup starts. */
	file = $state.raw<File | null>(null);
	/** Whether this browser can hand the zip to another app (Save to Files, Drive…). */
	canShare = $state(false);
	lastBackup = $state<number | null>(readTime(LAST_KEY));
	/** A restore is replacing the library, so a backup now would read a library that is about to go. */
	restoring = $state(false);
	/** Whether the reminder is due, and the images it mentions; worked out by checkReminder(). */
	due = $state(false);
	images = $state(0);
	#abort: AbortController | null = null;
	#watching = false;

	/** Starts a backup; when the zip is ready it downloads, or waits for Share or Download where sharing works. */
	async start() {
		if (this.phase === 'running' || this.restoring) return;
		await this.dismiss();
		this.error = '';
		this.notice = '';
		this.phase = 'running';
		this.#abort = new AbortController();
		let zip: File;
		try {
			zip = await backUpLibrary({ signal: this.#abort.signal, onProgress: (p) => (this.progress = p) });
		} catch (e) {
			this.phase = 'idle';
			this.progress = null;
			if ((e as Error).name === 'AbortError') this.notice = 'Backup cancelled. Nothing was saved.';
			else this.error = `Couldn't back up the library: ${(e as Error).message}`;
			return;
		} finally {
			this.#abort = null;
		}
		track('backup_library', {});
		// A File over the temporary one, with the name it is saved as; the bytes aren't copied.
		const file = new File([zip], `image-studio-backup-${timestamp(new Date())}.zip`, { type: 'application/zip' });
		this.file = file;
		this.canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
		this.phase = 'ready';
		if (!this.canShare) this.download();
	}

	cancel() {
		this.#abort?.abort();
	}

	download() {
		const file = this.file;
		if (!file) return;
		const url = URL.createObjectURL(file);
		const a = document.createElement('a');
		a.href = url;
		a.download = file.name;
		a.click();
		// The download has read the file well before this; the link itself is no longer needed.
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
		this.#saved(`Downloaded ${file.name}.`);
	}

	/** Needs a click of its own: the browser only opens its share sheet straight after one. */
	async share() {
		const file = this.file;
		if (!file) return;
		this.error = '';
		try {
			await navigator.share({ files: [file] });
		} catch (e) {
			// Closing the share sheet isn't a failure, but nothing was saved.
			if ((e as Error).name !== 'AbortError') this.error = `Couldn't share the backup: ${(e as Error).message}`;
			return;
		}
		this.#saved(`Shared ${file.name}.`);
	}

	/** Drops the finished zip and deletes its temporary file. */
	async dismiss() {
		this.file = null;
		this.canShare = false;
		if (this.phase === 'ready') this.phase = 'idle';
		this.progress = null;
		await discardBackupFiles().catch(() => {});
	}

	#saved(notice: string) {
		const now = Date.now();
		writePref(LAST_KEY, String(now));
		writePref(SINCE_KEY, String(now));
		writePref(LATER_KEY, null);
		this.lastBackup = now;
		this.notice = notice;
		this.due = false;
		this.images = 0;
	}

	/** A restore replaced the library: its files are as good as backed up, so the reminder counts from now. */
	restored() {
		writePref(SINCE_KEY, String(Date.now()));
		writePref(LATER_KEY, null);
		this.due = false;
		this.images = 0;
	}

	/** Later: the reminder waits another REMIND_DAYS or REMIND_IMAGES from now. */
	later() {
		writePref(LATER_KEY, JSON.stringify({ at: Date.now(), images: this.images }));
		this.due = false;
	}

	/**
	 * Works out whether the reminder is due for the connected library, and keeps it up to date as images are made.
	 * The first call for a library that has never been counted starts the count from now.
	 */
	async watch() {
		if (readTime(SINCE_KEY) === null) writePref(SINCE_KEY, String(Date.now()));
		if (!this.#watching) {
			this.#watching = true;
			let timer: ReturnType<typeof setTimeout> | undefined;
			onLibraryWrite((path) => {
				writePref(CHANGED_KEY, String(Date.now()));
				if (!RECORD.test(path)) return;
				// A send writes several records at once; count once they're all in.
				clearTimeout(timer);
				timer = setTimeout(() => void this.checkReminder(), 1000);
			});
		}
		await this.checkReminder();
	}

	async checkReminder() {
		const since = readTime(SINCE_KEY) ?? Date.now();
		try {
			const { images, empty } = await imagesSince(since);
			this.images = images;
			this.due = backupDue({ now: Date.now(), since, changed: readTime(CHANGED_KEY), images, later: readLater(), empty });
		} catch {
			// The records couldn't be read; the reminder waits for the next check.
		}
	}
}

export const libraryBackup = new LibraryBackup();
