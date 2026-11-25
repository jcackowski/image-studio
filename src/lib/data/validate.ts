import { ASPECTS, FORMAT } from '#lib/types.ts';
import type { KeepEntry, OutputSidecar, RecipeUse, UsageEntry, Workspace } from '#lib/types.ts';
import { segments } from '#lib/data/folder.ts';

/**
 * One check per stored file type, run on every read and before every write. Each returns the value with
 * exactly the fields of its type, or throws an Error saying what is wrong with it.
 */

type Fields = Record<string, unknown>;

const OTHER_VERSION = 'it was made by another version of the app';

function fields(value: unknown, what: string): Fields {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${what} is not an object`);
	return value as Fields;
}

/** Throws the distinct "another version" message when `format` isn't this app's. */
function checkFormat(o: Fields): typeof FORMAT {
	if (o.format !== FORMAT) throw new Error(OTHER_VERSION);
	return FORMAT;
}

function text(o: Fields, key: string): string {
	const v = o[key];
	if (typeof v !== 'string') throw new Error(`"${key}" is missing or not text`);
	return v;
}

function textOrNull(o: Fields, key: string): string | null {
	const v = o[key];
	if (v !== null && typeof v !== 'string') throw new Error(`"${key}" must be text or null`);
	return v;
}

function matching(o: Fields, key: string, pattern: RegExp): string {
	const v = text(o, key);
	if (!pattern.test(v)) throw new Error(`"${key}" is not a valid id`);
	return v;
}

function time(o: Fields, key: string): string {
	const v = text(o, key);
	if (Number.isNaN(Date.parse(v))) throw new Error(`"${key}" is not a date and time`);
	return v;
}

function timeOrNull(o: Fields, key: string): string | null {
	return o[key] === null ? null : time(o, key);
}

function numberOrNull(o: Fields, key: string): number | null {
	const v = o[key];
	if (v !== null && (typeof v !== 'number' || !Number.isFinite(v))) throw new Error(`"${key}" must be a number or null`);
	return v;
}

function flag(o: Fields, key: string): boolean {
	const v = o[key];
	if (typeof v !== 'boolean') throw new Error(`"${key}" must be true or false`);
	return v;
}

function list(o: Fields, key: string): unknown[] {
	const v = o[key];
	if (!Array.isArray(v)) throw new Error(`"${key}" is missing or not a list`);
	return v;
}

function texts(o: Fields, key: string): string[] {
	const v = list(o, key);
	if (v.some((x) => typeof x !== 'string')) throw new Error(`"${key}" must hold only text`);
	return [...(v as string[])];
}

function textMap(o: Fields, key: string): Record<string, string> {
	const v = fields(o[key], `"${key}"`);
	if (Object.values(v).some((x) => typeof x !== 'string')) throw new Error(`"${key}" must hold only text`);
	return { ...(v as Record<string, string>) };
}

const UID = /^r_[a-f0-9]{16}$/;
const SHOT = /^sh_[a-f0-9]{12}$/;
const SESSION = /^s_[a-f0-9]{12}$/;
const RECIPE = /^rc_[a-f0-9]{12}$/;
const WORKSPACE = /^(default|ws_[a-f0-9]{6})$/;
const SHA = /^[a-f0-9]{64}$/;

function keepEntry(value: unknown): KeepEntry {
	const o = fields(value, 'a "keep" entry');
	const aspect = o.aspect;
	if (!(ASPECTS as readonly unknown[]).includes(aspect)) throw new Error('a "keep" entry has an unknown aspect');
	const from = fields(o.from, 'a "keep" entry\'s source');
	if (from.kind === 'image') return { aspect: aspect as KeepEntry['aspect'], from: { kind: 'image' } };
	if (from.kind === 'recipe') return { aspect: aspect as KeepEntry['aspect'], from: { kind: 'recipe', id: matching(from, 'id', RECIPE) } };
	throw new Error('a "keep" entry has an unknown source');
}

function recipeUse(value: unknown): RecipeUse {
	const o = fields(value, 'a "recipes" entry');
	const version = o.version;
	if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new Error('a "recipes" entry has no valid version');
	return { id: matching(o, 'id', RECIPE), version };
}

/** An image record from outputs/<month>/; `path` is where its file is, which becomes its `id`. */
export function checkRecord(value: unknown, path: string): OutputSidecar {
	const o = fields(value, 'the record');
	const format = checkFormat(o);
	const files = texts(o, 'files');
	const sha256 = texts(o, 'sha256');
	if (files.length === 0) throw new Error('"files" is empty');
	if (sha256.length !== files.length || sha256.some((s) => !SHA.test(s))) throw new Error('"sha256" must hold one checksum per file');
	return {
		format,
		id: path,
		uid: matching(o, 'uid', UID),
		parentId: o.parentId === null ? null : matching(o, 'parentId', UID),
		shot: matching(o, 'shot', SHOT),
		title: text(o, 'title'),
		idea: text(o, 'idea'),
		prompt: text(o, 'prompt'),
		model: text(o, 'model'),
		settings: textMap(o, 'settings'),
		refIds: texts(o, 'refIds'),
		keep: list(o, 'keep').map(keepEntry),
		recipes: list(o, 'recipes').map(recipeUse),
		cleanupModel: textOrNull(o, 'cleanupModel'),
		costUsd: numberOrNull(o, 'costUsd'),
		tokens: numberOrNull(o, 'tokens'),
		createdAt: time(o, 'createdAt'),
		files,
		sha256,
		workspace: matching(o, 'workspace', WORKSPACE),
		session: matching(o, 'session', SESSION),
		trashedAt: timeOrNull(o, 'trashedAt'),
		trashedWithWorkspace: flag(o, 'trashedWithWorkspace'),
		trashedWithSession: flag(o, 'trashedWithSession')
	};
}

/** Every kind of usage line; a Record so a kind added to the type must be added here too. */
const USAGE_KINDS: Record<UsageEntry['kind'], true> = { image: true, cleanup: true, plan: true, naming: true };

/** One line of usage/usage.jsonl. */
export function checkUsageLine(value: unknown): UsageEntry {
	const o = fields(value, 'the line');
	const format = checkFormat(o);
	const kind = text(o, 'kind');
	if (!Object.hasOwn(USAGE_KINDS, kind)) throw new Error(`"kind" is not a known kind of call`);
	return {
		format,
		at: time(o, 'at'),
		kind: kind as UsageEntry['kind'],
		model: text(o, 'model'),
		costUsd: numberOrNull(o, 'costUsd'),
		tokens: numberOrNull(o, 'tokens'),
		workspace: o.workspace === null ? null : matching(o, 'workspace', WORKSPACE),
		resultId: o.resultId === null ? null : matching(o, 'resultId', UID),
		parentId: o.parentId === null ? null : matching(o, 'parentId', UID),
		title: textOrNull(o, 'title')
	};
}

/** A workspace's workspaces/<id>/workspace.json. */
export function checkWorkspace(value: unknown): Workspace {
	const o = fields(value, 'the workspace');
	const format = checkFormat(o);
	const name = text(o, 'name');
	if (!name.trim()) throw new Error('"name" is empty');
	const sourceDir = text(o, 'sourceDir');
	let parts: string[];
	try {
		parts = segments(sourceDir);
	} catch {
		throw new Error('"sourceDir" is not a folder path');
	}
	if (parts[0] !== 'source' || parts.length > 2) throw new Error('"sourceDir" is outside source/');
	return {
		format,
		id: matching(o, 'id', WORKSPACE),
		name,
		createdAt: time(o, 'createdAt'),
		trashedAt: timeOrNull(o, 'trashedAt'),
		sourceDir,
		cleanupModel: textOrNull(o, 'cleanupModel')
	};
}
