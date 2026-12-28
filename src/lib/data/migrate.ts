import type { FileKind } from '#lib/types.ts';
import { folder, queued } from '#lib/data/context.ts';
import { readEach, readText, timeStamp, walk, type Folder } from '#lib/data/folder.ts';
import { storedRecords } from '#lib/data/records.ts';
import { convertible, NO_CONTEXT, upgrade, type FileData, type StepContext } from '#lib/data/migrate-steps.ts';
import { checkRecipe, checkRecord, checkSession, checkUsageLine, checkWorkspace } from '#lib/data/validate.ts';

/*
 * Brings a library's files up to the current format when it opens (see migrate-steps.ts), so the rest of the app
 * only ever reads current files. Each original is copied into backup/<time>/ first, keeping its path there.
 */

/** Where the originals of converted files go: backup/<time>/, each keeping its path inside the library folder. */
export const BACKUP_DIR = 'backup';

const USAGE_FILE = 'usage/usage.jsonl';

/** Where each kind's files are (usage is one file of lines), and the check a file at that path must pass. */
const FILES: { [K in FileKind]: { dir: string; path: RegExp; check: (value: unknown, m: RegExpMatchArray) => unknown } } = {
	workspace: { dir: 'workspaces', path: /^workspaces\/([^/]+)\/workspace\.json$/, check: (v) => checkWorkspace(v) },
	session: { dir: 'workspaces', path: /^workspaces\/([^/]+)\/sessions\/([^/]+)\.json$/, check: (v, m) => checkSession(v, m[1], m[2]) },
	recipe: { dir: 'recipes', path: /^recipes\/([^/]+)\.json$/, check: (v, m) => checkRecipe(v, m[1]) },
	record: { dir: 'outputs', path: /^outputs\/[^/]+\/[^/]+\.json$/, check: (v, m) => checkRecord(v, m[0]) },
	usage: { dir: 'usage', path: /^usage\/usage\.jsonl$/, check: (v) => checkUsageLine(v) }
};

/**
 * Runs the current check for a file of this kind at this path (for usage, on one line), throwing when it fails.
 * Converted files must pass it before they replace the originals; the tests run every step's output through it.
 */
export function checkFile(kind: FileKind, path: string, value: unknown): void {
	const m = path.match(FILES[kind].path);
	if (!m) throw new Error(`${path} is not where ${kind} files go.`);
	FILES[kind].check(value, m);
}

/** The file converted, when it can be and the result passes its check; null leaves the original as it is. */
function converted(kind: FileKind, path: string, text: string, context: StepContext): FileData | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	const next = upgrade(kind, value, context);
	if (!next) return null;
	try {
		checkFile(kind, path, next);
	} catch (e) {
		console.warn(`A ${kind} file could not be converted: ${(e as Error).message}`);
		return null;
	}
	return next;
}

/** What the steps may look up: each result record's session by its uid, read from the records as they are on disk. */
async function stepContext(f: Folder): Promise<StepContext> {
	const sessionOfResult = new Map<string, string>();
	const records = (await walk(f, FILES.record.dir)).filter((p) => FILES.record.path.test(p));
	await readEach(records, async (p) => {
		try {
			const r = JSON.parse((await readText(f, p)) ?? '') as { uid?: unknown; session?: unknown };
			if (typeof r.uid === 'string' && typeof r.session === 'string') sessionOfResult.set(r.uid, r.session);
		} catch {
			// A damaged record has no session to give.
		}
	});
	return { sessionOfResult };
}

/** Copies the original into the backup folder, then writes the converted contents in its place. */
async function replace(f: Folder, path: string, original: string, backup: string, contents: string): Promise<void> {
	await f.write(`${backup}/${path}`, original);
	await f.write(path, contents);
}

/**
 * The files of a kind that may need converting. A record the app can read is current, and the app reads and keeps
 * every record anyway (records.ts), so only those it left out are read again here.
 */
async function candidates(f: Folder, kind: Exclude<FileKind, 'usage'>): Promise<string[]> {
	const { dir, path } = FILES[kind];
	const paths = (await walk(f, dir)).filter((p) => path.test(p));
	if (kind !== 'record') return paths;
	const current = new Set((await storedRecords()).map((r) => r.path));
	return paths.filter((p) => !current.has(p));
}

/**
 * Converts every library file in an older format that can be converted. This runs each time a library opens, before
 * anything shows, so files are read side by side and a library whose files are all current costs little more than
 * the reading the app does next. Returns how many files were converted and the folder their originals were copied
 * into (null when none were).
 */
export function migrateLibrary(): Promise<{ files: number; backup: string | null }> {
	return queued(async () => {
		const f = folder();
		const backup = `${BACKUP_DIR}/${timeStamp()}`;
		let files = 0;
		for (const kind of convertible()) {
			if (kind === 'usage') {
				const text = await readText(f, USAGE_FILE);
				if (text === null) continue;
				const all = text.split('\n');
				// The records are read for the context only when there is a line to convert.
				if (!all.some((line) => line.trim() && converted('usage', USAGE_FILE, line, NO_CONTEXT))) continue;
				const context = await stepContext(f);
				let changed = false;
				const lines = all.map((line) => {
					const next = line.trim() ? converted('usage', USAGE_FILE, line, context) : null;
					if (!next) return line;
					changed = true;
					return JSON.stringify(next);
				});
				if (changed) {
					await replace(f, USAGE_FILE, text, backup, lines.join('\n'));
					files++;
				}
				continue;
			}
			const found = await readEach(await candidates(f, kind), async (p) => {
				const text = await readText(f, p);
				const next = text === null ? null : converted(kind, p, text, NO_CONTEXT);
				return text !== null && next ? { p, text, next } : null;
			});
			for (const old of found) {
				if (!old) continue;
				const { p, text, next } = old;
				await replace(f, p, text, backup, JSON.stringify(next, null, 2));
				files++;
			}
		}
		return { files, backup: files ? backup : null };
	});
}
