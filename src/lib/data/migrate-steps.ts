import { FORMATS, type FileKind } from '#lib/types.ts';

/*
 * The only code that knows what older library files looked like. Each step turns a file of one format into the
 * next (it doesn't set `format`; upgrade does), losing nothing the new shape can hold. A null step means files of
 * that format can't be converted without real loss, so they stay unreadable. Every format below a kind's current
 * one has an entry, null or not; the tests check that.
 */

/** A file's parsed contents. A step returns a new object; it never changes the one it is given. */
export type FileData = Record<string, unknown>;
export type Step = (file: FileData) => FileData;

function isMessage(e: unknown): e is FileData {
	const o = e as FileData | null;
	return !!o && typeof o === 'object' && o.kind === 'message' && !!o.setup && typeof o.setup === 'object';
}

/** For each kind, by the format a file is in, the step that turns it into the next format. */
export const STEPS: { [K in FileKind]: Record<number, Step | null> } = {
	workspace: {
		// Format 2 added the description (context for the helper models) and the rules sent with every image.
		1: (w) => ({ ...w, description: '', rules: [] }),
		// Format 3 dropped the workspace's source artwork folder. The folder itself stays on disk, untouched.
		2: ({ sourceDir: _sourceDir, ...w }) => w
	},
	session: {
		// Format 2 records, for each message, the guide for marked changes it sent (none before they existed).
		1: (s) => ({
			...s,
			chat: Array.isArray(s.chat) ? s.chat.map((e) => (isMessage(e) ? { ...e, setup: { ...(e.setup as FileData), guide: null } } : e)) : s.chat
		})
	},
	recipe: {},
	record: {
		// Format 2 records, for marked changes, the areas and the model's own image kept beside the result. Earlier
		// results never stored their areas, so none of them has any.
		1: (r) => ({ ...r, marked: null })
	},
	usage: {}
};

/** Kinds with at least one step that converts: only their files can be older than the current format and convertible. */
export function convertible(): FileKind[] {
	return (Object.keys(STEPS) as FileKind[]).filter((k) => Object.values(STEPS[k]).some((step) => step !== null));
}

/**
 * The file brought up to its kind's current format, or null when it needn't or can't be: already current, from
 * another version of the app (a newer or unknown format), not an object with a format number, or a format whose
 * step is null. Anything left as it is gets the usual check when it is read.
 */
export function upgrade(kind: FileKind, value: unknown): FileData | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	let file = value as FileData;
	const current = FORMATS[kind];
	if (typeof file.format !== 'number' || !Number.isInteger(file.format) || file.format >= current) return null;
	while ((file.format as number) < current) {
		const step = STEPS[kind][file.format as number];
		if (!step) return null;
		file = { ...step(file), format: (file.format as number) + 1 };
	}
	return file;
}
