import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_NOTE_LENGTH, addRelease, parseWhatsNew, releasesByDay, unseenReleases, whatsNewProblems, type Release, type WhatsNew } from '#lib/whats-new.ts';

const rel = (day: number, notes = [`Change on day ${day}`]): Release => ({ id: new Date(Date.UTC(2026, 10, day)).toISOString(), notes });
const file = (...days: number[]): WhatsNew => ({ releases: days.map((d) => rel(d)) });

describe('whatsNewProblems', () => {
	it('accepts a valid file and an empty one', () => {
		expect(whatsNewProblems(file(5, 4, 3, 2, 1))).toEqual([]);
		expect(whatsNewProblems({ releases: [] })).toEqual([]);
	});

	it('rejects a file without a releases list', () => {
		expect(whatsNewProblems(null)).toHaveLength(1);
		expect(whatsNewProblems({ notes: [] })).toHaveLength(1);
		expect(whatsNewProblems([])).toHaveLength(1);
	});

	it('rejects more than five releases', () => {
		expect(whatsNewProblems(file(6, 5, 4, 3, 2, 1))).toEqual(['has more than 5 releases']);
	});

	it('rejects ids that are not ISO timestamps, repeated or out of order', () => {
		expect(whatsNewProblems({ releases: [{ id: '2026-11-26', notes: ['x'] }] })).toHaveLength(1);
		expect(whatsNewProblems({ releases: [{ id: 3, notes: ['x'] }] })).toHaveLength(1);
		expect(whatsNewProblems(file(2, 2))).toEqual(["release 2 isn't older than the one before it"]);
		expect(whatsNewProblems(file(1, 2))).toEqual(["release 2 isn't older than the one before it"]);
	});

	it('needs one to five plain notes, each within the length limit', () => {
		expect(whatsNewProblems({ releases: [rel(1, [])] })).toHaveLength(1);
		expect(whatsNewProblems({ releases: [rel(1, ['a', 'b', 'c', 'd', 'e', 'f'])] })).toHaveLength(1);
		expect(whatsNewProblems({ releases: [rel(1, ['x'.repeat(MAX_NOTE_LENGTH)])] })).toEqual([]);
		expect(whatsNewProblems({ releases: [rel(1, ['x'.repeat(MAX_NOTE_LENGTH + 1)])] })).toHaveLength(1);
		expect(whatsNewProblems({ releases: [rel(1, ['  '])] })).toHaveLength(1);
		expect(whatsNewProblems({ releases: [rel(1, [' padded'])] })).toHaveLength(1);
		expect(whatsNewProblems({ releases: [rel(1, ['two\nlines'])] })).toHaveLength(1);
		expect(whatsNewProblems({ releases: [{ id: rel(1).id, notes: [7] }] })).toHaveLength(1);
	});

	it('rejects extra fields on a release', () => {
		expect(whatsNewProblems({ releases: [{ ...rel(1), title: 'x' }] })).toHaveLength(1);
	});
});

describe('parseWhatsNew', () => {
	it('returns the file when valid and null when not', () => {
		const f = file(2, 1);
		expect(parseWhatsNew(f)).toBe(f);
		expect(parseWhatsNew({ releases: 'no' })).toBeNull();
	});
});

describe('unseenReleases', () => {
	it('is empty when the tab has the newest release', () => {
		expect(unseenReleases(file(3, 2), file(3, 2))).toEqual({ releases: [], cutOff: false });
	});

	it('lists one missed release', () => {
		expect(unseenReleases(file(3, 2), file(4, 3, 2))).toEqual({ releases: [rel(4)], cutOff: false });
	});

	it('lists every missed release, newest first', () => {
		expect(unseenReleases(file(2, 1), file(5, 4, 3, 2, 1))).toEqual({ releases: [rel(5), rel(4), rel(3)], cutOff: false });
	});

	it('lists every kept release and says earlier ones were cut off when the tab is older than all of them', () => {
		expect(unseenReleases(file(1), file(9, 8, 7, 6, 5))).toEqual({ releases: file(9, 8, 7, 6, 5).releases, cutOff: true });
	});

	it('lists every deployed release when the tab had none', () => {
		expect(unseenReleases(file(), file(2, 1))).toEqual({ releases: [rel(2), rel(1)], cutOff: false });
	});

	it('is empty when nothing is deployed or the tab is newer than the deployed file', () => {
		expect(unseenReleases(file(2), file())).toEqual({ releases: [], cutOff: false });
		expect(unseenReleases(file(4, 3), file(3, 2))).toEqual({ releases: [], cutOff: false });
	});
});

describe('addRelease', () => {
	const now = new Date(Date.UTC(2026, 10, 20, 12));

	it('adds the release first with the current time as its id', () => {
		expect(addRelease(file(2, 1), ['New'], now)).toEqual({ releases: [{ id: now.toISOString(), notes: ['New'] }, rel(2), rel(1)] });
	});

	it('keeps only the newest five', () => {
		const next = addRelease(file(5, 4, 3, 2, 1), ['New'], now);
		expect(next.releases.map((r) => r.id)).toEqual([now.toISOString(), rel(5).id, rel(4).id, rel(3).id, rel(2).id]);
		expect(whatsNewProblems(next)).toEqual([]);
	});

	it('keeps ids increasing when the clock is behind the newest release', () => {
		const next = addRelease(file(25), ['New'], now);
		expect(next.releases[0].id > rel(25).id).toBe(true);
		expect(whatsNewProblems(next)).toEqual([]);
	});
});

describe('static/whats-new.json', () => {
	it('is a valid notes file', () => {
		const committed = JSON.parse(readFileSync(new URL('../../static/whats-new.json', import.meta.url), 'utf8'));
		expect(whatsNewProblems(committed)).toEqual([]);
	});
});

describe('releasesByDay', () => {
	const at = (iso: string, notes: string[]): Release => ({ id: iso, notes });
	const day = (id: string) => id.slice(0, 10);

	it('puts releases from the same day under one date, newest notes first', () => {
		const releases = [at('2026-11-27T22:00:00.000Z', ['C']), at('2026-11-27T17:00:00.000Z', ['A', 'B']), at('2026-11-26T09:00:00.000Z', ['D'])];
		expect(releasesByDay(releases, day)).toEqual([
			{ date: '2026-11-27', key: '2026-11-27T22:00:00.000Z', notes: ['C', 'A', 'B'] },
			{ date: '2026-11-26', key: '2026-11-26T09:00:00.000Z', notes: ['D'] }
		]);
	});

	it('is empty for no releases, and never changes the releases it is given', () => {
		expect(releasesByDay([], day)).toEqual([]);
		const one = at('2026-11-27T22:00:00.000Z', ['C']);
		const other = at('2026-11-27T21:00:00.000Z', ['D']);
		releasesByDay([one, other], day);
		expect(one.notes).toEqual(['C']);
	});
});
