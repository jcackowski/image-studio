import { describe, expect, it } from 'vitest';
import type { OutputSidecar } from '#lib/types.ts';
import { DEFAULT_WORKSPACE_FILE, resultMeta, usageLine } from '#lib/data/test-library.ts';
import { checkRecord, checkUsageLine, checkWorkspace } from '#lib/data/validate.ts';

const PATH = 'outputs/2026-11/fox-20261123-120000.json';
const record: OutputSidecar = {
	...resultMeta('Fox', { keep: [{ aspect: 'subject', from: { kind: 'image' } }], recipes: [{ id: 'rc_0123456789ab', version: 1 }], settings: { resolution: '1K' } }),
	id: PATH,
	uid: 'r_0123456789abcdef',
	createdAt: '2026-11-23T12:00:00.000Z',
	files: ['outputs/2026-11/fox-20261123-120000.png'],
	sha256: ['a'.repeat(64)]
};
const without = (value: object, key: string) => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));
const OTHER_VERSION = /another version of the app/;

describe('checkRecord', () => {
	it('returns a valid record with exactly its fields, its id taken from where the file is', () => {
		expect(checkRecord(record, PATH)).toEqual(record);
		expect(checkRecord({ ...without(record, 'id'), extra: true }, PATH)).toEqual(record);
		expect(checkRecord({ ...record, id: 'outputs/elsewhere.json' }, 'outputs/2026-12/moved.json').id).toBe('outputs/2026-12/moved.json');
	});

	it('says a record with another format was made by another version of the app', () => {
		expect(() => checkRecord({ ...record, format: 2 }, PATH)).toThrow(OTHER_VERSION);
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

	it('returns a valid line with exactly its fields', () => {
		expect(checkUsageLine(image)).toEqual(image);
		expect(checkUsageLine({ ...usageLine(), extra: 1 })).toEqual(usageLine());
	});

	it('says a line with another format was made by another version of the app', () => {
		expect(() => checkUsageLine({ ...image, format: 2 })).toThrow(OTHER_VERSION);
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
	const logo = { ...DEFAULT_WORKSPACE_FILE, id: 'ws_7f3a2c', name: 'Logo', sourceDir: 'source/Logo', cleanupModel: 'openai/gpt-6-luna' };

	it('returns a valid workspace with exactly its fields', () => {
		expect(checkWorkspace(DEFAULT_WORKSPACE_FILE)).toEqual(DEFAULT_WORKSPACE_FILE);
		expect(checkWorkspace({ ...logo, extra: 1 })).toEqual(logo);
	});

	it('says a workspace with another format was made by another version of the app', () => {
		expect(() => checkWorkspace({ ...logo, format: 2 })).toThrow(OTHER_VERSION);
	});

	it.each(['id', 'name', 'createdAt', 'trashedAt', 'sourceDir', 'cleanupModel'])('refuses a workspace without %s', (key) => {
		expect(() => checkWorkspace(without(logo, key))).toThrow(new RegExp(`"${key}"`));
	});

	it('refuses an empty name, a bad id, and a source folder outside source/', () => {
		expect(() => checkWorkspace({ ...logo, name: '  ' })).toThrow(/"name" is empty/);
		expect(() => checkWorkspace({ ...logo, id: 'logo' })).toThrow(/"id"/);
		expect(() => checkWorkspace({ ...logo, sourceDir: 'refs' })).toThrow(/outside source/);
		expect(() => checkWorkspace({ ...logo, sourceDir: 'source/a/b' })).toThrow(/outside source/);
		expect(() => checkWorkspace({ ...logo, sourceDir: 'source/../x' })).toThrow(/"sourceDir"/);
	});
});
