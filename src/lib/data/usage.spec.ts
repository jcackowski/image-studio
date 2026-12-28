import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GENERATION_CHAIN } from '#lib/config.ts';
import { FORMATS, type CatalogModel } from '#lib/types.ts';
import { folder, setApiKey } from '#lib/data/context.ts';
import { createSession } from '#lib/data/sessions.ts';
import { memoryLibrary } from '#lib/data/test-library.ts';

// Only the network is replaced; the library and usage log run against an in-memory folder.
vi.mock('./openrouter', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/data/openrouter.ts')>();
	return {
		...real,
		openrouter: async () => ({
			data: [{ b64_json: 'iVBORw0KGgo=', media_type: 'image/png' }],
			usage: { cost: 0.04, total_tokens: 1290 }
		})
	};
});
const model = (id: string): CatalogModel => ({
	id,
	name: id,
	supported_parameters: { input_references: { type: 'range', min: 0, max: 14 } }
});
vi.mock('./catalog', () => ({
	getCatalog: async () => GENERATION_CHAIN.map(model),
	getPrices: async () => ({})
}));

const { generate } = await import('#lib/data/generate.ts');
const { readUsage, recordUsage, sessionSpend } = await import('#lib/data/usage.ts');
const { usageLine } = await import('#lib/data/test-library.ts');

let input: Parameters<typeof generate>[0];

beforeEach(async () => {
	memoryLibrary();
	setApiKey('test-key');
	const session = await createSession('default');
	input = {
		idea: 'fox',
		draft: { title: 'Fox', prompt: 'A fox.', references: [], suggested: {}, questions: [] },
		ui: {},
		refIds: [],
		lead: 0,
		cleanupModel: null,
		model: GENERATION_CHAIN[0],
		workspace: 'default',
		session: session.id
	};
});

describe('usage log and generate', () => {
	it('logs the first image in a new library once', async () => {
		const r = await generate(input);
		expect(r.kind).toBe('done');
		const images = (await readUsage()).filter((e) => e.kind === 'image');
		expect(images).toHaveLength(1);
		if (r.kind !== 'done') return;
		expect(images[0]).toMatchObject({ format: FORMATS.usage, session: r.sidecar.session, resultId: r.sidecar.uid, workspace: 'default', parentId: null, title: 'Fox' });
	});

	it('links a refined image to its parent and its shot', async () => {
		const first = await generate(input);
		if (first.kind !== 'done') throw new Error(first.kind);
		const second = await generate({ ...input, parentId: first.sidecar.uid });
		if (second.kind !== 'done') throw new Error(second.kind);
		expect(second.sidecar).toMatchObject({ parentId: first.sidecar.uid, shot: first.sidecar.shot });
		expect((await readUsage()).map((e) => e.parentId)).toEqual([null, first.sidecar.uid]);
	});

	it('logs each later image once', async () => {
		await generate(input);
		await generate(input);
		const ids = (await readUsage()).filter((e) => e.kind === 'image').map((e) => e.resultId);
		expect(ids).toHaveLength(2);
		expect(new Set(ids).size).toBe(2);
	});
});

describe('readUsage', () => {
	it('skips a line of a kind the app no longer has, and keeps the rest', async () => {
		const line = usageLine({ costUsd: 0.002 });
		await folder().write('usage/usage.jsonl', [JSON.stringify({ ...line, kind: 'plan' }), JSON.stringify(line)].join('\n'));
		expect(await readUsage()).toEqual([line]);
	});
});

describe('sessionSpend', () => {
	it("adds up every call logged for a session, deleted images and helper calls alike, and counts unpriced ones", async () => {
		const r = await generate(input);
		if (r.kind !== 'done') throw new Error('no image');
		await recordUsage(usageLine({ kind: 'cleanup', costUsd: 0.002, session: input.session, workspace: 'default' }));
		await recordUsage(usageLine({ kind: 'naming', costUsd: null, session: input.session, workspace: 'default' }));
		await recordUsage(usageLine({ kind: 'image', costUsd: 0.05, session: 's_ffffffffffff', workspace: 'default' }));
		const spend = await sessionSpend(input.session);
		expect(spend.calls).toBe(3);
		expect(spend.usd).toBeCloseTo(0.042, 6);
		expect(spend.unpriced).toBe(1);
		expect(await sessionSpend('s_000000000009')).toEqual({ usd: 0, calls: 0, unpriced: 0 });
	});
});
