import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GENERATION_CHAIN } from '#lib/config.ts';
import type { CatalogModel } from '#lib/types.ts';
import { setApiKey, useFolder } from '#lib/data/context.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';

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
const { readUsage } = await import('#lib/data/usage.ts');

const input = {
	idea: 'fox',
	draft: { title: 'Fox', prompt: 'A fox.', references: [], suggested: {}, questions: [] },
	ui: {},
	refIds: [],
	cleanupModel: null,
	model: GENERATION_CHAIN[0],
	workspace: 'default'
};

beforeEach(() => {
	useFolder(memoryFolder());
	setApiKey('test-key');
});

describe('usage log and generate', () => {
	it('logs the first image in a new library once', async () => {
		const r = await generate(input);
		expect(r.kind).toBe('done');
		const images = (await readUsage()).filter((e) => e.kind === 'image');
		expect(images).toHaveLength(1);
	});

	it('logs each later image once', async () => {
		await generate(input);
		await generate(input);
		const ids = (await readUsage()).filter((e) => e.kind === 'image').map((e) => e.resultId);
		expect(ids).toHaveLength(2);
		expect(new Set(ids).size).toBe(2);
	});
});
