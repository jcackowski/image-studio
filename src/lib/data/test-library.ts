import { FORMAT } from '#lib/types.ts';
import type { Recipe, UsageEntry, Workspace } from '#lib/types.ts';
import { useFolder } from '#lib/data/context.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';
import type { ResultMeta } from '#lib/data/library.ts';

/** For tests: stored files in their current shape, and an in-memory library to keep them in. */

export const DEFAULT_WORKSPACE_FILE: Workspace = {
	format: FORMAT,
	id: 'default',
	name: 'Default',
	createdAt: '2026-11-01T00:00:00.000Z',
	trashedAt: null,
	sourceDir: 'source',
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

/** A session id for results whose session the test doesn't look at. */
export const ANY_SESSION = 's_000000000000';

/** A result's metadata as saveOutputs takes it, in Default and a session of its own unless `changes` say otherwise. */
export function resultMeta(title: string, changes: Partial<ResultMeta> = {}): ResultMeta {
	return {
		format: FORMAT,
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
		format: FORMAT,
		at: '2026-11-23T10:00:00.000Z',
		kind: 'cleanup',
		model: 'free/model',
		costUsd: 0,
		tokens: 10,
		workspace: null,
		resultId: null,
		parentId: null,
		title: null,
		...changes
	};
}

/** A valid recipe file's contents, named `name`, unless `changes` say otherwise. */
export function recipeFile(name: string, changes: Partial<Recipe> = {}): Recipe {
	return {
		format: FORMAT,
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
		defaults: { target: '', aspect: '', resolution: '', keepFromImage: [] },
		history: [],
		from: null,
		...changes
	};
}
