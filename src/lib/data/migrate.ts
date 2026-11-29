import type { FileKind } from '#lib/types.ts';
import { folder, queued } from '#lib/data/context.ts';
import { readText, timeStamp, walk, type Folder } from '#lib/data/folder.ts';
import { convertible, upgrade, type FileData, type StepContext } from '#lib/data/migrate-steps.ts';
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
	for (const p of await walk(f, FILES.record.dir)) {
		if (!FILES.record.path.test(p)) continue;
		try {
			const r = JSON.parse((await readText(f, p)) ?? '') as { uid?: unknown; session?: unknown };
			if (typeof r.uid === 'string' && typeof r.session === 'string') sessionOfResult.set(r.uid, r.session);
		} catch {
			// A damaged record has no session to give.
		}
	}
	return { sessionOfResult };
}

/** Copies the original into the backup folder, then writes the converted contents in its place. */
async function replace(f: Folder, path: string, original: string, backup: string, contents: string): Promise<void> {
	await f.write(`${backup}/${path}`, original);
	await f.write(path, contents);
}

/**
 * Converts every library file in an older format that can be converted. Only kinds with conversion steps are
 * looked at, so a library whose files are all current costs a folder listing or two. Returns how many files were
 * converted and the folder their originals were copied into (null when none were).
 */
export function migrateLibrary(): Promise<{ files: number; backup: string | null }> {
	return queued(async () => {
		const f = folder();
		const backup = `${BACKUP_DIR}/${timeStamp()}`;
		let files = 0;
		const kinds = convertible();
		const context = kinds.includes('usage') ? await stepContext(f) : { sessionOfResult: new Map<string, string>() };
		for (const kind of kinds) {
			if (kind === 'usage') {
				const text = await readText(f, USAGE_FILE);
				if (text === null) continue;
				let changed = false;
				const lines = text.split('\n').map((line) => {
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
			const { dir, path } = FILES[kind];
			for (const p of await walk(f, dir)) {
				if (!path.test(p)) continue;
				const text = await readText(f, p);
				if (text === null) continue;
				const next = converted(kind, p, text, context);
				if (!next) continue;
				await replace(f, p, text, backup, JSON.stringify(next, null, 2));
				files++;
			}
		}
		return { files, backup: files ? backup : null };
	});
}
