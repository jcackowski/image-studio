import { FORMATS } from '#lib/types.ts';
import type { Recipe, UsageEntry, Workspace } from '#lib/types.ts';
import { useFolder } from '#lib/data/context.ts';
import type { Folder } from '#lib/data/folder.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';
import type { ResultMeta } from '#lib/data/library.ts';

/** For tests: stored files in their current shape, and an in-memory library to keep them in. */

export const DEFAULT_WORKSPACE_FILE: Workspace = {
	format: FORMATS.workspace,
	id: 'default',
	name: 'Default',
	createdAt: '2026-11-01T00:00:00.000Z',
	trashedAt: null,
	cleanupModel: null,
	description: '',
	rules: []
};

/** An in-memory folder set up as a library (Default's file plus `files`), connected as the current folder. */
export function memoryLibrary(files: Record<string, Uint8Array | string> = {}) {
	const folder = memoryFolder({ 'workspaces/default/workspace.json': JSON.stringify(DEFAULT_WORKSPACE_FILE, null, 2), ...files });
	useFolder(folder);
	return folder;
}

/** Records the path of every file read from `folder` from now on, by its path or from a listing, until `stop`. */
export function watchReads(folder: Folder): { reads: string[]; stop: () => void } {
	const reads: string[] = [];
	const { read, list } = folder;
	folder.read = async (path) => {
		reads.push(path);
		return read(path);
	};
	folder.list = async (dir, opts) =>
		(await list(dir, opts)).map((e) => {
			if (!e.read) return e;
			const listed = e.read;
			return {
				...e,
				read: async () => {
					reads.push(`${dir}/${e.name}`);
					return listed();
				}
			};
		});
	return { reads, stop: () => Object.assign(folder, { read, list }) };
}

/** A session id for results whose session the test doesn't look at. */
export const ANY_SESSION = 's_000000000000';

/** A result's metadata as saveOutputs takes it, in Default and a session of its own unless `changes` say otherwise. */
export function resultMeta(title: string, changes: Partial<ResultMeta> = {}): ResultMeta {
	return {
		format: FORMATS.record,
		parentId: null,
		shot: 'sh_000000000001',
		title,
		idea: 'idea',
		prompt: 'prompt',
		model: 'google/gemini-nano-banana-2.1',
		settings: {},
		refIds: [],
		keep: [],
		recipes: [],
		marked: null,
		imported: null,
		cleanupModel: null,
		costUsd: 0.04,
		tokens: 1290,
		workspace: 'default',
		session: ANY_SESSION,
		trashedAt: null,
		trashedWithWorkspace: false,
		trashedWithSession: false,
		...changes
	};
}

/** A usage line for a cleanup call unless `changes` say otherwise. */
export function usageLine(changes: Partial<UsageEntry> = {}): UsageEntry {
	return {
		format: FORMATS.usage,
		at: '2026-11-23T10:00:00.000Z',
		kind: 'cleanup',
		model: 'free/model',
		costUsd: 0,
		tokens: 10,
		workspace: null,
		session: null,
		resultId: null,
		parentId: null,
		title: null,
		...changes
	};
}

/** A valid recipe file's contents, named `name`, unless `changes` say otherwise. */
export function recipeFile(name: string, changes: Partial<Recipe> = {}): Recipe {
	return {
		format: FORMATS.recipe,
		id: 'rc_0123456789ab',
		name,
		summary: '',
		createdAt: '2026-11-25T10:00:00.000Z',
		updatedAt: '2026-11-25T10:00:00.000Z',
		trashedAt: null,
		version: 1,
		always: [],
		notes: '',
		references: [],
		starter: '',
		defaults: { target: '', aspect: '', resolution: '' },
		history: [],
		from: null,
		...changes
	};
}
