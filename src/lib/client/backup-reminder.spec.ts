import { describe, expect, it } from 'vitest';
import { backupDue, daysAgo, reminderText, type ReminderState } from '#lib/client/backup-reminder.ts';

const DAY = 24 * 60 * 60 * 1000;
const since = Date.UTC(2026, 10, 1, 12);
const base: ReminderState = { now: since + DAY, since, changed: since + 1000, images: 0, later: null, empty: false };

describe('backupDue', () => {
	it('stays quiet without changes since the last backup', () => {
		expect(backupDue({ ...base, changed: null, now: since + 30 * DAY })).toBe(false);
		expect(backupDue({ ...base, changed: since, now: since + 30 * DAY, images: 50 })).toBe(false);
	});

	it('is due after 7 days with changes', () => {
		expect(backupDue({ ...base, now: since + 7 * DAY - 1 })).toBe(false);
		expect(backupDue({ ...base, now: since + 7 * DAY })).toBe(true);
	});

	it('is due after 20 new images', () => {
		expect(backupDue({ ...base, images: 19 })).toBe(false);
		expect(backupDue({ ...base, images: 20 })).toBe(true);
	});

	it('is due when both have passed', () => {
		expect(backupDue({ ...base, images: 25, now: since + 9 * DAY })).toBe(true);
	});

	it('after Later, waits another 7 days or 20 images', () => {
		const later = { at: since + 8 * DAY, images: 21 };
		expect(backupDue({ ...base, later, images: 21, now: since + 9 * DAY })).toBe(false);
		expect(backupDue({ ...base, later, images: 40, now: since + 9 * DAY })).toBe(false);
		expect(backupDue({ ...base, later, images: 41, now: since + 9 * DAY })).toBe(true);
		expect(backupDue({ ...base, later, images: 21, now: since + 15 * DAY })).toBe(true);
	});

	it('ignores a Later from before the last backup', () => {
		expect(backupDue({ ...base, later: { at: since - DAY, images: 0 }, images: 20 })).toBe(true);
	});

	it('stays quiet straight after a restore, which moves `since` past the restored files', () => {
		const restored = since + 10 * DAY;
		expect(backupDue({ ...base, since: restored, changed: restored - 5, now: restored + 1, images: 0 })).toBe(false);
	});

	it('never shows for an empty library', () => {
		expect(backupDue({ ...base, empty: true, now: since + 30 * DAY })).toBe(false);
	});
});

describe('reminder wording', () => {
	const now = new Date(2026, 10, 28, 9).getTime();
	it('says how long ago', () => {
		expect(daysAgo(new Date(2026, 10, 28, 1).getTime(), now)).toBe('today');
		expect(daysAgo(new Date(2026, 10, 27, 23).getTime(), now)).toBe('yesterday');
		expect(daysAgo(new Date(2026, 10, 19, 12).getTime(), now)).toBe('9 days ago');
	});

	it('says what is at risk', () => {
		expect(reminderText(12, new Date(2026, 10, 19).getTime(), now)).toBe('12 new images since your last backup, 9 days ago.');
		expect(reminderText(1, null, now)).toBe("1 image isn't backed up yet.");
		expect(reminderText(3, null, now)).toBe("3 images aren't backed up yet.");
		expect(reminderText(0, null, now)).toBe("Your library hasn't been backed up yet.");
		expect(reminderText(0, new Date(2026, 10, 27).getTime(), now)).toBe('Your library has changed since your last backup, yesterday.');
	});
});
