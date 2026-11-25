import { folder, onFolderChange, type FolderChange } from '#lib/data/context.ts';
import { writeJson } from '#lib/data/folder.ts';
import type { OutputSidecar } from '#lib/types.ts';
import { checkRecord } from '#lib/data/validate.ts';

/**
 * The image records under outputs/<month>/, read once and then kept in step with the folder:
 * - the app's own changes to a record update or drop it here as they are made, so nothing is read again;
 * - changes elsewhere in the folder (sessions, usage, thumbnails, caches) don't affect it;
 * - rereadFolder() (the window regaining focus) re-reads only records whose last-modified time changed.
 * Reading every record is the slowest thing the app does, so this keeps it to once per connected folder.
 */

/** A record kept in memory, frozen so no caller can change the shared copy. */
export interface StoredRecord {
	path: string;
	record: OutputSidecar;
}

interface Entry extends StoredRecord {
	/** Its last-modified time when read, or null after the app wrote it (checked again on the next re-read). */
	modified: number | null;
}

/** A record's path: directly in a month folder under outputs/. */
const RECORD = /^outputs\/[^/]+\/[^/]+\.json$/;

/** How many records are read at once. Side by side is several times faster than one by one; this caps the open files. */
const READ_AT_ONCE = 32;

let cache: Promise<Map<string, Entry>> | null = null;
/** Grows with every change to the cache, so callers can tell when what they derived from it is out of date. */
let version = 0;
let listed: { version: number; records: StoredRecord[] } | null = null;

function deepFreeze<T>(value: T): T {
	if (value && typeof value === 'object' && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const v of Object.values(value)) deepFreeze(v);
	}
	return value;
}

/**
 * A record parsed and checked from its file, with its id set to its path; null when it is damaged or made by
 * another version of the app. Such a record is left out rather than breaking the gallery.
 */
function parse(path: string, text: string, modified: number | null): Entry | null {
	try {
		return { path, record: deepFreeze(checkRecord(JSON.parse(text), path)), modified };
	} catch {
		return null;
	}
}

async function readEntry(path: string, modified: number | null): Promise<Entry | null> {
	const bytes = await folder().read(path);
	return bytes === null ? null : parse(path, new TextDecoder().decode(bytes), modified);
}

/** Runs `fn` over items, at most `limit` at a time. */
async function inBatches<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
	let next = 0;
	const worker = async () => {
		while (next < items.length) await fn(items[next++]);
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** Every record path with its last-modified time. */
async function listRecords(): Promise<{ path: string; modified: number | undefined }[]> {
	const f = folder();
	const months = (await f.list('outputs')).filter((e) => e.kind === 'directory');
	const lists = await Promise.all(months.map(async (m) => ({ month: m.name, entries: await f.list(`outputs/${m.name}`, { modified: true }) })));
	return lists.flatMap(({ month, entries }) => entries.filter((e) => e.kind === 'file' && e.name.endsWith('.json')).map((e) => ({ path: `outputs/${month}/${e.name}`, modified: e.modified })));
}

/** Reads the records that are new or whose time differs from what `old` holds; keeps the rest as they are. */
async function read(old: Map<string, Entry>): Promise<Map<string, Entry>> {
	const next = new Map<string, Entry>();
	const toRead: { path: string; modified: number | null }[] = [];
	for (const { path, modified } of await listRecords()) {
		const kept = old.get(path);
		if (kept && modified !== undefined && kept.modified === modified) next.set(path, kept);
		else toRead.push({ path, modified: modified ?? null });
	}
	await inBatches(toRead, READ_AT_ONCE, async ({ path, modified }) => {
		const entry = await readEntry(path, modified);
		if (entry) next.set(path, entry);
	});
	return next;
}

/** Replaces the cache with `fn` applied to it, in order after any change already waiting. A failure isn't kept. */
function then(fn: (entries: Map<string, Entry>) => Map<string, Entry> | Promise<Map<string, Entry>>): void {
	if (!cache) return;
	const next = cache.then(fn);
	cache = next;
	version++;
	next.then(
		() => version++,
		() => {
			if (cache === next) cache = null;
		}
	);
}

function textOf(data: Uint8Array | string): string {
	return typeof data === 'string' ? data : new TextDecoder().decode(data);
}

/** Keeps the cache in step with one change to the folder. */
function follow(change: FolderChange): void {
	switch (change.kind) {
		case 'reset':
			cache = null;
			version++;
			return;
		case 'reread':
			return then(read);
		case 'write':
			if (!RECORD.test(change.path)) return;
			return then((entries) => {
				const entry = parse(change.path, textOf(change.data), null);
				if (entry) entries.set(change.path, entry);
				else entries.delete(change.path);
				return entries;
			});
		case 'remove':
			if (change.path !== 'outputs' && !change.path.startsWith('outputs/')) return;
			return then((entries) => {
				for (const path of [...entries.keys()]) if (path === change.path || path.startsWith(`${change.path}/`)) entries.delete(path);
				return entries;
			});
		case 'stale':
			if (!RECORD.test(change.path)) return;
			return then(async (entries) => {
				const entry = await readEntry(change.path, null);
				if (entry) entries.set(change.path, entry);
				else entries.delete(change.path);
				return entries;
			});
		case 'append':
		case 'makeDir':
			return;
	}
}

onFolderChange(follow);

/** Every readable record directly under outputs/<month>/, checked and frozen, with its path (also its id). */
export async function storedRecords(): Promise<StoredRecord[]> {
	if (!cache) {
		const scan = read(new Map());
		cache = scan;
		version++;
		scan.catch(() => {
			if (cache === scan) cache = null;
		});
	}
	const entries = await cache;
	// The same array until the cache changes, so repeated calls cost nothing.
	if (listed?.version !== version) listed = { version, records: [...entries.values()].map(({ path, record }) => ({ path, record })) };
	return listed.records;
}

let byRecipe: { records: StoredRecord[]; map: Map<string, OutputSidecar[]> } | null = null;

/** Every record (trashed or not) made while a recipe was on, newest first; worked out once per change to the records. */
export async function recordsWithRecipe(id: string): Promise<readonly OutputSidecar[]> {
	const records = await storedRecords();
	if (byRecipe?.records !== records) {
		const map = new Map<string, OutputSidecar[]>();
		for (const { record } of records) {
			for (const recipe of new Set(record.recipes.map((r) => r.id))) {
				const list = map.get(recipe) ?? [];
				list.push(record);
				map.set(recipe, list);
			}
		}
		for (const list of map.values()) list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
		byRecipe = { records, map };
	}
	return byRecipe.map.get(id) ?? [];
}

/** A number that changes whenever the records do, for callers that keep something worked out from them. */
export function recordsVersion(): number {
	return version;
}

/**
 * Checks a record and writes it to its file, at its id; returns it as checked. The id isn't stored: it is set
 * from where the file is when read. Not queued: callers already run inside the folder queue.
 */
export async function writeRecord(record: OutputSidecar): Promise<OutputSidecar> {
	const checked = checkRecord(record, record.id);
	const { id, ...stored } = checked;
	await writeJson(folder(), id, stored);
	return checked;
}
