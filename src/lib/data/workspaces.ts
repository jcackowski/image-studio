import type { Workspace } from '../types';
import { folder, queued } from './context';
import { readText, segments } from './folder';

export const DEFAULT_WORKSPACE = 'default';
export const MAX_NAME_LENGTH = 60;

const DEFAULT: Workspace = { id: DEFAULT_WORKSPACE, name: 'Default', sourceDir: 'source' };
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

function parse(id: string, text: string | null): Workspace | null {
	if (text === null) return null;
	const w = JSON.parse(text) as Partial<Workspace>;
	if (w.id !== id || typeof w.name !== 'string' || !w.name.trim() || typeof w.sourceDir !== 'string') throw new Error('missing fields');
	const parts = segments(w.sourceDir);
	if (parts[0] !== 'source' || parts.length > 2) throw new Error('source folder outside source/');
	return {
		id,
		name: w.name,
		sourceDir: w.sourceDir,
		...(typeof w.createdAt === 'string' ? { createdAt: w.createdAt } : {}),
		...(typeof w.trashedAt === 'string' ? { trashedAt: w.trashedAt } : {}),
		...(typeof w.cleanupModel === 'string' && w.cleanupModel.trim() ? { cleanupModel: w.cleanupModel } : {})
	};
}

/**
 * Every workspace, Default first, then by name. A workspace file that is damaged or unreadable is
 * left out and named in `skipped`; its results then show in Default. Nothing is written.
 */
export async function listWorkspaces(): Promise<{ workspaces: Workspace[]; skipped: string[] }> {
	const f = folder();
	const skipped: string[] = [];
	let def = DEFAULT;
	const others: Workspace[] = [];
	for (const entry of await f.list('workspaces')) {
		if (entry.kind !== 'directory' || (entry.name !== DEFAULT_WORKSPACE && !ID.test(entry.name))) continue;
		let w: Workspace | null = null;
		try {
			w = parse(entry.name, await readText(f, fileOf(entry.name)));
		} catch (e) {
			console.warn(`Skipped the damaged workspace file ${fileOf(entry.name)}: ${(e as Error).message}`);
			skipped.push(fileOf(entry.name));
			continue;
		}
		if (!w) continue;
		if (w.id === DEFAULT_WORKSPACE) def = { ...w, trashedAt: undefined };
		else others.push(w);
	}
	others.sort((a, b) => a.name.localeCompare(b.name));
	return { workspaces: [def, ...others], skipped };
}

/** The workspace with this id, or an error naming it when there is none. */
export async function requireWorkspace(id: string): Promise<Workspace> {
	const w = (await listWorkspaces()).workspaces.find((x) => x.id === id);
	if (!w) throw new Error(`There is no workspace with the id "${id}".`);
	return w;
}

/** The ids of workspaces whose files can be read; a result naming any other id belongs to Default. */
export async function knownWorkspaceIds(): Promise<Set<string>> {
	return new Set((await listWorkspaces()).workspaces.map((w) => w.id));
}

function newId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(3));
	return `ws_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Writes a workspace's file. Not queued: callers already run inside the folder queue.
 * `trashedAt` is left out when undefined, so a restored workspace's file has no trace of it.
 */
export async function writeWorkspaceFile(w: Workspace): Promise<void> {
	const { trashedAt, ...rest } = w;
	await folder().write(fileOf(w.id), JSON.stringify(trashedAt ? { ...rest, trashedAt } : rest, null, 2));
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

		const w: Workspace = { id, name: name.trim(), createdAt: new Date().toISOString(), sourceDir: `source/${dir}` };
		await f.makeDir(w.sourceDir);
		// The file is written last, so a workspace only appears once its source folder exists.
		await f.write(fileOf(id), JSON.stringify(w, null, 2));
		return w;
	});
}

/** Sets the model tried first for prompt cleanup in a workspace; empty goes back to the free chain. */
export function setWorkspaceCleanupModel(id: string, model: string): Promise<Workspace> {
	return queued(async () => {
		const w = (await listWorkspaces()).workspaces.find((x) => x.id === id);
		if (!w) throw new Error(`There is no workspace with the id "${id}".`);
		const { cleanupModel: _old, ...rest } = w;
		const next: Workspace = model.trim() ? { ...rest, cleanupModel: model.trim() } : rest;
		await folder().write(fileOf(id), JSON.stringify(next, null, 2));
		return next;
	});
}

/** Renames a workspace. Only its file changes: no results move, and its source folder keeps its name. */
export function renameWorkspace(id: string, name: string): Promise<Workspace> {
	return queued(async () => {
		const all = (await listWorkspaces()).workspaces;
		const w = all.find((x) => x.id === id);
		if (!w) throw new Error(`There is no workspace with the id "${id}".`);
		const problem = nameProblem(
			name,
			all.filter((x) => x.id !== id).map((x) => x.name)
		);
		if (problem) throw new Error(problem);
		const next: Workspace = { ...w, name: name.trim() };
		await folder().write(fileOf(id), JSON.stringify(next, null, 2));
		return next;
	});
}
