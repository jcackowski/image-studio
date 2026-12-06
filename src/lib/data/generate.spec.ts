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

const { discardHeld, generate, preview } = await import('#lib/data/generate.ts');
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
	const areas = [
		[[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]],
		[[0.8, 0.8], [0.9, 0.8], [0.9, 0.9]],
		[[0.85, 0.1], [0.9, 0.1], [0.9, 0.15]]
	] as [number, number][][];
	/** What the model returned in `ok`: base64 "AAAA". */
	const MODEL_IMAGE = new Uint8Array([0, 0, 0]);
	const PASTED = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
	const crop = (i: number) => ({
		areas: [i],
		box: { x: i * 400, y: i * 200, w: 300, h: 300 },
		share: { x: i * 0.3, y: i * 0.25, w: 0.2, h: 0.3 },
		aspect: '1:1',
		resolution: '1K',
		prompt: `Change area ${i + 1}.`
	});
	const sent = { areas: areas.slice(0, 2), notes: ['Make it red', 'Make it blue'], note: '' };

	/**
	 * A paster that logs each cut and paste in order. `fits` says whether a crop's answer lines up; one that throws
	 * makes the paste fail.
	 */
	function fakePaster(fits: (i: number) => boolean = () => true) {
		const log: string[] = [];
		let pastes = 0;
		const paster = {
			cut: vi.fn(async (i: number) => {
				log.push(`cut ${i}`);
				return { image: `data:image/png;base64,CROP${i}`, guide: `data:image/png;base64,GUIDE${i}` };
			}),
			paste: vi.fn(async (i: number) => {
				log.push(`paste ${i}`);
				const ok = fits(i);
				if (ok) pastes++;
				return ok;
			}),
			result: vi.fn(async () => (pastes ? PASTED : null))
		};
		return { paster, log };
	}

	/** A marked send of `count` areas in `chains`, with the image worked on and its whole guide as its first two references. */
	const marked = (paster: ReturnType<typeof fakePaster>['paster'], chains: number[][] = [[0], [1]], count = 2) => ({
		...input(GENERATION_CHAIN[0]),
		refIds: ['w', 'g'],
		lead: 2,
		marked: {
			...sent,
			areas: areas.slice(0, count),
			notes: ['Make it red', 'Make it blue', 'Make it green'].slice(0, count),
			crops: Array.from({ length: count }, (_, i) => crop(i)),
			chains,
			paster
		}
	});
	/** The request sent for each crop's prompt. */
	const bodyFor = (prompt: string) =>
		request.mock.calls.map((c) => (c[1] as { body: { prompt: string; input_references?: { image_url: { url: string } }[] } }).body).find((b) => b.prompt.startsWith(prompt))!;

	it('sends every crop with its own crop and guide, and saves one result with each crop and one usage line per request', async () => {
		failFor([], transient);
		const { paster } = fakePaster();
		const res = await generate(marked(paster));
		expect(res.kind).toBe('done');
		expect(request).toHaveBeenCalledTimes(2);
		expect(bodyFor('Change area 2.').input_references?.map((r) => r.image_url.url)).toEqual(['data:image/png;base64,CROP1', 'data:image/png;base64,GUIDE1']);
		expect(paster.paste).toHaveBeenCalledWith(0, MODEL_IMAGE);
		expect(paster.paste).toHaveBeenCalledWith(1, MODEL_IMAGE);
		const [images, meta, raw] = saveOutputs.mock.calls[0];
		expect(images).toEqual([{ bytes: PASTED, mediaType: 'image/png' }]);
		expect(raw).toEqual([
			{ bytes: MODEL_IMAGE, mediaType: 'image/png' },
			{ bytes: MODEL_IMAGE, mediaType: 'image/png' }
		]);
		expect(meta.marked).toEqual({
			...sent,
			kept: 'areas',
			crops: [0, 1].map((i) => ({ areas: [i], box: crop(i).share, model: GENERATION_CHAIN[0], settings: {}, costUsd: 0.04 }))
		});
		expect(meta.costUsd).toBeCloseTo(0.08);
		expect(meta.prompt).toMatch(/^Change area 1\.[\s\S]*\n\nChange area 2\./);
		expect(recordUsage).toHaveBeenCalledTimes(2);
		expect(recordUsage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'image', costUsd: 0.04, resultId: UID }));
		if (res.kind === 'done') expect(res.missed).toEqual({ areas: [], held: [] });
	});

	it("cuts a chain's next crop only after the one before it is pasted, while other chains start at once", async () => {
		failFor([], transient);
		const { paster, log } = fakePaster();
		await generate(marked(paster, [[0, 1], [2]], 3));
		expect(log.indexOf('cut 1')).toBeGreaterThan(log.indexOf('paste 0'));
		expect(log.indexOf('cut 2')).toBeLessThan(log.indexOf('paste 0'));
		expect(saveOutputs.mock.calls[0][1].marked?.crops.map((c) => c.areas)).toEqual([[0], [1], [2]]);
	});

	it("goes on down a chain from the image as it is when a crop's answer doesn't line up", async () => {
		failFor([], transient);
		const { paster, log } = fakePaster((i) => i !== 0);
		const res = await generate(marked(paster, [[0, 1]]));
		expect(log).toEqual(['cut 0', 'paste 0', 'cut 1', 'paste 1']);
		if (res.kind !== 'done') throw new Error(`expected done, got ${res.kind}`);
		expect(res.missed.areas).toEqual([{ areas: [0], reason: "the model's image didn't line up with it" }]);
		expect(saveOutputs.mock.calls[0][1].marked?.crops.map((c) => c.areas)).toEqual([[1]]);
	});

	it("keeps the image worked on's settings on the result, since only its areas changed", async () => {
		failFor([], transient);
		const parent = 'r_00000000000000aa';
		results.set(parent, { uid: parent, workspace: 'default', shot: 'sh_000000000001', settings: { aspect_ratio: '16:9', resolution: '1K' } } as unknown as OutputSidecar);
		await generate({ ...marked(fakePaster().paster), parentId: parent });
		expect(saveOutputs.mock.calls[0][1].settings).toEqual({ aspect_ratio: '16:9', resolution: '1K' });
	});

	it('saves the areas that worked and returns the ones whose requests failed, logging only what was paid', async () => {
		request.mockImplementation(async (_path: string, opts: { body: { prompt: string } }) => {
			if (opts.body.prompt.startsWith('Change area 2.')) throw new OpenRouterError(400, 'terminal', 'Blocked by moderation.');
			return ok;
		});
		const { paster } = fakePaster();
		const res = await generate(marked(paster));
		expect(paster.paste).toHaveBeenCalledTimes(1);
		if (res.kind !== 'done') throw new Error(`expected done, got ${res.kind}`);
		expect(res.missed.areas).toEqual([{ areas: [1], reason: 'Blocked by moderation.' }]);
		expect(saveOutputs.mock.calls[0][1].marked?.crops.map((c) => c.areas)).toEqual([[0]]);
		expect(recordUsage).toHaveBeenCalledTimes(1);
	});

	it("holds an answer that doesn't line up with its crop, logging its cost only when it is discarded", async () => {
		failFor([], transient);
		const res = await generate(marked(fakePaster((i) => i === 0).paster));
		if (res.kind !== 'done') throw new Error(`expected done, got ${res.kind}`);
		expect(res.missed.areas).toEqual([{ areas: [1], reason: "the model's image didn't line up with it" }]);
		expect(res.missed.held).toHaveLength(1);
		expect(res.missed.held[0].images).toEqual([{ bytes: MODEL_IMAGE, mediaType: 'image/png' }]);
		expect(recordUsage).toHaveBeenCalledTimes(1);
		await discardHeld(res.missed.held[0].meta);
		expect(recordUsage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'image', costUsd: 0.04, resultId: null, session: 's_000000000000' }));
	});

	it('saves and logs nothing when no answer lines up, holding them all', async () => {
		failFor([], transient);
		const res = await generate(marked(fakePaster(() => false).paster));
		expect(saveOutputs).not.toHaveBeenCalled();
		expect(recordUsage).not.toHaveBeenCalled();
		if (res.kind !== 'notPasted') throw new Error(`expected notPasted, got ${res.kind}`);
		expect(res.missed.held).toHaveLength(2);
	});

	it('holds every answer, so the image worked on is never replaced, when pasting fails', async () => {
		failFor([], transient);
		const { paster } = fakePaster((i) => {
			if (i === 1) throw new Error('Could not decode.');
			return true;
		});
		const res = await generate(marked(paster, [[0, 1]]));
		expect(saveOutputs).not.toHaveBeenCalled();
		if (res.kind !== 'notPasted') throw new Error(`expected notPasted, got ${res.kind}`);
		expect(res.missed.held).toHaveLength(2);
		expect(res.attempts.at(-1)?.error).toContain('Could not decode.');
	});

	it("holds the answers already paid for when a later crop can't be cut, and sends nothing more", async () => {
		failFor([], transient);
		const { paster } = fakePaster(() => false);
		paster.cut.mockImplementation(async (i: number) => {
			if (i === 1) throw new Error('Could not cut the marked area out.');
			return { image: `data:image/png;base64,CROP${i}`, guide: `data:image/png;base64,GUIDE${i}` };
		});
		const res = await generate(marked(paster, [[0, 1]]));
		expect(request).toHaveBeenCalledTimes(1);
		if (res.kind !== 'notPasted') throw new Error(`expected notPasted, got ${res.kind}`);
		expect(res.missed.held).toHaveLength(1);
		expect(res.missed.areas).toContainEqual({ areas: [1], reason: "its crop couldn't be cut: Could not cut the marked area out." });
	});

	it('sends no more crops once pasting fails, holding what was paid for', async () => {
		failFor([], transient);
		const { paster } = fakePaster((i) => {
			if (i === 0) throw new Error('Could not decode.');
			return true;
		});
		const res = await generate(marked(paster, [[0, 1]]));
		expect(request).toHaveBeenCalledTimes(1);
		if (res.kind !== 'notPasted') throw new Error(`expected notPasted, got ${res.kind}`);
		expect(res.missed.held).toHaveLength(1);
		expect(res.missed.areas).toContainEqual({ areas: [1], reason: "it wasn't sent: the answers couldn't be pasted: Could not decode." });
	});

	it('offers other models when every crop ran out of models', async () => {
		failFor(GENERATION_CHAIN, transient);
		const res = await generate(marked(fakePaster().paster));
		expect(res.kind).toBe('fallback');
		expect(saveOutputs).not.toHaveBeenCalled();
	});

	it('records no marked areas for any other message', async () => {
		failFor([], transient);
		await generate(input(GENERATION_CHAIN[0]));
		expect(saveOutputs.mock.calls[0][1].marked).toBeNull();
		expect(saveOutputs.mock.calls[0][2]).toEqual([]);
	});

	it('estimates one image per crop', async () => {
		const shown = await preview(input(GENERATION_CHAIN[0]), [{ resolution: '1K' }, { resolution: '1K' }, { resolution: null }]);
		expect(shown.estimate).toEqual({ usd: expect.closeTo(0.12), basis: 'listed per-image price', images: 3 });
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
