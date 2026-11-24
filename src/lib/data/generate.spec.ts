import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GENERATION_CHAIN } from '#lib/config.ts';
import type { CatalogModel, OutputSidecar } from '#lib/types.ts';

// Everything that would touch the network or disk is replaced, so no test can spend money.
vi.mock('./context', () => ({ apiKey: () => 'test-key', onFolderChange: () => {} }));

const request = vi.fn();
vi.mock('./openrouter', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/data/openrouter.ts')>();
	return { ...real, openrouter: (path: string, opts: { body?: { model: string } }) => request(path, opts) };
});

const model = (id: string): CatalogModel => ({
	id,
	name: id,
	supported_parameters: { input_references: { type: 'range', min: 0, max: 14 } }
});
const OTHER = 'black-forest-labs/flux-3-image';
vi.mock('./catalog', () => ({
	getCatalog: async () => [...GENERATION_CHAIN, OTHER].map(model),
	getPrices: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { kind: 'per-image', usd: 0.04 }]))
}));

const saveOutputs = vi.fn(async (_images: unknown[], meta: Partial<OutputSidecar>) => ({
	...meta,
	id: 'outputs/2026-11/test.json',
	files: ['outputs/2026-11/test.png'],
	createdAt: '2026-11-23T00:00:00.000Z'
}));
/** The workspace of each existing result, by uid; a refine looks its parent up here. */
const resultWorkspaces = new Map<string, string>();
vi.mock('./library', async (importOriginal) => ({
	base64ToBytes: (await importOriginal<typeof import('#lib/data/library.ts')>()).base64ToBytes,
	listAllResults: async () => [],
	workspaceOfResult: async (key: string) => resultWorkspaces.get(key) ?? null,
	refDataUrl: async () => 'data:image/png;base64,AA',
	saveOutputs: (images: unknown[], meta: Partial<OutputSidecar>) => saveOutputs(images, meta)
}));
vi.mock('./workspaces', () => ({
	requireWorkspace: async (id: string) => {
		if (!['default', 'ws_aaaaaa'].includes(id)) throw new Error(`There is no workspace with the id "${id}".`);
		return { id, name: id, sourceDir: 'source' };
	}
}));
vi.mock('./sessions', () => ({
	getSession: async (workspace: string, id: string) => {
		if (workspace !== 'ws_aaaaaa' || id !== 's_000000000001') throw new Error(`There is no session with the id "${id}" in this workspace.`);
		return { id, workspace };
	}
}));
const recordUsage = vi.fn(async (_entry: unknown) => {});
vi.mock('./usage', () => ({ prepareUsageLog: async () => {}, recordUsage: (entry: unknown) => recordUsage(entry) }));

const { generate } = await import('#lib/data/generate.ts');
const { OpenRouterError } = await import('#lib/data/openrouter.ts');

const ok = { data: [{ b64_json: 'AAAA', media_type: 'image/png' }], usage: { cost: 0.04, total_tokens: 1290 } };
const input = (first: string) => ({
	idea: 'fox',
	draft: { title: 'Fox', prompt: 'A fox.', references: [], suggested: {}, questions: [] },
	ui: {},
	refIds: [],
	cleanupModel: null,
	model: first,
	workspace: 'default'
});
/** Fails the listed models with the given error and succeeds for the rest. */
function failFor(models: string[], err: () => Error) {
	request.mockImplementation(async (_path: string, opts: { body: { model: string } }) => {
		if (models.includes(opts.body.model)) throw err();
		return ok;
	});
}
const tried = () => request.mock.calls.map((c) => (c[1] as { body: { model: string } }).body.model);
const transient = () => new OpenRouterError(503, 'transient', 'Unavailable.');

beforeEach(() => {
	request.mockReset();
	saveOutputs.mockClear();
	recordUsage.mockClear();
	resultWorkspaces.clear();
});

describe('generate: workspaces', () => {
	it('saves the result and its usage line in the chosen workspace', async () => {
		failFor([], transient);
		await generate({ ...input(GENERATION_CHAIN[0]), workspace: 'ws_aaaaaa' });
		expect(saveOutputs.mock.calls[0][1].workspace).toBe('ws_aaaaaa');
		expect(recordUsage.mock.calls[0][0]).toMatchObject({ workspace: 'ws_aaaaaa' });
	});

	it("puts a refined result in its parent's workspace", async () => {
		failFor([], transient);
		resultWorkspaces.set('r_parent', 'ws_aaaaaa');
		await generate({ ...input(GENERATION_CHAIN[0]), workspace: 'default', parentId: 'r_parent' });
		expect(saveOutputs.mock.calls[0][1]).toMatchObject({ workspace: 'ws_aaaaaa', parentId: 'r_parent' });
	});

	it('records the session on the result', async () => {
		failFor([], transient);
		await generate({ ...input(GENERATION_CHAIN[0]), workspace: 'ws_aaaaaa', session: 's_000000000001' });
		expect(saveOutputs.mock.calls[0][1]).toMatchObject({ workspace: 'ws_aaaaaa', session: 's_000000000001' });
	});

	it('leaves the session out when there is none', async () => {
		failFor([], transient);
		await generate(input(GENERATION_CHAIN[0]));
		expect(saveOutputs.mock.calls[0][1]).not.toHaveProperty('session');
	});

	it('refuses a session from another workspace before anything is sent', async () => {
		failFor([], transient);
		await expect(generate({ ...input(GENERATION_CHAIN[0]), workspace: 'default', session: 's_000000000001' })).rejects.toThrow(/no session/);
		expect(request).not.toHaveBeenCalled();
	});

	it('refuses an unknown workspace before anything is sent', async () => {
		failFor([], transient);
		await expect(generate({ ...input(GENERATION_CHAIN[0]), workspace: 'ws_ffffff' })).rejects.toThrow(/no workspace/);
		expect(request).not.toHaveBeenCalled();
		expect(saveOutputs).not.toHaveBeenCalled();
	});
});

describe('generate: a billed image that cannot be saved', () => {
	it('logs the spend, says it was billed, hands back the image, and tries no other model', async () => {
		failFor([], transient);
		saveOutputs.mockRejectedValueOnce(new Error('disk full'));
		const res = await generate(input(GENERATION_CHAIN[0]));
		expect(res.kind).toBe('unsaved');
		if (res.kind !== 'unsaved') return;
		expect(res.message).toMatch(/billed \$0\.0400.*could not be saved.*disk full/);
		expect(res.unsaved.images).toHaveLength(1);
		expect(res.unsaved.meta).toMatchObject({ model: GENERATION_CHAIN[0], costUsd: 0.04, title: 'Fox' });
		expect(tried()).toEqual([GENERATION_CHAIN[0]]);
		expect(recordUsage).toHaveBeenCalledTimes(1);
		expect(recordUsage.mock.calls[0][0]).toMatchObject({ kind: 'image', model: GENERATION_CHAIN[0], costUsd: 0.04, title: 'Fox' });
	});
});

describe('generate: fallback down the chain', () => {
	it('moves to the next model after a transient failure and saves that model as the result', async () => {
		failFor([GENERATION_CHAIN[0]], transient);
		const res = await generate(input(GENERATION_CHAIN[0]));
		expect(res.kind).toBe('done');
		expect(tried()).toEqual(GENERATION_CHAIN.slice(0, 2));
		expect(res.attempts).toEqual([{ model: GENERATION_CHAIN[0], error: 'Unavailable.' }]);
		expect(saveOutputs).toHaveBeenCalledTimes(1);
		expect(saveOutputs.mock.calls[0][1].model).toBe(GENERATION_CHAIN[1]);
	});

	it('stops at a terminal error without trying other models', async () => {
		failFor([GENERATION_CHAIN[0]], () => new OpenRouterError(402, 'terminal', 'Out of credits.'));
		const res = await generate(input(GENERATION_CHAIN[0]));
		expect(res).toMatchObject({ kind: 'error', message: 'Out of credits.' });
		expect(tried()).toEqual([GENERATION_CHAIN[0]]);
		expect(saveOutputs).not.toHaveBeenCalled();
	});

	it('offers other models, and nothing else is sent, when the whole chain fails', async () => {
		failFor(GENERATION_CHAIN, transient);
		const res = await generate(input(GENERATION_CHAIN[0]));
		expect(tried()).toEqual(GENERATION_CHAIN);
		expect(res.kind).toBe('fallback');
		if (res.kind !== 'fallback') return;
		expect(res.options.map((o) => o.id)).toEqual([OTHER]);
		expect(res.attempts).toHaveLength(GENERATION_CHAIN.length);
	});

	it('starts partway down the chain when a later chain model is chosen', async () => {
		failFor([GENERATION_CHAIN[2]], transient);
		await generate(input(GENERATION_CHAIN[2]));
		expect(tried()).toEqual(GENERATION_CHAIN.slice(2, 4));
	});

	it('tries a model outside the chain on its own, with no fallback offer', async () => {
		failFor([OTHER], transient);
		const res = await generate(input(OTHER));
		expect(tried()).toEqual([OTHER]);
		expect(res).toMatchObject({ kind: 'error', message: 'That model failed too.' });
	});
});
