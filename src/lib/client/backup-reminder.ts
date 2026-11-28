import { plural } from '#lib/client/format.ts';

/** When the backup reminder shows, for a library kept in browser storage. */

const DAY = 24 * 60 * 60 * 1000;
export const REMIND_DAYS = 7;
export const REMIND_IMAGES = 20;

export interface ReminderState {
	now: number;
	/** What the reminder counts from: the last backup, a restore, or when the library was first opened here. */
	since: number;
	/** The app's last change to the library, or null when none is known. */
	changed: number | null;
	/** Images made after `since`. */
	images: number;
	/** When Later was chosen, and how many images there were then; null when it wasn't since `since`. */
	later: { at: number; images: number } | null;
	/** The library holds no images or recipes. */
	empty: boolean;
}

/**
 * Due once the library has changed since `since` and either REMIND_DAYS have passed or REMIND_IMAGES images have
 * been made. After Later, both count again from then.
 */
export function backupDue(s: ReminderState): boolean {
	if (s.empty || s.changed === null || s.changed <= s.since) return false;
	const from = s.later && s.later.at >= s.since ? s.later : { at: s.since, images: 0 };
	return s.now - from.at >= REMIND_DAYS * DAY || s.images - from.images >= REMIND_IMAGES;
}

/** "today", "yesterday" or "9 days ago", by calendar days in local time. */
export function daysAgo(then: number, now: number): string {
	const day = (t: number) => {
		const d = new Date(t);
		return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
	};
	const n = Math.max(0, Math.round(day(now) - day(then)));
	return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

/** What the reminder says is at risk. */
export function reminderText(images: number, lastBackup: number | null, now: number): string {
	if (lastBackup === null) return images ? `${plural(images, 'image')} ${images === 1 ? "isn't" : "aren't"} backed up yet.` : "Your library hasn't been backed up yet.";
	const when = daysAgo(lastBackup, now);
	return images ? `${plural(images, 'new image')} since your last backup, ${when}.` : `Your library has changed since your last backup, ${when}.`;
}
