/**
 * The What's new notes in `static/whats-new.json`: the last few user-facing releases, newest first, each a few
 * plain lines. Every build bundles its own copy; an out-of-date tab compares it with the deployed one to list
 * the releases it hasn't seen. `scripts/whats-new.mjs` adds releases and uses the same checks.
 */

export const MAX_RELEASES = 5;
export const MAX_NOTES = 5;
export const MAX_NOTE_LENGTH = 120;

export interface Release {
	/** When the release was added, as `Date.prototype.toISOString()` gives it, so ids sort as text. */
	id: string;
	notes: string[];
}

export interface WhatsNew {
	releases: Release[];
}

export interface Unseen {
	/** Releases newer than the tab's own newest one, newest first. */
	releases: Release[];
	/** The tab is older than every release kept, so releases in between may have been dropped. */
	cutOff: boolean;
}

/** Why a note can't be used, or null when it can. */
export function noteProblem(note: string): string | null {
	if (note.trim() === '') return 'is empty';
	if (note !== note.trim()) return 'has spaces at the start or end';
	if (/[\r\n]/.test(note)) return 'has a line break';
	if (note.length > MAX_NOTE_LENGTH) return `is longer than ${MAX_NOTE_LENGTH} characters`;
	return null;
}

function isIsoId(id: unknown): id is string {
	if (typeof id !== 'string') return false;
	const time = Date.parse(id);
	return !Number.isNaN(time) && new Date(time).toISOString() === id;
}

/** Every problem with a parsed notes file, empty when it is valid. */
export function whatsNewProblems(value: unknown): string[] {
	if (typeof value !== 'object' || value === null || !Array.isArray((value as WhatsNew).releases)) return ['needs a "releases" list'];
	const { releases } = value as { releases: unknown[] };
	const problems: string[] = [];
	if (releases.length > MAX_RELEASES) problems.push(`has more than ${MAX_RELEASES} releases`);
	let previous: string | null = null;
	releases.forEach((r, i) => {
		const where = `release ${i + 1}`;
		if (typeof r !== 'object' || r === null) {
			problems.push(`${where} isn't an object`);
			return;
		}
		const { id, notes } = r as Record<string, unknown>;
		if (Object.keys(r).some((k) => k !== 'id' && k !== 'notes')) problems.push(`${where} has fields other than "id" and "notes"`);
		if (!isIsoId(id)) problems.push(`${where} needs an ISO timestamp id`);
		else {
			if (previous !== null && id >= previous) problems.push(`${where} isn't older than the one before it`);
			previous = id;
		}
		if (!Array.isArray(notes) || notes.length === 0 || notes.length > MAX_NOTES) {
			problems.push(`${where} needs 1 to ${MAX_NOTES} notes`);
			return;
		}
		notes.forEach((n, j) => {
			const problem = typeof n === 'string' ? noteProblem(n) : 'isn\'t text';
			if (problem) problems.push(`${where}, note ${j + 1} ${problem}`);
		});
	});
	return problems;
}

/** The notes file, or null when it isn't valid. */
export function parseWhatsNew(value: unknown): WhatsNew | null {
	return whatsNewProblems(value).length ? null : (value as WhatsNew);
}

/** The deployed releases a tab built with `bundled` hasn't seen. */
export function unseenReleases(bundled: WhatsNew, deployed: WhatsNew): Unseen {
	const current = bundled.releases[0]?.id;
	if (current === undefined) return { releases: deployed.releases, cutOff: false };
	const releases = deployed.releases.filter((r) => r.id > current);
	return { releases, cutOff: releases.length > 0 && releases.length === deployed.releases.length };
}

/** A file with `notes` added as the newest release, keeping at most `MAX_RELEASES`. */
export function addRelease(file: WhatsNew, notes: string[], now: Date): WhatsNew {
	let id = now.toISOString();
	const newest = file.releases[0]?.id;
	// Ids must keep increasing even if the clock is behind the newest release.
	if (newest !== undefined && id <= newest) id = new Date(Date.parse(newest) + 1).toISOString();
	return { releases: [{ id, notes }, ...file.releases].slice(0, MAX_RELEASES) };
}

/** Releases made on the same day, under that day's date, with their notes newest first. */
export interface ReleaseDay {
	/** The date as `dateOf` gives it. */
	date: string;
	/** The newest release's id, unique per day. */
	key: string;
	notes: string[];
}

/** Groups releases (newest first) by the date `dateOf` gives each id, so a day with several releases shows once. */
export function releasesByDay(releases: Release[], dateOf: (id: string) => string): ReleaseDay[] {
	const days: ReleaseDay[] = [];
	for (const r of releases) {
		const date = dateOf(r.id);
		const last = days.at(-1);
		if (last?.date === date) last.notes.push(...r.notes);
		else days.push({ date, key: r.id, notes: [...r.notes] });
	}
	return days;
}
