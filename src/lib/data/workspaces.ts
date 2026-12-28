import { FORMATS } from '#lib/types.ts';
import type { SkippedFile, Workspace, WorkspaceDetails, WorkspaceEdit } from '#lib/types.ts';
import { folder, onFolderChange, queued } from '#lib/data/context.ts';
import { readEach, readText, writeJson } from '#lib/data/folder.ts';
import { randomHex } from '#lib/data/hash.ts';
import { checkWorkspace } from '#lib/data/validate.ts';

export const DEFAULT_WORKSPACE = 'default';
export const MAX_NAME_LENGTH = 60;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_RULE_LENGTH = 300;
export const MAX_RULES = 20;

const ID = /^ws_[a-f0-9]{6}$/;

const fileOf = (id: string) => `workspaces/${id}/workspace.json`;

/** Names are compared ignoring case and spaces, so "My Logo" and "mylogo" count as the same. */
export function nameKey(name: string): string {
	return name.toLowerCase().replace(/\s+/g, '');
}

/** The reason a workspace name can't be used, or null when it can. `taken` holds every existing name, trashed included. */
export function nameProblem(name: string, taken: string[]): string | null {
	const n = name.trim();
	if (!n) return 'Enter a name for the workspace.';
	if (n.length > MAX_NAME_LENGTH) return `Use at most ${MAX_NAME_LENGTH} characters.`;
	if (taken.some((t) => nameKey(t) === nameKey(n))) return `A workspace called "${n}" already exists.`;
	return null;
}

/** A rule as saved: trimmed, on one line. */
export function tidyRule(rule: string): string {
	return rule.trim().replace(/\s+/g, ' ');
}

/** A workspace's details as saved: the description trimmed, each rule tidied, empty rules dropped. */
export function tidyDetails(d: WorkspaceDetails): WorkspaceDetails {
	return { description: d.description.trim(), rules: d.rules.map(tidyRule).filter((r) => r !== '') };
}

/** The reason a workspace's details can't be saved (checked as tidyDetails leaves them), or null when they can. */
export function detailsProblem(d: WorkspaceDetails): string | null {
	const { description, rules } = tidyDetails(d);
	if (description.length > MAX_DESCRIPTION_LENGTH) return `Shorten the description to at most ${MAX_DESCRIPTION_LENGTH.toLocaleString('en')} characters.`;
	if (rules.length > MAX_RULES) return `Use at most ${MAX_RULES} rules.`;
	const long = rules.findIndex((r) => r.length > MAX_RULE_LENGTH);
	if (long >= 0) return `Shorten rule ${long + 1} to at most ${MAX_RULE_LENGTH} characters.`;
	return null;
}

/** A workspace file's contents, checked; throws for one that is damaged, made by another version, or filed under the wrong id. */
function parse(id: string, text: string): Workspace {
	const w = checkWorkspace(JSON.parse(text));
	if (w.id !== id) throw new Error('its id does not match its folder');
	if (id === DEFAULT_WORKSPACE && w.trashedAt !== null) throw new Error("Default can't be in the trash");
	return w;
}

interface Listing {
	workspaces: Workspace[];
	skipped: SkippedFile[];
}

/** The last listing, kept until a workspace's file may have changed: nearly every operation looks its workspace up. */
let listing: Promise<Listing> | null = null;

/** Whether a changed path can alter the listing: anything under workspaces/ except the sessions kept there. */
const alters = (path: string) => (path === 'workspaces' || path.startsWith('workspaces/')) && !/^workspaces\/[^/]+\/sessions(\/|$)/.test(path);

onFolderChange((change) => {
	if (change.kind === 'reset' || change.kind === 'reread' || alters(change.path)) listing = null;
});

/**
 * Every workspace, Default first, then by name. A workspace file other than Default's that is damaged or
 * unreadable is left out and named in `skipped`; its results aren't listed until it is fixed. Default's file
 * must be readable: without it the library can't be used, so this throws. Nothing is written.
 */
export async function listWorkspaces(): Promise<Listing> {
	if (!listing) {
		const reading = readWorkspaces();
		listing = reading;
		// A failure isn't kept.
		reading.catch(() => {
			if (listing === reading) listing = null;
		});
	}
	// A copy, so a caller can't change what is kept.
	return structuredClone(await listing);
}

async function readWorkspaces(): Promise<Listing> {
	const f = folder();
	const skipped: SkippedFile[] = [];
	let def: Workspace | null = null;
	const others: Workspace[] = [];
	const ids = (await f.list('workspaces')).filter((e) => e.kind === 'directory' && (e.name === DEFAULT_WORKSPACE || ID.test(e.name))).map((e) => e.name);
	const read = await readEach(ids, async (id): Promise<Workspace | SkippedFile | null> => {
		try {
			const text = await readText(f, fileOf(id));
			return text === null ? null : parse(id, text);
		} catch (e) {
			if (id === DEFAULT_WORKSPACE) throw new Error(`The Default workspace's file ${fileOf(id)} could not be read: ${(e as Error).message}.`);
			console.warn(`Skipped the damaged workspace file ${fileOf(id)}: ${(e as Error).message}`);
			return { path: fileOf(id), reason: (e as Error).message };
		}
	});
	for (const w of read) {
		if (!w) continue;
		if ('reason' in w) skipped.push(w);
		else if (w.id === DEFAULT_WORKSPACE) def = w;
		else others.push(w);
	}
	if (!def) throw new Error(`The Default workspace's file ${fileOf(DEFAULT_WORKSPACE)} is missing.`);
	others.sort((a, b) => a.name.localeCompare(b.name));
	return { workspaces: [def, ...others], skipped };
}

/**
 * Gives a library its Default workspace file when it has none yet, as when an empty folder is first opened, or when
 * the file is empty. An empty file is what a first write cut short leaves (the file is created before it is filled),
 * and without Default's file the library can't be used. Says which it did, or null when the file was already there.
 */
export function ensureDefaultWorkspace(): Promise<'created' | 'recreated' | null> {
	return queued(async () => {
		const text = await readText(folder(), fileOf(DEFAULT_WORKSPACE));
		if (text !== null && text.trim() !== '') return null;
		await writeWorkspaceFile({
			format: FORMATS.workspace,
			id: DEFAULT_WORKSPACE,
			name: 'Default',
			createdAt: new Date().toISOString(),
			trashedAt: null,
			cleanupModel: null,
			description: '',
			rules: []
		});
		return text === null ? 'created' : 'recreated';
	});
}

/** The workspace with this id, or an error naming it when there is none. */
export async function requireWorkspace(id: string): Promise<Workspace> {
	const w = (await listWorkspaces()).workspaces.find((x) => x.id === id);
	if (!w) throw new Error(`There is no workspace with the id "${id}".`);
	return w;
}

/** The ids of workspaces whose files can be read; results naming any other id aren't listed. */
export async function knownWorkspaceIds(): Promise<Set<string>> {
	return new Set((await listWorkspaces()).workspaces.map((w) => w.id));
}

const newId = () => `ws_${randomHex(3)}`;

/** Checks a workspace and writes its file. Not queued: callers already run inside the folder queue. */
export async function writeWorkspaceFile(w: Workspace): Promise<void> {
	await writeJson(folder(), fileOf(w.id), checkWorkspace(w));
}

/** Removes a workspace's own folder under workspaces/ (its file). */
export async function removeWorkspaceFile(id: string): Promise<void> {
	await folder().remove(`workspaces/${id}`, { recursive: true });
}

/** Creates a workspace. */
export function createWorkspace(name: string): Promise<Workspace> {
	return queued(async () => {
		const f = folder();
		const all = (await listWorkspaces()).workspaces;
		const problem = nameProblem(name, all.map((w) => w.name));
		if (problem) throw new Error(problem);
		const ids = new Set((await f.list('workspaces')).map((e) => e.name));
		let id = newId();
		while (ids.has(id)) id = newId();

		const w: Workspace = { format: FORMATS.workspace, id, name: name.trim(), createdAt: new Date().toISOString(), trashedAt: null, cleanupModel: null, description: '', rules: [] };
		await writeWorkspaceFile(w);
		return w;
	});
}

/**
 * Saves a workspace's name, description and rules in one write, the name trimmed and the details tidied (see
 * tidyDetails); throws with the reason when one can't be used, writing nothing. Only its file changes: no results
 * move.
 */
export function updateWorkspace(id: string, edit: WorkspaceEdit): Promise<Workspace> {
	return queued(async () => {
		const all = (await listWorkspaces()).workspaces;
		const w = all.find((x) => x.id === id);
		if (!w) throw new Error(`There is no workspace with the id "${id}".`);
		const problem =
			nameProblem(
				edit.name,
				all.filter((x) => x.id !== id).map((x) => x.name)
			) ?? detailsProblem(edit);
		if (problem) throw new Error(problem);
		const next: Workspace = { ...w, name: edit.name.trim(), ...tidyDetails(edit) };
		await writeWorkspaceFile(next);
		return next;
	});
}
