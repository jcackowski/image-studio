import { describe, expect, it } from 'vitest';
import { blankSession } from '#lib/session-changes.ts';
import { FORMATS } from '#lib/types.ts';
import type { OutputSidecar, Session } from '#lib/types.ts';
import { DEFAULT_WORKSPACE_FILE, recipeFile, resultMeta, usageLine } from '#lib/data/test-library.ts';
import { checkRecipe, checkRecord, checkSession, checkUsageLine, checkWorkspace } from '#lib/data/validate.ts';

const PATH = 'outputs/2026-11/fox-20261123-120000.json';
const record: OutputSidecar = {
	...resultMeta('Fox', { keep: [{ aspect: 'subject', from: { kind: 'image' } }], recipes: [{ id: 'rc_0123456789ab', version: 1 }], settings: { resolution: '1K' } }),
	id: PATH,
	uid: 'r_0123456789abcdef',
	createdAt: '2026-11-23T12:00:00.000Z',
	files: ['outputs/2026-11/fox-20261123-120000.png'],
	sha256: ['a'.repeat(64)],
	marked: null
};
const without = (value: object, key: string) => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));
const OTHER_VERSION = /another version of the app/;

describe('checkRecord', () => {
	it('returns a valid record with exactly its fields, its id taken from where the file is', () => {
		expect(checkRecord(record, PATH)).toEqual(record);
		expect(checkRecord({ ...without(record, 'id'), extra: true }, PATH)).toEqual(record);
		expect(checkRecord({ ...record, id: 'outputs/elsewhere.json' }, 'outputs/2026-12/moved.json').id).toBe('outputs/2026-12/moved.json');
	});

	it('reads where an imported image came from, and needs the field on every record', () => {
		expect(checkRecord({ ...record, imported: { name: 'fox.jpg' } }, PATH).imported).toEqual({ name: 'fox.jpg' });
		expect(() => checkRecord(without(record, 'imported'), PATH)).toThrow(/not an object/);
		expect(() => checkRecord({ ...record, imported: { name: 3 } }, PATH)).toThrow(/"name"/);
	});

	it('checks the marked areas and their crops: one raw image per crop when pasted, none when the whole image was kept', () => {
		const areas = [[[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]]];
		const crop = { areas: [0], box: { x: 0, y: 0, w: 0.6, h: 0.6 }, model: 'google/gemini-nano-banana-2.1', settings: { aspect_ratio: '1:1' }, costUsd: 0.04 };
		const pasted = { areas, notes: ['Make it red'], note: '', kept: 'areas', crops: [crop], raw: ['outputs/2026-11/fox-20261123-120000-model.jpg'], rawSha256: ['b'.repeat(64)] };
		expect(checkRecord({ ...record, marked: pasted }, PATH).marked).toEqual(pasted);
		const whole = { areas, notes: [], note: '', kept: 'whole', crops: [{ ...crop, box: { x: 0, y: 0, w: 1, h: 1 } }], raw: [], rawSha256: [] };
		expect(checkRecord({ ...record, marked: whole }, PATH).marked).toEqual(whole);
		expect(() => checkRecord({ ...record, marked: { ...pasted, notes: ['a', 'b'] } }, PATH)).toThrow(/one note per area/);
		expect(() => checkRecord({ ...record, marked: without(pasted, 'note') }, PATH)).toThrow(/"note"/);
		expect(() => checkRecord(without(record, 'marked'), PATH)).toThrow(/not an object/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, raw: [], rawSha256: [] } }, PATH)).toThrow(/one image per crop/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, crops: [] } }, PATH)).toThrow(/"marked.crops" is empty/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, crops: [{ ...crop, areas: [1] }] } }, PATH)).toThrow(/carry one or more/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, crops: [{ ...crop, box: { ...crop.box, w: 1.2 } }] } }, PATH)).toThrow(/"w" must be a number from 0 to 1/);
		expect(() => checkRecord({ ...record, marked: without(pasted, 'crops') }, PATH)).toThrow(/"crops"/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, kept: 'whole' } }, PATH)).toThrow(/no images/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, kept: 'some' } }, PATH)).toThrow(/"marked.kept"/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, rawSha256: ['x'] } }, PATH)).toThrow(/one checksum/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, areas: [] } }, PATH)).toThrow(/no areas/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, areas: [[[0.1, 0.1], [0.5, 0.1]]] } }, PATH)).toThrow(/three points/);
		expect(() => checkRecord({ ...record, marked: { ...pasted, areas: [[[0.1, 0.1], [0.5, 0.1], [1.5, 0.5]]] } }, PATH)).toThrow(/from 0 to 1/);
	});

	it('says a record with another format was made by another version of the app', () => {
		expect(() => checkRecord({ ...record, format: FORMATS.record + 1 }, PATH)).toThrow(OTHER_VERSION);
		expect(() => checkRecord(without(record, 'format'), PATH)).toThrow(OTHER_VERSION);
	});

	it.each(['uid', 'shot', 'title', 'idea', 'prompt', 'model', 'settings', 'refIds', 'keep', 'recipes', 'cleanupModel', 'costUsd', 'tokens', 'createdAt', 'files', 'sha256', 'workspace', 'session', 'parentId', 'trashedAt', 'trashedWithWorkspace', 'trashedWithSession'])(
		'refuses a record without %s',
		(key) => {
			expect(() => checkRecord(without(record, key), PATH)).toThrow(new RegExp(`"${key}"`));
		}
	);

	it('refuses malformed fields', () => {
		const bad: Partial<Record<keyof OutputSidecar, unknown>>[] = [
			{ uid: 'outputs/2026-11/fox.json' },
			{ shot: 'sh_1' },
			{ parentId: 'outputs/2026-11/fox.json' },
			{ session: 's_x' },
			{ workspace: 'Logo' },
			{ createdAt: 'yesterday' },
			{ trashedAt: '' },
			{ costUsd: '0.04' },
			{ settings: { resolution: 1 } },
			{ files: [] },
			{ sha256: [] },
			{ keep: [{ aspect: 'mood', from: { kind: 'image' } }] },
			{ keep: [{ aspect: 'style', from: { kind: 'recipe' } }] },
			{ recipes: [{ id: 'rc_0123456789ab', version: 0 }] },
			{ trashedWithSession: 'yes' }
		];
		for (const change of bad) expect(() => checkRecord({ ...record, ...change }, PATH), JSON.stringify(change)).toThrow();
		expect(() => checkRecord(null, PATH)).toThrow(/not an object/);
		expect(() => checkRecord([], PATH)).toThrow(/not an object/);
	});

	it('accepts the nullable fields as null', () => {
		const nulls = { ...record, parentId: null, cleanupModel: null, costUsd: null, tokens: null, trashedAt: null };
		expect(checkRecord(nulls, PATH)).toEqual(nulls);
	});
});

describe('checkUsageLine', () => {
	const image = usageLine({ kind: 'image', workspace: 'default', resultId: 'r_0123456789abcdef', parentId: null, title: 'Fox' });

	it('reads the session a call was made for, or none', () => {
		expect(checkUsageLine({ ...image, session: 's_0123456789ab' }).session).toBe('s_0123456789ab');
		expect(checkUsageLine(image).session).toBeNull();
		expect(() => checkUsageLine({ ...image, session: 'mara' })).toThrow(/"session"/);
		expect(() => checkUsageLine({ ...image, session: undefined })).toThrow(/"session"/);
	});

	it('returns a valid line with exactly its fields', () => {
		expect(checkUsageLine(image)).toEqual(image);
		expect(checkUsageLine({ ...usageLine(), extra: 1 })).toEqual(usageLine());
		expect(checkUsageLine(usageLine({ kind: 'recipe' }))).toEqual(usageLine({ kind: 'recipe' }));
		expect(() => checkUsageLine(usageLine({ kind: 'drafting' as never }))).toThrow(/"kind"/);
	});

	it('says a line with another format was made by another version of the app', () => {
		expect(() => checkUsageLine({ ...image, format: FORMATS.usage + 1 })).toThrow(OTHER_VERSION);
	});

	it.each(['at', 'kind', 'model', 'costUsd', 'tokens', 'workspace', 'resultId', 'parentId', 'title'])('refuses a line without %s', (key) => {
		expect(() => checkUsageLine(without(image, key))).toThrow(new RegExp(`"${key}"`));
	});

	it('refuses an unknown kind or an id that is not a uid', () => {
		expect(() => checkUsageLine({ ...image, kind: 'video' })).toThrow(/"kind"/);
		expect(() => checkUsageLine({ ...image, resultId: 'outputs/2026-11/fox.json' })).toThrow(/"resultId"/);
	});
});

describe('checkWorkspace', () => {
	const logo = { ...DEFAULT_WORKSPACE_FILE, id: 'ws_7f3a2c', name: 'Logo', cleanupModel: 'openai/gpt-6-luna' };

	it('returns a valid workspace with exactly its fields', () => {
		expect(checkWorkspace(DEFAULT_WORKSPACE_FILE)).toEqual(DEFAULT_WORKSPACE_FILE);
		expect(checkWorkspace({ ...logo, extra: 1 })).toEqual(logo);
	});

	it('says a workspace with another format was made by another version of the app', () => {
		expect(() => checkWorkspace({ ...logo, format: FORMATS.workspace + 1 })).toThrow(OTHER_VERSION);
	});

	it('keeps a description and rules', () => {
		const detailed = { ...logo, description: 'Logos for the cafe.', rules: ['White background', 'No gradients'] };
		expect(checkWorkspace(detailed)).toEqual(detailed);
	});

	it('refuses a description that is not text and rules that are not a list of text', () => {
		expect(() => checkWorkspace({ ...logo, description: null })).toThrow(/"description"/);
		expect(() => checkWorkspace({ ...logo, rules: 'White background' })).toThrow(/"rules"/);
		expect(() => checkWorkspace({ ...logo, rules: ['ok', 3] })).toThrow(/"rules"/);
	});

	it.each(['id', 'name', 'createdAt', 'trashedAt', 'cleanupModel', 'description', 'rules'])('refuses a workspace without %s', (key) => {
		expect(() => checkWorkspace(without(logo, key))).toThrow(new RegExp(`"${key}"`));
	});

	it('refuses an empty name and a bad id', () => {
		expect(() => checkWorkspace({ ...logo, name: '  ' })).toThrow(/"name" is empty/);
		expect(() => checkWorkspace({ ...logo, id: 'logo' })).toThrow(/"id"/);
	});
});

describe('checkSession', () => {
	const SID = 's_0123456789ab';
	const sha = 'a'.repeat(64);
	const board = { id: sha, path: `refs/${sha}.png`, label: 'red-fox', role: 'style' as const, note: 'the brushwork' };
	const recipe = {
		id: 'rc_0123456789ab',
		version: 2,
		name: 'Mara',
		always: [{ aspect: 'subject' as const, detail: 'red hair' }],
		notes: 'Calm.',
		references: [{ ...board, id: 'b'.repeat(64), path: `refs/${'b'.repeat(64)}.jpg`, role: 'subject' as const }]
	};
	const session: Session = {
		...blankSession('default', SID, '2026-11-25T10:00:00.000Z', {
			title: 'Fox',
			named: true,
			working: { kind: 'image', result: 'r_0123456789abcdef' },
			references: [board],
			refsOff: ['b'.repeat(64)],
			recipes: [recipe],
			target: 'google/gemini-nano-banana-2.1',
			aspect: '16:9',
			resolution: '1K',
			cleanupModel: 'openai/gpt-6-luna',
			planModel: null,
			plan: {
				story: 'A long story',
				model: 'free/model',
				summary: 'A portrait',
				assumed: ['Black hair'],
				questions: [{ topic: 'moment', question: 'Which?', options: [{ label: 'A', detail: 'a' }, { label: 'B', detail: 'b' }], default: 1 }],
				answers: [{ choice: 0 }],
				prompt: 'A woman'
			},
			chat: [
				{
					kind: 'message',
					id: 'm_0123456789ab',
					at: '2026-11-25T10:01:00.000Z',
					text: 'A fox',
					cleanedBy: null,
					setup: { working: { kind: 'new-shot' }, keep: [], refIds: [sha], guide: null, recipes: [{ id: recipe.id, version: 2 }], model: 'google/gemini-nano-banana-2.1', settings: { resolution: '1K' } },
					result: 'r_0123456789abcdef',
					costUsd: 0.04,
					error: null
				},
				{ kind: 'marker', id: 'm_0123456789ac', at: '2026-11-25T10:02:00.000Z', marker: 'applied', result: null, recipe: { id: recipe.id, version: 2, name: 'Mara' } }
			]
		})
	};
	const check = (value: unknown) => checkSession(value, 'default', SID);
	const message = session.chat[0];
	const withMessage = (change: object) => ({ ...session, chat: [{ ...message, ...change }] });

	it('returns a valid session with exactly its fields', () => {
		expect(check(session)).toEqual(session);
		expect(check({ ...session, extra: 1 })).toEqual(session);
		const fresh = blankSession('default', SID, '2026-11-25T10:00:00.000Z');
		expect(check(fresh)).toEqual(fresh);
	});

	it('says a session with another format was made by another version of the app', () => {
		expect(() => check({ ...session, format: FORMATS.session + 1 })).toThrow(OTHER_VERSION);
		expect(() => check(without(session, 'format'))).toThrow(OTHER_VERSION);
	});

	it.each(['title', 'named', 'createdAt', 'updatedAt', 'trashedAt', 'working', 'references', 'refsOff', 'recipes', 'restyle', 'target', 'aspect', 'resolution', 'cleanupModel', 'planModel', 'plan', 'chat'])(
		'refuses a session without %s',
		(key) => {
			expect(() => check(without(session, key))).toThrow(new RegExp(`"${key}"`));
		}
	);

	it('refuses a session filed under another id or workspace', () => {
		expect(() => checkSession(session, 'default', 's_ffffffffffff')).toThrow(/does not match its file name/);
		expect(() => checkSession(session, 'ws_7f3a2c', SID)).toThrow(/different workspace/);
	});

	it('refuses a working image that is not a uid', () => {
		expect(() => check({ ...session, working: { kind: 'image', result: 'outputs/2026-11/fox.json' } })).toThrow(/"result"/);
		expect(() => check({ ...session, working: { kind: 'latest' } })).toThrow(/"working"/);
	});

	it('reads a restyle, and refuses one that breaks the rule', () => {
		expect(check({ ...session, restyle: recipe.id }).restyle).toBe(recipe.id);
		expect(() => check({ ...session, restyle: recipe.id, working: { kind: 'new-shot' } })).toThrow(/no image to restyle/);
		expect(() => check({ ...session, restyle: 'rc_ffffffffffff' })).toThrow(/not in the session/);
		expect(() => check({ ...session, restyle: 'mara' })).toThrow(/"restyle"/);
	});

	it('refuses refsOff naming a reference the session does not have', () => {
		expect(() => check({ ...session, refsOff: ['c'.repeat(64)] })).toThrow(/not in the session/);
	});

	it('refuses malformed references, recipes and plans', () => {
		const bad: Partial<Record<keyof Session, unknown>>[] = [
			{ references: [{ ...board, id: 'abc.png' }] },
			{ references: [{ ...board, path: `refs/${'c'.repeat(64)}.png` }] },
			{ references: [{ ...board, role: 'mood' }] },
			{ references: [board, board] },
			{ recipes: [{ ...recipe, version: 0 }] },
			{ recipes: [{ ...recipe, always: [{ aspect: 'mood', detail: '' }] }] },
			{ plan: { ...session.plan, answers: [] } },
			{ plan: { ...session.plan, answers: [{ pick: 1 }] } },
			{ plan: { ...session.plan, questions: [{ ...session.plan!.questions[0], topic: 'mood' }] } },
			{ plan: { ...session.plan, questions: [{ ...session.plan!.questions[0], default: 5 }] } },
			{ title: 'x'.repeat(101) },
			{ trashedAt: '' }
		];
		for (const change of bad) expect(() => check({ ...session, ...change }), JSON.stringify(change)).toThrow();
	});

	it('checks chat entries by their kind', () => {
		const bad = [
			{ kind: 'note' },
			{ id: 'message-1' },
			{ result: 'outputs/x.json' },
			{ costUsd: '0.04' },
			{ setup: { ...message, setup: undefined } },
			{ setup: { working: { kind: 'new-shot' }, keep: [], refIds: [], recipes: [], model: 'm' } }
		];
		for (const change of bad) expect(() => check(withMessage(change)), JSON.stringify(change)).toThrow();
		const marker = session.chat[1];
		expect(() => check({ ...session, chat: [{ ...marker, marker: 'jump' }] })).toThrow(/"marker"/);
		expect(() => check({ ...session, chat: [{ ...marker, recipe: { id: 'rc_x', version: 1, name: 'x' } }] })).toThrow(/"id"/);
		expect(() => check({ ...session, chat: [message, { ...marker, id: message.id }] })).toThrow(/same id/);
	});
});

describe('checkRecipe', () => {
	const ID = 'rc_0123456789ab';
	const mara = { id: 'b'.repeat(64), path: `refs/${'b'.repeat(64)}.png`, label: 'mara-face', role: 'subject' as const, note: '' };
	const content = {
		always: [{ aspect: 'subject' as const, detail: 'red hair, scar over the left brow' }],
		notes: 'Always barefoot.',
		references: [mara],
		starter: 'Mara at the market',
		defaults: { target: 'google/gemini-nano-banana-2.1', aspect: '2:3', resolution: '1K' }
	};
	const recipe = recipeFile('Mara', {
		id: ID,
		summary: 'A red-haired woman',
		version: 3,
		...content,
		history: [
			{ ...content, notes: '', version: 2, at: '2026-11-24T10:00:00.000Z' },
			{ ...content, always: [], version: 1, at: '2026-11-23T10:00:00.000Z' }
		],
		from: { workspace: 'default', session: 's_0123456789ab' }
	});

	it('returns a valid recipe with exactly its fields', () => {
		expect(checkRecipe(recipe, ID)).toEqual(recipe);
		expect(checkRecipe({ ...recipe, extra: 1, defaults: { ...recipe.defaults, extra: 1 } }, ID)).toEqual(recipe);
		expect(checkRecipe(recipeFile('Plain'), ID)).toEqual(recipeFile('Plain'));
	});

	it('says a recipe with another format was made by another version of the app', () => {
		expect(() => checkRecipe({ ...recipe, format: FORMATS.recipe + 1 }, ID)).toThrow(OTHER_VERSION);
	});

	it.each(['id', 'name', 'summary', 'createdAt', 'updatedAt', 'trashedAt', 'version', 'always', 'notes', 'references', 'starter', 'defaults', 'history', 'from'])('refuses a recipe without %s', (key) => {
		expect(() => checkRecipe(without(recipe, key), ID)).toThrow();
	});

	it('refuses malformed fields', () => {
		const bad: Record<string, unknown>[] = [
			{ id: 'rc_1' },
			{ name: '  ' },
			{ name: 'x'.repeat(61) },
			{ version: 0 },
			{ trashedAt: 'soon' },
			{ from: { workspace: 'default' } },
			{ from: { workspace: 'Logo', session: 's_0123456789ab' } },
			{ always: [{ aspect: 'mood', detail: 'x' }] },
			{ always: [{ aspect: 'subject', detail: 'a' }, { aspect: 'subject', detail: 'b' }] },
			{ always: [{ aspect: 'subject', detail: ' ' }] },
			{ references: [mara, mara] },
			{ references: [{ ...mara, path: 'refs/other.png' }] },
			{ defaults: { ...recipe.defaults, resolution: 2 } },
			{ history: [{ ...recipe.history[0], version: 3 }] },
			{ history: [recipe.history[1], recipe.history[0]] },
			{ history: [{ ...recipe.history[0], at: 'yesterday' }] },
			{ history: [{ ...recipe.history[0], always: [{ aspect: 'pose', detail: '' }] }] }
		];
		for (const change of bad) expect(() => checkRecipe({ ...recipe, ...change }, ID), JSON.stringify(change)).toThrow();
	});

	it('refuses a recipe filed under another id, and names the version of a bad earlier one', () => {
		expect(() => checkRecipe(recipe, 'rc_ffffffffffff')).toThrow(/does not match its file name/);
		expect(() => checkRecipe({ ...recipe, history: [{ ...recipe.history[0], references: [mara, mara] }] }, ID)).toThrow(/^version 2: /);
	});
});
