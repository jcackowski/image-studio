import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GENERATION_CHAIN } from '#lib/config.ts';
import { FORMATS, type CatalogModel, type OutputSidecar } from '#lib/types.ts';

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

const UID = 'r_0123456789abcdef';
const saveOutputs = vi.fn(async (_images: unknown[], meta: Partial<OutputSidecar>, _raw: unknown[] = []) => ({
	...meta,
	id: 'outputs/2026-11/test.json',
	uid: UID,
	files: ['outputs/2026-11/test.png'],
	sha256: ['a'.repeat(64)],
	createdAt: '2026-11-23T00:00:00.000Z'
}));
/** Existing results, by uid; a refine looks its parent up here. */
const results = new Map<string, Pick<OutputSidecar, 'uid' | 'workspace' | 'shot'>>();
vi.mock('./library', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/data/library.ts')>();
	return {
		base64ToBytes: real.base64ToBytes,
		newShot: real.newShot,
		listAllResults: async () => [],
		findResult: async (uid: string) => results.get(uid) ?? null,
		refDataUrl: async () => 'data:image/png;base64,AA',
		saveOutputs: (images: unknown[], meta: Partial<OutputSidecar>, raw?: unknown[]) => saveOutputs(images, meta, raw)
	};
});
/** Each workspace's rules as its file holds them now. */
const RULES = new Map<string, string[]>();
vi.mock('./workspaces', () => ({
	requireWorkspace: async (id: string) => {
		if (!['default', 'ws_aaaaaa'].includes(id)) throw new Error(`There is no workspace with the id "${id}".`);
		return { id, name: id, description: '', rules: RULES.get(id) ?? [] };
	}
}));
/** The sessions that exist, as workspace/id. */
const SESSIONS = new Set(['default/s_000000000000', 'ws_aaaaaa/s_000000000001']);
vi.mock('./sessions', () => ({
	getSession: async (workspace: string, id: string) => {
		if (!SESSIONS.has(`${workspace}/${id}`)) throw new Error(`There is no session with the id "${id}" in this workspace.`);
		return { id, workspace };
	}
}));
const recordUsage = vi.fn(async (_entry: unknown) => {});
vi.mock('./usage', () => ({ recordUsage: (entry: unknown) => recordUsage(entry) }));

const { discardChosen, generate, preview, saveChosen } = await import('#lib/data/generate.ts');
const { OpenRouterError } = await import('#lib/data/openrouter.ts');

const ok = { data: [{ b64_json: 'AAAA', media_type: 'image/png' }], usage: { cost: 0.04, total_tokens: 1290 } };
const input = (first: string) => ({
	idea: 'fox',
	draft: { title: 'Fox', prompt: 'A fox.', references: [], suggested: {}, questions: [] },
	ui: {},
	refIds: [],
	lead: 0,
	cleanupModel: null,
	model: first,
	workspace: 'default',
	session: 's_000000000000'
});
const IN_A = { workspace: 'ws_aaaaaa', session: 's_000000000001' };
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
	results.clear();
	RULES.clear();
});

describe('generate: marked changes', () => {
	const areas = [[[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]] as [number, number][]];
	/** What the model returned in `ok`: base64 "AAAA". */
	const MODEL_IMAGE = new Uint8Array([0, 0, 0]);
	const PASTED = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
	const FITTED = new Uint8Array([1]);
	const DIFFS = new Uint8Array([2]);

	it("saves the pasted image as the result and the model's own image beside it", async () => {
		failFor([], transient);
		const paste = vi.fn(async () => ({ kind: 'areas' as const, bytes: PASTED }));
		const res = await generate({ ...input(GENERATION_CHAIN[0]), marked: { areas, notes: ['Make it red'], note: 'keep the style', paste } });
		expect(res.kind).toBe('done');
		expect(paste).toHaveBeenCalledWith(MODEL_IMAGE);
		const [images, meta, raw] = saveOutputs.mock.calls[0];
		expect(images).toEqual([{ bytes: PASTED, mediaType: 'image/png' }]);
		expect(raw).toEqual([{ bytes: MODEL_IMAGE, mediaType: 'image/png' }]);
		expect(meta.marked).toEqual({ areas, notes: ['Make it red'], note: 'keep the style', kept: 'areas' });
	});

	it("holds both ways of using an image that doesn't line up, saving and logging nothing", async () => {
		failFor([], transient);
		const paste = vi.fn(async () => ({ kind: 'misaligned' as const, pasted: PASTED, fitted: FITTED, differences: DIFFS }));
		const res = await generate({ ...input(GENERATION_CHAIN[0]), marked: { areas, notes: ['Make it red'], note: 'keep the style', paste } });
		expect(saveOutputs).not.toHaveBeenCalled();
		expect(recordUsage).not.toHaveBeenCalled();
		if (res.kind !== 'choose') throw new Error(`expected choose, got ${res.kind}`);
		const sent = { areas, notes: ['Make it red'], note: 'keep the style' };
		expect(res.pasted.images).toEqual([{ bytes: PASTED, mediaType: 'image/png' }]);
		expect(res.pasted.raw).toEqual([{ bytes: MODEL_IMAGE, mediaType: 'image/png' }]);
		expect(res.pasted.meta.marked).toEqual({ ...sent, kept: 'areas' });
		expect(res.whole.images).toEqual([{ bytes: MODEL_IMAGE, mediaType: 'image/png' }]);
		expect(res.whole.raw).toEqual([]);
		expect(res.whole.meta.marked).toEqual({ ...sent, kept: 'whole' });
		expect(res.pasted.meta.costUsd).toBe(0.04);
		expect(res.views).toEqual({ fitted: { bytes: FITTED, mediaType: 'image/png' }, differences: { bytes: DIFFS, mediaType: 'image/png' } });
	});

	it('saves the chosen way and logs its cost against the result', async () => {
		failFor([], transient);
		const paste = vi.fn(async () => ({ kind: 'misaligned' as const, pasted: PASTED, fitted: FITTED, differences: DIFFS }));
		const res = await generate({ ...input(GENERATION_CHAIN[0]), marked: { areas, notes: ['Make it red'], note: 'keep the style', paste } });
		if (res.kind !== 'choose') throw new Error(`expected choose, got ${res.kind}`);
		const saved = await saveChosen(res.whole);
		expect(saved.kind).toBe('done');
		const [images, meta, raw] = saveOutputs.mock.calls[0];
		expect(images).toEqual([{ bytes: MODEL_IMAGE, mediaType: 'image/png' }]);
		expect(raw).toEqual([]);
		expect(meta.marked?.kept).toBe('whole');
		expect(recordUsage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'image', costUsd: 0.04, resultId: UID, model: GENERATION_CHAIN[0] }));
	});

	it('logs the cost of a discarded image with no result', async () => {
		failFor([], transient);
		const paste = vi.fn(async () => ({ kind: 'misaligned' as const, pasted: PASTED, fitted: FITTED, differences: DIFFS }));
		const res = await generate({ ...input(GENERATION_CHAIN[0]), marked: { areas, notes: ['Make it red'], note: 'keep the style', paste } });
		if (res.kind !== 'choose') throw new Error(`expected choose, got ${res.kind}`);
		await discardChosen(res.pasted.meta);
		expect(saveOutputs).not.toHaveBeenCalled();
		expect(recordUsage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'image', costUsd: 0.04, resultId: null, session: 's_000000000000' }));
	});

	it("keeps the paid-for image as the model made it when pasting fails", async () => {
		failFor([], transient);
		const paste = vi.fn(async () => {
			throw new Error('Could not decode.');
		});
		const res = await generate({ ...input(GENERATION_CHAIN[0]), marked: { areas, notes: ['Make it red'], note: 'keep the style', paste } });
		expect(res.kind).toBe('done');
		expect(saveOutputs.mock.calls[0][0]).toEqual([{ bytes: MODEL_IMAGE, mediaType: 'image/png' }]);
		expect(saveOutputs.mock.calls[0][1].marked).toEqual({ areas, notes: ['Make it red'], note: 'keep the style', kept: 'whole' });
	});

	it('records no marked areas for any other message', async () => {
		failFor([], transient);
		await generate(input(GENERATION_CHAIN[0]));
		expect(saveOutputs.mock.calls[0][1].marked).toBeNull();
		expect(saveOutputs.mock.calls[0][2]).toEqual([]);
	});
});

describe('generate: workspaces', () => {
	it('saves the result and its usage line in the chosen workspace and session', async () => {
		failFor([], transient);
		await generate({ ...input(GENERATION_CHAIN[0]), ...IN_A });
		expect(saveOutputs.mock.calls[0][1]).toMatchObject(IN_A);
		expect(recordUsage.mock.calls[0][0]).toEqual({
			format: FORMATS.usage,
			at: '2026-11-23T00:00:00.000Z',
			kind: 'image',
			model: GENERATION_CHAIN[0],
			costUsd: 0.04,
			tokens: 1290,
			workspace: 'ws_aaaaaa',
			session: 's_000000000001',
			resultId: UID,
			parentId: null,
			title: 'Fox'
		});
	});

	it("puts a refined result in its parent's workspace and shot", async () => {
		failFor([], transient);
		results.set('r_000000000000aaaa', { uid: 'r_000000000000aaaa', workspace: 'ws_aaaaaa', shot: 'sh_00000000000a' });
		await generate({ ...input(GENERATION_CHAIN[0]), ...IN_A, workspace: 'default', parentId: 'r_000000000000aaaa' });
		expect(saveOutputs.mock.calls[0][1]).toMatchObject({ workspace: 'ws_aaaaaa', parentId: 'r_000000000000aaaa', shot: 'sh_00000000000a' });
	});

	it('starts a new shot when there is no parent, or the parent is gone', async () => {
		failFor([], transient);
		await generate(input(GENERATION_CHAIN[0]));
		await generate({ ...input(GENERATION_CHAIN[0]), parentId: 'r_00000000000000ff' });
		const [first, second] = saveOutputs.mock.calls.map((c) => c[1]);
		expect(first.shot).toMatch(/^sh_[a-f0-9]{12}$/);
		expect(second.shot).toMatch(/^sh_[a-f0-9]{12}$/);
		expect(second.shot).not.toBe(first.shot);
		expect([first.parentId, second.parentId]).toEqual([null, null]);
	});

	it('stores what was kept and which recipes were on, empty when not given', async () => {
		failFor([], transient);
		const keep = [{ aspect: 'style' as const, from: { kind: 'recipe' as const, id: 'rc_0123456789ab' } }];
		const recipes = [{ id: 'rc_0123456789ab', version: 3 }];
		await generate({ ...input(GENERATION_CHAIN[0]), keep, recipes });
		await generate(input(GENERATION_CHAIN[0]));
		expect(saveOutputs.mock.calls[0][1]).toMatchObject({ format: FORMATS.record, keep, recipes, marked: null, trashedAt: null, trashedWithWorkspace: false, trashedWithSession: false });
		expect(saveOutputs.mock.calls[1][1]).toMatchObject({ keep: [], recipes: [] });
	});

	it("sends the workspace's rules as they are when the message is sent, and saves the prompt with them", async () => {
		failFor([], transient);
		const sentPrompt = (i: number) => (request.mock.calls[i][1] as { body: { prompt: string } }).body.prompt;
		await generate(input(GENERATION_CHAIN[0]));
		expect(sentPrompt(0)).toBe('A fox.');
		RULES.set('default', ['No text']);
		await generate(input(GENERATION_CHAIN[0]));
		expect(sentPrompt(1)).toBe('A fox.\n\nRules for every image in this workspace:\n- No text');
		expect(saveOutputs.mock.calls[1][1].prompt).toBe(sentPrompt(1));
		const shown = await preview({ ...input(GENERATION_CHAIN[0]) });
		expect(shown.prompt).toBe(sentPrompt(1));
	});

	it("refines with the rules of the parent's workspace", async () => {
		failFor([], transient);
		RULES.set('ws_aaaaaa', ['Flat colours']);
		results.set('r_000000000000aaaa', { uid: 'r_000000000000aaaa', workspace: 'ws_aaaaaa', shot: 'sh_00000000000a' });
		const refine = { ...input(GENERATION_CHAIN[0]), ...IN_A, workspace: 'default', parentId: 'r_000000000000aaaa' };
		await generate(refine);
		expect((request.mock.calls[0][1] as { body: { prompt: string } }).body.prompt).toContain('- Flat colours');
		expect((await preview(refine)).prompt).toContain('- Flat colours');
	});

	it('refuses a session from another workspace before anything is sent', async () => {
		failFor([], transient);
		await expect(generate({ ...input(GENERATION_CHAIN[0]), session: 's_000000000001' })).rejects.toThrow(/no session/);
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
		expect(recordUsage.mock.calls[0][0]).toMatchObject({ format: FORMATS.usage, session: 's_000000000000', kind: 'image', model: GENERATION_CHAIN[0], costUsd: 0.04, title: 'Fox', workspace: 'default', resultId: null });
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
