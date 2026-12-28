import { describe, expect, it } from 'vitest';
import { checkFile } from '#lib/data/migrate.ts';
import { STEPS, convertible, upgrade, type FileData } from '#lib/data/migrate-steps.ts';
import { DEFAULT_WORKSPACE_FILE } from '#lib/data/test-library.ts';
import { blankSession } from '#lib/session-changes.ts';
import { FORMATS, type FileKind } from '#lib/types.ts';

/**
 * One file for each kind and older format, as that version of the app wrote it, with where it lives. Add one with
 * each new step: the tests below convert every sample and run the current check on the result.
 */
/** A blank session as format 4 stored it: with a Plan image model and plan, both null until used. */
function session4(over: FileData = {}): FileData {
	const s = blankSession('default', 's_0123456789ab', '2026-11-25T10:00:00.000Z', { title: 'Fox', named: true });
	return { ...s, planModel: null, plan: null, format: 4, ...over };
}

/** A finished plan as format 4 stored it. */
const PLAN = {
	story: 'A long story',
	model: 'free/model',
	summary: 'A portrait',
	assumed: ['Black hair'],
	questions: [{ topic: 'moment', question: 'Which?', options: [{ label: 'A', detail: 'a' }, { label: 'B', detail: 'b' }], default: 1 }],
	answers: [{ choice: 0 }],
	prompt: 'A woman'
};

/** A blank session as format 3 stored it: one aspect and resolution for every message, empty for the default. */
function session3(over: FileData = {}): FileData {
	const { newImage: _newImage, ...s } = session4();
	return { ...s, aspect: '', resolution: '', format: 3, ...over };
}

/** A blank session as format 2 stored it: with a Keep list, without a restyle. */
function oldSession(over: FileData = {}): FileData {
	const { restyle: _restyle, ...s } = session3();
	return { ...s, keep: [], format: 2, ...over };
}

/** What format 4 makes of an old session's empty aspect and resolution. */
const DEFAULT_SHAPE = { aspect: '1:1', resolution: '1K' };

/** `s` without the aspect and resolution format 4 replaced. */
function withoutShape(s: FileData): FileData {
	const { aspect: _aspect, resolution: _resolution, ...rest } = s;
	return rest;
}

/** `s` without what format 5 dropped. */
function withoutPlan(s: FileData): FileData {
	const { planModel: _planModel, plan: _plan, ...rest } = s;
	return rest;
}

const RECIPE_CONTENT = {
	always: [{ aspect: 'subject', detail: 'red hair' }],
	notes: '',
	references: [],
	starter: '',
	defaults: { target: '', aspect: '2:3', resolution: '', keepFromImage: ['pose'] }
};

const OLD: { kind: FileKind; format: number; path: string; file: FileData }[] = [
	{
		kind: 'workspace',
		format: 1,
		path: 'workspaces/ws_7f3a2c/workspace.json',
		file: { format: 1, id: 'ws_7f3a2c', name: 'Logo', createdAt: '2026-11-01T00:00:00.000Z', trashedAt: null, sourceDir: 'source/Logo', cleanupModel: 'openai/gpt-6-luna' }
	},
	{
		kind: 'workspace',
		format: 2,
		path: 'workspaces/ws_7f3a2c/workspace.json',
		file: {
			format: 2,
			id: 'ws_7f3a2c',
			name: 'Logo',
			createdAt: '2026-11-01T00:00:00.000Z',
			trashedAt: null,
			sourceDir: 'source/Logo',
			cleanupModel: 'openai/gpt-6-luna',
			description: 'Logos for the cafe.',
			rules: ['White background']
		}
	},
	{
		kind: 'session',
		format: 1,
		path: 'workspaces/default/sessions/s_0123456789ab.json',
		file: {
			...oldSession(),
			format: 1,
			chat: [
				{
					kind: 'message',
					id: 'm_0123456789ab',
					at: '2026-11-25T10:01:00.000Z',
					text: 'A fox',
					cleanedBy: null,
					setup: { working: { kind: 'new-shot' }, keep: [], refIds: [], recipes: [], model: 'google/gemini-nano-banana-2.1', settings: {} },
					result: null,
					costUsd: null,
					error: 'Failed.'
				},
				{ kind: 'marker', id: 'm_0123456789ac', at: '2026-11-25T10:02:00.000Z', marker: 'new-shot', result: null, recipe: null }
			]
		} as unknown as FileData
	},
	{
		kind: 'record',
		format: 1,
		path: 'outputs/2026-11/fox-20261125-100100.json',
		file: {
			format: 1,
			uid: 'r_0123456789abcdef',
			parentId: null,
			shot: 'sh_0123456789ab',
			title: 'Fox',
			idea: 'A fox',
			prompt: 'A fox',
			model: 'google/gemini-nano-banana-2.1',
			settings: { aspect_ratio: '16:9', resolution: '1K' },
			refIds: [],
			keep: [],
			recipes: [],
			cleanupModel: null,
			costUsd: 0.04,
			tokens: 1290,
			createdAt: '2026-11-25T10:01:00.000Z',
			files: ['outputs/2026-11/fox-20261125-100100.jpg'],
			sha256: ['a'.repeat(64)],
			workspace: 'default',
			session: 's_0123456789ab',
			trashedAt: null,
			trashedWithWorkspace: false,
			trashedWithSession: false
		}
	},
	{
		kind: 'record',
		format: 2,
		path: 'outputs/2026-11/fox-20261128-212750.json',
		file: {
			format: 2,
			uid: 'r_0123456789abcdee',
			parentId: 'r_0123456789abcdef',
			shot: 'sh_0123456789ab',
			title: 'Fox',
			idea: '1 (red): Make this drink can bright red with a white label, same size and position.\n2 (blue): Add a sign.\nFor all of them: keep the painterly style.',
			prompt: 'Make these changes to image 1…',
			model: 'google/gemini-nano-banana-2.1',
			settings: { aspect_ratio: '16:9', resolution: '1K' },
			refIds: [],
			keep: [],
			recipes: [],
			cleanupModel: null,
			costUsd: 0.04,
			tokens: 1290,
			createdAt: '2026-11-28T21:27:50.000Z',
			files: ['outputs/2026-11/fox-20261128-212750.png'],
			sha256: ['a'.repeat(64)],
			marked: {
				areas: [
					[[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]],
					[[0.5, 0.5], [0.6, 0.5], [0.6, 0.6]]
				],
				kept: 'areas',
				raw: ['outputs/2026-11/fox-20261128-212750-model.jpg'],
				rawSha256: ['b'.repeat(64)]
			},
			workspace: 'default',
			session: 's_0123456789ab',
			trashedAt: null,
			trashedWithWorkspace: false,
			trashedWithSession: false
		}
	},
	{
		kind: 'session',
		format: 2,
		path: 'workspaces/default/sessions/s_0123456789ab.json',
		file: oldSession({
			working: { kind: 'image', result: 'r_0123456789abcdef' },
			recipes: [{ id: 'rc_0123456789ab', version: 1, name: 'Mara', always: [{ aspect: 'subject', detail: 'red hair' }], notes: '', references: [], keepFromImage: ['pose'] }],
			keep: [
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_0123456789ab' } },
				{ aspect: 'pose', from: { kind: 'image' } }
			]
		})
	},
	{
		kind: 'recipe',
		format: 1,
		path: 'recipes/rc_0123456789ab.json',
		file: {
			format: 1,
			id: 'rc_0123456789ab',
			name: 'Mara',
			summary: '',
			createdAt: '2026-11-25T10:00:00.000Z',
			updatedAt: '2026-11-25T11:00:00.000Z',
			trashedAt: null,
			version: 2,
			...RECIPE_CONTENT,
			history: [{ ...RECIPE_CONTENT, notes: 'Calm.', version: 1, at: '2026-11-25T10:00:00.000Z' }],
			from: null
		}
	},
	{
		kind: 'usage',
		format: 1,
		path: 'usage/usage.jsonl',
		file: {
			format: 1,
			at: '2026-11-25T10:01:00.000Z',
			kind: 'image',
			model: 'google/gemini-nano-banana-2.1',
			costUsd: 0.04,
			tokens: 1290,
			workspace: 'default',
			resultId: 'r_0123456789abcdef',
			parentId: null,
			title: 'Fox'
		}
	},
	{
		kind: 'record',
		format: 3,
		path: 'outputs/2026-11/fox-20261129-090000.json',
		file: {
			format: 3,
			uid: 'r_0123456789abcded',
			parentId: null,
			shot: 'sh_0123456789ac',
			title: 'Fox',
			idea: 'A fox',
			prompt: 'A fox',
			model: 'google/gemini-nano-banana-2.1',
			settings: { aspect_ratio: '1:1', resolution: '1K' },
			refIds: [],
			keep: [],
			recipes: [],
			cleanupModel: null,
			costUsd: 0.04,
			tokens: 1290,
			createdAt: '2026-11-29T09:00:00.000Z',
			files: ['outputs/2026-11/fox-20261129-090000.png'],
			sha256: ['a'.repeat(64)],
			marked: null,
			workspace: 'default',
			session: 's_0123456789ab',
			trashedAt: null,
			trashedWithWorkspace: false,
			trashedWithSession: false
		}
	},
	{
		kind: 'record',
		format: 4,
		path: 'outputs/2026-12/fox-20261203-090000.json',
		file: {
			format: 4,
			uid: 'r_0123456789abcdec',
			parentId: 'r_0123456789abcded',
			shot: 'sh_0123456789ac',
			title: 'Fox',
			idea: '1 (red): Make it red.',
			prompt: 'Make these changes to image 1…',
			model: 'openai/gpt-image-2.6-sunburst',
			settings: { aspect_ratio: '16:9' },
			refIds: [],
			keep: [],
			recipes: [],
			cleanupModel: null,
			costUsd: 0.147,
			tokens: null,
			createdAt: '2026-12-03T09:00:00.000Z',
			files: ['outputs/2026-12/fox-20261203-090000.png'],
			sha256: ['a'.repeat(64)],
			marked: {
				areas: [[[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]]],
				notes: ['Make it red.'],
				note: '',
				kept: 'areas',
				raw: ['outputs/2026-12/fox-20261203-090000-model.png'],
				rawSha256: ['b'.repeat(64)]
			},
			imported: null,
			workspace: 'default',
			session: 's_0123456789ab',
			trashedAt: null,
			trashedWithWorkspace: false,
			trashedWithSession: false
		}
	},
	{
		kind: 'session',
		format: 3,
		path: 'workspaces/default/sessions/s_0123456789ab.json',
		file: session3({ aspect: '2:3', resolution: '2K' })
	},
	{ kind: 'session', format: 4, path: 'workspaces/default/sessions/s_0123456789ab.json', file: session4({ planModel: 'openai/gpt-6-luna', plan: PLAN }) }
];

const KINDS = Object.keys(FORMATS) as FileKind[];
const formatsBelow = (kind: FileKind) => Array.from({ length: FORMATS[kind] - 1 }, (_, i) => i + 1);

describe('conversion steps', () => {
	it("has a step, or null for no conversion, for every format below each kind's current one, and none beyond", () => {
		for (const kind of KINDS) {
			expect(Object.keys(STEPS[kind]).map(Number).sort((a, b) => a - b), kind).toEqual(formatsBelow(kind));
		}
	});

	it('has an old sample for every step that converts', () => {
		for (const kind of KINDS) {
			for (const format of formatsBelow(kind).filter((n) => STEPS[kind][n])) {
				expect(OLD.some((o) => o.kind === kind && o.format === format), `${kind} format ${format}`).toBe(true);
			}
		}
	});

	it.each(OLD)('turns a $kind file of format $format into one that passes the current check', ({ kind, path, file }) => {
		const next = upgrade(kind, file);
		expect(next?.format).toBe(FORMATS[kind]);
		expect(() => checkFile(kind, path, next)).not.toThrow();
	});

	it('gives an old workspace an empty description and no rules, keeping everything else', () => {
		const { sourceDir: _s, ...old } = OLD[0].file;
		expect(upgrade('workspace', OLD[0].file)).toEqual({ ...old, format: 3, description: '', rules: [] });
	});

	it("drops a workspace's source folder, keeping everything else", () => {
		const { sourceDir: _s, ...old } = OLD[1].file;
		expect(upgrade('workspace', OLD[1].file)).toEqual({ ...old, format: 3 });
	});

	it("records that an old session's messages sent no guide for marked changes, keeping everything else", () => {
		const old = OLD[2].file;
		const next = upgrade('session', old)!;
		const chat = next.chat as FileData[];
		expect(chat[0]).toEqual({ ...(old.chat as FileData[])[0], setup: { ...((old.chat as FileData[])[0].setup as FileData), guide: null } });
		expect(chat[1]).toEqual((old.chat as FileData[])[1]);
		const { keep: _keep, ...rest } = old;
		expect({ ...next, chat: old.chat }).toEqual({ ...withoutPlan(withoutShape(rest)), format: 5, restyle: null, newImage: DEFAULT_SHAPE });
	});

	it("drops a session's Keep and its recipes' pins, with no restyle waiting, keeping everything else", () => {
		const old = OLD[5].file;
		const { keep: _keep, ...rest } = old;
		expect(upgrade('session', old)).toEqual({
			...withoutPlan(withoutShape(rest)),
			format: 5,
			recipes: [{ id: 'rc_0123456789ab', version: 1, name: 'Mara', always: [{ aspect: 'subject', detail: 'red hair' }], notes: '', references: [] }],
			restyle: null,
			newImage: DEFAULT_SHAPE
		});
	});

	it("keeps a session's aspect and resolution for new images, an empty one as the default it was sent as", () => {
		const old = session3({ aspect: '16:9', resolution: '' });
		expect(upgrade('session', old)).toEqual({ ...withoutPlan(withoutShape(old)), format: 5, newImage: { aspect: '16:9', resolution: '1K' } });
		expect(upgrade('session', session3({ aspect: '', resolution: '2K' }))?.newImage).toEqual({ aspect: '1:1', resolution: '2K' });
	});

	it("drops a session's plan and Plan image model, used or not, keeping everything else", () => {
		const kept = withoutPlan(session4());
		for (const old of [session4(), session4({ planModel: 'openai/gpt-6-luna' }), session4({ planModel: 'openai/gpt-6-luna', plan: PLAN })]) {
			expect(upgrade('session', old)).toEqual({ ...kept, format: 5 });
		}
	});

	it("drops a recipe's pins from its content and every earlier version, keeping everything else", () => {
		const old = OLD[6].file;
		const defaults = { target: '', aspect: '2:3', resolution: '' };
		expect(upgrade('recipe', old)).toEqual({
			...old,
			format: 2,
			defaults,
			history: [{ ...RECIPE_CONTENT, notes: 'Calm.', version: 1, at: '2026-11-25T10:00:00.000Z', defaults }]
		});
	});

	it('records that an old result has no marked areas, keeping everything else', () => {
		const old = OLD[3].file;
		expect(upgrade('record', old)).toEqual({ ...old, format: 5, marked: null, imported: null });
	});

	it('records that an earlier result was made, not imported, keeping everything else', () => {
		const old = OLD[8].file;
		expect(upgrade('record', old)).toEqual({ ...old, format: 5, imported: null });
	});

	it("reads a marked result's notes back from its summary, keeping everything else", () => {
		const old = OLD[4].file;
		expect(upgrade('record', old)).toEqual({
			...old,
			format: 5,
			imported: null,
			marked: {
				...(old.marked as FileData),
				notes: ['Make this drink can bright red with a white label, same size and position.', 'Add a sign.'],
				note: 'keep the painterly style.',
				crops: [{ areas: [0, 1], box: { x: 0, y: 0, w: 1, h: 1 }, model: old.model, settings: old.settings, costUsd: 0.04 }]
			}
		});
	});

	it('records an earlier marked result as one request of the whole image with all its areas, keeping everything else', () => {
		const old = OLD.find((o) => o.kind === 'record' && o.format === 4)!.file;
		expect(upgrade('record', old)).toEqual({
			...old,
			format: 5,
			marked: {
				...(old.marked as FileData),
				crops: [{ areas: [0], box: { x: 0, y: 0, w: 1, h: 1 }, model: 'openai/gpt-image-2.6-sunburst', settings: { aspect_ratio: '16:9' }, costUsd: 0.147 }]
			}
		});
		const whole = { ...old, marked: { ...(old.marked as FileData), kept: 'whole', raw: [], rawSha256: [] } };
		expect(((upgrade('record', whole)!.marked as FileData).crops as unknown[]).length).toBe(1);
	});

	it("gives a marked result no notes when its summary doesn't account for every area", () => {
		const old = { ...OLD[4].file, idea: 'Something typed by hand' };
		expect((upgrade('record', old)!.marked as FileData).notes).toEqual([]);
		const short = { ...OLD[4].file, idea: '1 (red): Only one.' };
		expect((upgrade('record', short)!.marked as FileData).notes).toEqual([]);
		expect(upgrade('record', { ...OLD[4].file, marked: null })!.marked).toBeNull();
	});

	it("gives an old usage line its result's session when the record is still there, and none otherwise", () => {
		const old = OLD[7].file;
		const context = { sessionOfResult: new Map([['r_0123456789abcdef', 's_0123456789ab']]) };
		expect(upgrade('usage', old, context)).toEqual({ ...old, format: 2, session: 's_0123456789ab' });
		expect(upgrade('usage', old)).toEqual({ ...old, format: 2, session: null });
		expect(upgrade('usage', { ...old, kind: 'cleanup', resultId: null, title: null }, context)).toMatchObject({ session: null });
	});

	it('never changes the file it is given', () => {
		const old = Object.freeze({ ...OLD[0].file });
		expect(() => upgrade('workspace', old)).not.toThrow();
		expect(old.format).toBe(1);
	});
});

describe('upgrade', () => {
	it('leaves current files, files from another version and anything without a format number alone', () => {
		expect(upgrade('workspace', DEFAULT_WORKSPACE_FILE)).toBeNull();
		for (const value of [{ format: FORMATS.workspace + 1 }, { format: 0 }, { format: '1' }, { format: 1.5 }, {}, [], 'text', null]) {
			expect(upgrade('workspace', value)).toBeNull();
		}
	});

	it("stops at a format whose step is null, and that kind isn't looked at", () => {
		const steps = { ...STEPS.workspace };
		STEPS.workspace[1] = null;
		try {
			expect(upgrade('workspace', OLD[0].file)).toBeNull();
			STEPS.workspace[2] = null;
			expect(convertible()).not.toContain('workspace');
		} finally {
			Object.assign(STEPS.workspace, steps);
		}
		expect(convertible()).toContain('workspace');
	});
});
