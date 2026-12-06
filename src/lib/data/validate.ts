import type { Point } from '#lib/marks.ts';
import { MAX_RECIPE_NAME_LENGTH, recipeProblem } from '#lib/recipe-rules.ts';
import { MAX_TITLE_LENGTH, sessionProblem } from '#lib/session-changes.ts';
import { ASPECTS, FORMATS, PLAN_TOPICS, REF_ROLES } from '#lib/types.ts';
import type {
	ChatEntry,
	ChatMarker,
	FileKind,
	KeepEntry,
	KeepItem,
	MarkedCrop,
	OutputSidecar,
	PlanAnswer,
	PlanQuestion,
	Recipe,
	RecipeContent,
	RecipeUse,
	Ref,
	Session,
	SessionPlan,
	SessionRecipe,
	Setup,
	Shape,
	UsageEntry,
	Working,
	Workspace
} from '#lib/types.ts';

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
function checkFormat<K extends FileKind>(o: Fields, kind: K): (typeof FORMATS)[K] {
	if (o.format !== FORMATS[kind]) throw new Error(OTHER_VERSION);
	return FORMATS[kind];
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
const CHAT_ID = /^m_[a-f0-9]{12}$/;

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

/** A marked area's outline: at least three points, each two numbers from 0 to 1. */
function area(value: unknown): Point[] {
	if (!Array.isArray(value) || value.length < 3) throw new Error('a marked area needs at least three points');
	return value.map((p) => {
		if (!Array.isArray(p) || p.length !== 2 || p.some((v) => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1)) {
			throw new Error('a marked area has a point that is not two numbers from 0 to 1');
		}
		return [p[0], p[1]] as Point;
	});
}

/** A share of the image, from 0 to 1. */
function share(o: Fields, key: string): number {
	const v = o[key];
	if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) throw new Error(`"${key}" must be a number from 0 to 1`);
	return v;
}

/** One request of a marked change: which of the `count` areas it carried, its crop, and what it used and cost. */
function markedCrop(value: unknown, count: number): MarkedCrop {
	const o = fields(value, 'a "marked.crops" entry');
	const areas = list(o, 'areas');
	if (areas.length === 0 || areas.some((a) => typeof a !== 'number' || !Number.isInteger(a) || a < 0 || a >= count)) {
		throw new Error('a "marked.crops" entry must carry one or more of the marked areas');
	}
	const b = fields(o.box, 'a "marked.crops" box');
	const box = { x: share(b, 'x'), y: share(b, 'y'), w: share(b, 'w'), h: share(b, 'h') };
	return { areas: areas as number[], box, model: text(o, 'model'), settings: textMap(o, 'settings'), costUsd: numberOrNull(o, 'costUsd') };
}

/** A record's `marked`: one raw image per crop when the areas were pasted, none otherwise. */
function marked(value: unknown): OutputSidecar['marked'] {
	if (value === null) return null;
	const o = fields(value, '"marked"');
	const areas = list(o, 'areas').map(area);
	if (areas.length === 0) throw new Error('"marked" has no areas');
	const kept = o.kept;
	if (kept !== 'areas' && kept !== 'whole') throw new Error('"marked.kept" must be "areas" or "whole"');
	const notes = texts(o, 'notes');
	if (notes.length !== 0 && notes.length !== areas.length) throw new Error('"marked.notes" must hold one note per area, or none');
	const note = text(o, 'note');
	const crops = list(o, 'crops').map((c) => markedCrop(c, areas.length));
	if (crops.length === 0) throw new Error('"marked.crops" is empty');
	const raw = texts(o, 'raw');
	const rawSha256 = texts(o, 'rawSha256');
	if (raw.length !== (kept === 'areas' ? crops.length : 0)) throw new Error(`"marked.raw" must hold ${kept === 'areas' ? 'one image per crop' : 'no images'}`);
	if (rawSha256.length !== raw.length || rawSha256.some((s) => !SHA.test(s))) throw new Error('"marked.rawSha256" must hold one checksum per raw image');
	return { areas, notes, note, kept, crops, raw, rawSha256 };
}

/** A record's `imported`: null, or the name of the file it was added from. */
function imported(value: unknown): OutputSidecar['imported'] {
	if (value === null) return null;
	return { name: text(fields(value, '"imported"'), 'name') };
}

/** An image record from outputs/<month>/; `path` is where its file is, which becomes its `id`. */
export function checkRecord(value: unknown, path: string): OutputSidecar {
	const o = fields(value, 'the record');
	const format = checkFormat(o, 'record');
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
		marked: marked(o.marked),
		imported: imported(o.imported),
		workspace: matching(o, 'workspace', WORKSPACE),
		session: matching(o, 'session', SESSION),
		trashedAt: timeOrNull(o, 'trashedAt'),
		trashedWithWorkspace: flag(o, 'trashedWithWorkspace'),
		trashedWithSession: flag(o, 'trashedWithSession')
	};
}

/** Every kind of usage line; a Record so a kind added to the type must be added here too. */
const USAGE_KINDS: Record<UsageEntry['kind'], true> = { image: true, cleanup: true, plan: true, naming: true, recipe: true };

/** One line of usage/usage.jsonl. */
export function checkUsageLine(value: unknown): UsageEntry {
	const o = fields(value, 'the line');
	const format = checkFormat(o, 'usage');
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
		session: o.session === null ? null : matching(o, 'session', SESSION),
		resultId: o.resultId === null ? null : matching(o, 'resultId', UID),
		parentId: o.parentId === null ? null : matching(o, 'parentId', UID),
		title: textOrNull(o, 'title')
	};
}

/** A workspace's workspaces/<id>/workspace.json. */
export function checkWorkspace(value: unknown): Workspace {
	const o = fields(value, 'the workspace');
	const format = checkFormat(o, 'workspace');
	const name = text(o, 'name');
	if (!name.trim()) throw new Error('"name" is empty');
	return {
		format,
		id: matching(o, 'id', WORKSPACE),
		name,
		createdAt: time(o, 'createdAt'),
		trashedAt: timeOrNull(o, 'trashedAt'),
		cleanupModel: textOrNull(o, 'cleanupModel'),
		description: text(o, 'description'),
		rules: texts(o, 'rules')
	};
}

function integer(o: Fields, key: string, min: number): number {
	const v = o[key];
	if (typeof v !== 'number' || !Number.isInteger(v) || v < min) throw new Error(`"${key}" must be a whole number of at least ${min}`);
	return v;
}

function uidOrNull(o: Fields, key: string): string | null {
	return o[key] === null ? null : matching(o, key, UID);
}

function working(value: unknown): Working {
	const o = fields(value, '"working"');
	if (o.kind === 'new-shot') return { kind: 'new-shot' };
	if (o.kind === 'image') return { kind: 'image', result: matching(o, 'result', UID) };
	throw new Error('"working" has an unknown kind');
}

const REF_PATH = /^refs\/([a-f0-9]{64})\.(png|jpg|webp|gif)$/;

function ref(value: unknown): Ref {
	const o = fields(value, 'a reference');
	const id = matching(o, 'id', SHA);
	const path = text(o, 'path');
	if (REF_PATH.exec(path)?.[1] !== id) throw new Error(`reference ${id.slice(0, 8)} has a "path" that is not its file in refs/`);
	const role = o.role;
	if (!(REF_ROLES as readonly unknown[]).includes(role)) throw new Error(`reference ${id.slice(0, 8)} has an unknown "role"`);
	return { id, path, label: text(o, 'label'), role: role as Ref['role'], note: text(o, 'note') };
}

function keepItem(value: unknown): KeepItem {
	const o = fields(value, 'an "always" line');
	if (!(ASPECTS as readonly unknown[]).includes(o.aspect)) throw new Error('an "always" line has an unknown aspect');
	return { aspect: o.aspect as KeepItem['aspect'], detail: text(o, 'detail') };
}


function sessionRecipe(value: unknown): SessionRecipe {
	const o = fields(value, 'a recipe');
	return {
		id: matching(o, 'id', RECIPE),
		version: integer(o, 'version', 1),
		name: text(o, 'name'),
		always: list(o, 'always').map(keepItem),
		notes: text(o, 'notes'),
		references: list(o, 'references').map(ref)
	};
}

const QUESTION_TOPICS: readonly string[] = ['moment', ...PLAN_TOPICS];

function planQuestion(value: unknown): PlanQuestion {
	const o = fields(value, 'a plan question');
	if (!QUESTION_TOPICS.includes(o.topic as string)) throw new Error('a plan question has an unknown "topic"');
	const options = list(o, 'options').map((x) => {
		const opt = fields(x, 'a plan option');
		return { label: text(opt, 'label'), detail: text(opt, 'detail') };
	});
	const def = integer(o, 'default', 0);
	if (def >= options.length) throw new Error('a plan question\'s "default" is not one of its options');
	return { topic: o.topic as PlanQuestion['topic'], question: text(o, 'question'), options, default: def };
}

function planAnswer(value: unknown): PlanAnswer {
	const o = fields(value, 'a plan answer');
	if ('choice' in o) return { choice: integer(o, 'choice', 0) };
	if ('other' in o) return { other: text(o, 'other') };
	if (o.decide === true) return { decide: true };
	throw new Error('a plan answer is not a choice, your own words or the model\'s choice');
}

function plan(value: unknown): SessionPlan {
	const o = fields(value, '"plan"');
	const questions = list(o, 'questions').map(planQuestion);
	const answers = list(o, 'answers').map(planAnswer);
	if (answers.length !== questions.length) throw new Error('"plan" has a different number of answers and questions');
	return {
		story: text(o, 'story'),
		model: text(o, 'model'),
		summary: text(o, 'summary'),
		assumed: texts(o, 'assumed'),
		questions,
		answers,
		prompt: text(o, 'prompt')
	};
}

function setup(value: unknown): Setup {
	const o = fields(value, 'a message\'s "setup"');
	return {
		working: working(o.working),
		keep: list(o, 'keep').map(keepEntry),
		refIds: texts(o, 'refIds'),
		guide: textOrNull(o, 'guide'),
		recipes: list(o, 'recipes').map(recipeUse),
		model: text(o, 'model'),
		settings: textMap(o, 'settings')
	};
}

/** Every kind of chat marker; a Record so a marker added to the type must be added here too. */
const MARKERS: Record<ChatMarker['marker'], true> = { 'new-shot': true, 'back-to': true, applied: true };

/** A chat entry, checked by its kind. Messages and markers both have m_ ids. */
function chatEntry(value: unknown): ChatEntry {
	const o = fields(value, 'a chat entry');
	const id = matching(o, 'id', CHAT_ID);
	const at = time(o, 'at');
	if (o.kind === 'message') {
		return {
			kind: 'message',
			id,
			at,
			text: text(o, 'text'),
			cleanedBy: textOrNull(o, 'cleanedBy'),
			setup: setup(o.setup),
			result: uidOrNull(o, 'result'),
			costUsd: numberOrNull(o, 'costUsd'),
			error: textOrNull(o, 'error')
		};
	}
	if (o.kind === 'marker') {
		if (typeof o.marker !== 'string' || !Object.hasOwn(MARKERS, o.marker)) throw new Error('a chat marker has an unknown "marker"');
		let recipe = null;
		if (o.recipe !== null) {
			const r = fields(o.recipe, 'a chat marker\'s "recipe"');
			recipe = { id: matching(r, 'id', RECIPE), version: integer(r, 'version', 1), name: text(r, 'name') };
		}
		return { kind: 'marker', id, at, marker: o.marker as ChatMarker['marker'], result: uidOrNull(o, 'result'), recipe };
	}
	throw new Error('a chat entry has an unknown "kind"');
}

function shape(o: Fields): Shape {
	return { aspect: text(o, 'aspect'), resolution: text(o, 'resolution') };
}

/**
 * A session's workspaces/<workspace>/sessions/<id>.json. `workspace` and `id` are where the file is, which its
 * fields must match. Besides each field, the rules between them are checked (sessionProblem): Keep follows
 * keep.ts's rule, and refsOff names only references the session has.
 */
export function checkSession(value: unknown, workspace: string, id: string): Session {
	const o = fields(value, 'the session');
	const format = checkFormat(o, 'session');
	if (matching(o, 'id', SESSION) !== id) throw new Error('its id does not match its file name');
	if (matching(o, 'workspace', WORKSPACE) !== workspace) throw new Error('it names a different workspace');
	const title = text(o, 'title');
	if (title.length > MAX_TITLE_LENGTH) throw new Error(`"title" is longer than ${MAX_TITLE_LENGTH} characters`);
	const session: Session = {
		format,
		id,
		workspace,
		title,
		named: flag(o, 'named'),
		createdAt: time(o, 'createdAt'),
		updatedAt: time(o, 'updatedAt'),
		trashedAt: timeOrNull(o, 'trashedAt'),
		working: working(o.working),
		references: list(o, 'references').map(ref),
		refsOff: texts(o, 'refsOff'),
		recipes: list(o, 'recipes').map(sessionRecipe),
		restyle: o.restyle === null ? null : matching(o, 'restyle', RECIPE),
		target: text(o, 'target'),
		newImage: shape(fields(o.newImage, '"newImage"')),
		cleanupModel: textOrNull(o, 'cleanupModel'),
		planModel: textOrNull(o, 'planModel'),
		plan: o.plan === null ? null : plan(o.plan),
		chat: list(o, 'chat').map(chatEntry)
	};
	const ids = session.chat.map((e) => e.id);
	if (new Set(ids).size !== ids.length) throw new Error('two chat entries have the same id');
	const problem = sessionProblem(session);
	if (problem) throw new Error(problem.replace(/\.$/, ''));
	return session;
}

function recipeContent(o: Fields): RecipeContent {
	const d = fields(o.defaults, '"defaults"');
	return {
		always: list(o, 'always').map(keepItem),
		notes: text(o, 'notes'),
		references: list(o, 'references').map(ref),
		starter: text(o, 'starter'),
		defaults: {
			target: text(d, 'target'),
			aspect: text(d, 'aspect'),
			resolution: text(d, 'resolution')
		}
	};
}

/**
 * A recipe's recipes/<id>.json; `id` is where the file is, which its id must match. Besides each field, its
 * content and every earlier version's follow recipeProblem, and earlier versions are numbered below the
 * current one, newest first.
 */
export function checkRecipe(value: unknown, id: string): Recipe {
	const o = fields(value, 'the recipe');
	const format = checkFormat(o, 'recipe');
	if (matching(o, 'id', RECIPE) !== id) throw new Error('its id does not match its file name');
	const name = text(o, 'name');
	if (!name.trim()) throw new Error('"name" is empty');
	if (name.length > MAX_RECIPE_NAME_LENGTH) throw new Error(`"name" is longer than ${MAX_RECIPE_NAME_LENGTH} characters`);
	let from: Recipe['from'] = null;
	if (o.from !== null) {
		const f = fields(o.from, '"from"');
		from = { workspace: matching(f, 'workspace', WORKSPACE), session: matching(f, 'session', SESSION) };
	}
	const version = integer(o, 'version', 1);
	const history = list(o, 'history').map((x) => {
		const h = fields(x, 'an earlier version');
		return { ...recipeContent(h), version: integer(h, 'version', 1), at: time(h, 'at') };
	});
	let above = version;
	for (const h of history) {
		if (h.version >= above) throw new Error('"history" is not numbered newest first, below the current version');
		above = h.version;
	}
	const recipe: Recipe = {
		format,
		id,
		name,
		summary: text(o, 'summary'),
		createdAt: time(o, 'createdAt'),
		updatedAt: time(o, 'updatedAt'),
		trashedAt: timeOrNull(o, 'trashedAt'),
		version,
		...recipeContent(o),
		history,
		from
	};
	const problem = recipeProblem(recipe);
	if (problem) throw new Error(problem.replace(/\.$/, ''));
	for (const h of history) {
		const old = recipeProblem(h);
		if (old) throw new Error(`version ${h.version}: ${old.replace(/\.$/, '')}`);
	}
	return recipe;
}
