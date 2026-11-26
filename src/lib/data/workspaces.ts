import { FORMATS } from '#lib/types.ts';
import type { SkippedFile, Workspace, WorkspaceDetails, WorkspaceEdit } from '#lib/types.ts';
import { folder, queued } from '#lib/data/context.ts';
import { readText, writeJson } from '#lib/data/folder.ts';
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

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** A workspace name made safe as a Windows folder name. */
export function folderName(name: string): string {
	let s = name
		.trim()
		.replace(/[<>:"/\|?*\u0000-\u001f]/g, '-')
		.replace(/[. ]+$/, '')
		.replace(/^\.+/, '');
	if (!s) s = 'workspace';
	if (RESERVED.test(s)) s = `${s}-`;
	return s;
}

/** A workspace file's contents, checked; throws for one that is damaged, made by another version, or filed under the wrong id. */
function parse(id: string, text: string): Workspace {
	const w = checkWorkspace(JSON.parse(text));
	if (w.id !== id) throw new Error('its id does not match its folder');
	if (id === DEFAULT_WORKSPACE && w.trashedAt !== null) throw new Error("Default can't be in the trash");
	return w;
}

/**
 * Every workspace, Default first, then by name. A workspace file other than Default's that is damaged or
 * unreadable is left out and named in `skipped`; its results aren't listed until it is fixed. Default's file
 * must be readable: without it the library can't be used, so this throws. Nothing is written.
 */
export async function listWorkspaces(): Promise<{ workspaces: Workspace[]; skipped: SkippedFile[] }> {
	const f = folder();
	const skipped: SkippedFile[] = [];
	let def: Workspace | null = null;
	const others: Workspace[] = [];
	for (const entry of await f.list('workspaces')) {
		if (entry.kind !== 'directory' || (entry.name !== DEFAULT_WORKSPACE && !ID.test(entry.name))) continue;
		let w: Workspace;
		try {
			const text = await readText(f, fileOf(entry.name));
			if (text === null) continue;
			w = parse(entry.name, text);
		} catch (e) {
			if (entry.name === DEFAULT_WORKSPACE) throw new Error(`The Default workspace's file ${fileOf(entry.name)} could not be read: ${(e as Error).message}.`);
			console.warn(`Skipped the damaged workspace file ${fileOf(entry.name)}: ${(e as Error).message}`);
			skipped.push({ path: fileOf(entry.name), reason: (e as Error).message });
			continue;
		}
		if (w.id === DEFAULT_WORKSPACE) def = w;
		else others.push(w);
	}
	if (!def) throw new Error(`The Default workspace's file ${fileOf(DEFAULT_WORKSPACE)} is missing.`);
	others.sort((a, b) => a.name.localeCompare(b.name));
	return { workspaces: [def, ...others], skipped };
}

/** Gives a library its Default workspace file when it has none yet, as when an empty folder is first opened. */
export function ensureDefaultWorkspace(): Promise<void> {
	return queued(async () => {
		if ((await readText(folder(), fileOf(DEFAULT_WORKSPACE))) !== null) return;
		await writeWorkspaceFile({
			format: FORMATS.workspace,
			id: DEFAULT_WORKSPACE,
			name: 'Default',
			createdAt: new Date().toISOString(),
			trashedAt: null,
			sourceDir: 'source',
			cleanupModel: null,
			description: '',
			rules: []
		});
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

/** Removes a workspace's own folder under workspaces/ (its file). Its source artwork folder is left alone. */
export async function removeWorkspaceFile(id: string): Promise<void> {
	await folder().remove(`workspaces/${id}`, { recursive: true });
}

/** Creates a workspace and its source folder, source/<name>, made unique if that's taken. */
export function createWorkspace(name: string): Promise<Workspace> {
	return queued(async () => {
		const f = folder();
		const all = (await listWorkspaces()).workspaces;
		const problem = nameProblem(name, all.map((w) => w.name));
		if (problem) throw new Error(problem);
		const ids = new Set((await f.list('workspaces')).map((e) => e.name));
		let id = newId();
		while (ids.has(id)) id = newId();

		const used = new Set([...(await f.list('source')).map((e) => e.name.toLowerCase()), ...all.map((w) => w.sourceDir.split('/')[1]?.toLowerCase())]);
		const base = folderName(name);
		let dir = base;
		for (let n = 2; used.has(dir.toLowerCase()); n++) dir = `${base} ${n}`;

		const w: Workspace = { format: FORMATS.workspace, id, name: name.trim(), createdAt: new Date().toISOString(), trashedAt: null, sourceDir: `source/${dir}`, cleanupModel: null, description: '', rules: [] };
		await f.makeDir(w.sourceDir);
		// The file is written last, so a workspace only appears once its source folder exists.
		await writeWorkspaceFile(w);
		return w;
	});
}

/**
 * Saves a workspace's name, description and rules in one write, the name trimmed and the details tidied (see
 * tidyDetails); throws with the reason when one can't be used, writing nothing. Only its file changes: no results
 * move, and its source folder keeps its name.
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
