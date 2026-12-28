import { FORMATS, type FileKind } from '#lib/types.ts';

/*
 * The only code that knows what older library files looked like. Each step turns a file of one format into the
 * next (it doesn't set `format`; upgrade does), losing nothing the new shape can hold. A null step means files of
 * that format can't be converted without real loss, so they stay unreadable. Every format below a kind's current
 * one has an entry, null or not; the tests check that.
 */

/** A file's parsed contents. A step returns a new object; it never changes the one it is given. */
export type FileData = Record<string, unknown>;

/** What a usage step may look up in the rest of the library; the other kinds' steps get NO_CONTEXT. */
export interface StepContext {
	/** Each result record's session, by the result's uid (records in the trash included). */
	sessionOfResult: ReadonlyMap<string, string>;
}

export type Step = (file: FileData, context: StepContext) => FileData;

/** A context with nothing in it, for converting a file on its own. */
export const NO_CONTEXT: StepContext = { sessionOfResult: new Map() };

function isMessage(e: unknown): e is FileData {
	const o = e as FileData | null;
	return !!o && typeof o === 'object' && o.kind === 'message' && !!o.setup && typeof o.setup === 'object';
}

/** `o` without `key`. */
function withoutKey(o: FileData, key: string): FileData {
	const { [key]: _gone, ...rest } = o;
	return rest;
}

/** Recipe content without defaults.keepFromImage. */
function withoutPins(c: FileData): FileData {
	return c.defaults && typeof c.defaults === 'object' ? { ...c, defaults: withoutKey(c.defaults as FileData, 'keepFromImage') } : c;
}

/**
 * A format 2 marked record's notes, read back from its `idea`: one "N (colour): note." line per area, then perhaps
 * "For all of them: note.". The full stop the summary added to a note without one is left on. When the lines
 * don't account for every area, the notes are empty.
 */
function notesFromSummary(r: FileData): { notes: string[]; note: string } {
	const areas = Array.isArray((r.marked as FileData).areas) ? ((r.marked as FileData).areas as unknown[]).length : 0;
	const lines = typeof r.idea === 'string' ? r.idea.split('\n') : [];
	const notes: string[] = [];
	let note = '';
	for (const line of lines) {
		const area = /^(\d+) \([a-z]+\): (.*)$/.exec(line);
		const all = /^For all of them: (.*)$/.exec(line);
		if (area && Number(area[1]) === notes.length + 1) notes.push(area[2]);
		else if (all) note = all[1];
		else return { notes: [], note: '' };
	}
	return notes.length === areas ? { notes, note } : { notes: [], note: '' };
}

/** A format 4 marked record's requests: the whole image, once per model image kept beside it (at least once). */
function wholeCrops(r: FileData): FileData[] {
	const m = r.marked as FileData;
	const count = Array.isArray(m.areas) ? m.areas.length : 0;
	const raw = m.kept === 'areas' && Array.isArray(m.raw) ? m.raw.length : 0;
	return Array.from({ length: Math.max(1, raw) }, (_, i) => ({
		areas: Array.from({ length: count }, (_, a) => a),
		box: { x: 0, y: 0, w: 1, h: 1 },
		model: r.model,
		settings: r.settings,
		costUsd: i === 0 ? r.costUsd : null
	}));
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
		}),
		// Format 3 dropped Keep: what the next message keeps comes from the session's recipes alone, and an Apply recipe
		// restyle is waiting for the next message instead. A session's own Keep choices are lost; they were switches.
		2: ({ keep: _keep, ...s }) => ({
			...s,
			recipes: Array.isArray(s.recipes) ? s.recipes.map((r) => (r && typeof r === 'object' ? withoutKey(r as FileData, 'keepFromImage') : r)) : s.recipes,
			restyle: null
		}),
		// Format 4 keeps the aspect and resolution for new images only; an image made from another keeps its own. An
		// empty one was sent as the app's default, so it becomes that: 1:1 and 1K.
		3: ({ aspect, resolution, ...s }) => ({
			...s,
			newImage: { aspect: typeof aspect === 'string' && aspect ? aspect : '1:1', resolution: typeof resolution === 'string' && resolution ? resolution : '1K' }
		}),
		// Format 5 dropped Plan image: the session's plan and its model. The prompt it wrote is in the chat.
		4: (s) => withoutKey(withoutKey(s, 'plan'), 'planModel')
	},
	recipe: {
		// Format 2 dropped the aspects kept from a session's first image, in the recipe and every earlier version.
		1: (r) => ({
			...withoutPins(r),
			history: Array.isArray(r.history) ? r.history.map((v) => (v && typeof v === 'object' ? withoutPins(v as FileData) : v)) : r.history
		})
	},
	record: {
		// Format 2 records, for marked changes, the areas and the model's own image kept beside the result. Earlier
		// results never stored their areas, so none of them has any.
		1: (r) => ({ ...r, marked: null }),
		// Format 3 keeps each marked area's note and the note for all of them, so a marked edit can be tried again.
		// Format 2 had them only in `idea`, as marksSummary lines; a record whose lines don't match gets none.
		2: (r) => ({ ...r, marked: r.marked && typeof r.marked === 'object' ? { ...(r.marked as FileData), ...notesFromSummary(r) } : r.marked }),
		// Format 4 can hold an image added from a file instead of made by a model; every earlier result was made.
		3: (r) => ({ ...r, imported: null }),
		// Format 5 records each request of a marked change: its areas, crop, model, settings and cost. Earlier marked
		// changes sent the whole image once, so each gets one crop of the whole image with all its areas and the
		// record's own model, settings and cost (one per model image kept beside it, the cost on the first).
		4: (r) => ({ ...r, marked: r.marked && typeof r.marked === 'object' ? { ...(r.marked as FileData), crops: wholeCrops(r) } : r.marked })
	},
	usage: {
		// Format 2 names the session each call was made for. An image line takes its result's session while the result's
		// record is still in the library (the trash counts); any other line, and an image deleted for good, gets none.
		1: (u, context) => ({ ...u, session: (typeof u.resultId === 'string' && context.sessionOfResult.get(u.resultId)) || null })
	}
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
export function upgrade(kind: FileKind, value: unknown, context: StepContext = NO_CONTEXT): FileData | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	let file = value as FileData;
	const current = FORMATS[kind];
	if (typeof file.format !== 'number' || !Number.isInteger(file.format) || file.format >= current) return null;
	while ((file.format as number) < current) {
		const step = STEPS[kind][file.format as number];
		if (!step) return null;
		file = { ...step(file, context), format: (file.format as number) + 1 };
	}
	return file;
}
