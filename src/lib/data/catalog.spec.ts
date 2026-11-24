import { describe, expect, it } from 'vitest';
import { toChatModels } from '#lib/data/catalog.ts';
import { cleanupChain } from '#lib/data/cleanup.ts';
import { CLEANUP_CHAIN } from '#lib/config.ts';

const listed = (over: Record<string, unknown>) => ({
	id: 'vendor/model',
	name: 'Vendor: Model',
	pricing: { prompt: '0.0000001', completion: '0.0000004' },
	architecture: { input_modalities: ['text', 'image'] },
	supported_parameters: ['structured_outputs', 'response_format'],
	...over
});

describe('toChatModels', () => {
	it('keeps models with structured output, marks free and image-reading ones, and keeps their parameters', () => {
		const params = ['structured_outputs', 'response_format'];
		expect(
			toChatModels([
				listed({}),
				listed({ id: 'vendor/free:free', pricing: { prompt: '0', completion: '0' } }),
				listed({ id: 'vendor/text-only', architecture: { input_modalities: ['text'] } }),
				listed({ id: 'vendor/no-schema', supported_parameters: ['tools'] }),
				listed({ id: 'openrouter/auto', pricing: { prompt: '-1', completion: '-1' } })
			])
		).toEqual([
			{ id: 'vendor/model', name: 'Vendor: Model', free: false, pricing: { prompt: 0.0000001, completion: 0.0000004 }, vision: true, params },
			{ id: 'vendor/free:free', name: 'Vendor: Model', free: true, pricing: { prompt: 0, completion: 0 }, vision: true, params },
			{ id: 'vendor/text-only', name: 'Vendor: Model', free: false, pricing: { prompt: 0.0000001, completion: 0.0000004 }, vision: false, params }
		]);
	});
});

describe('cleanupChain', () => {
	it('tries your choice first, then the free chain without repeating it', () => {
		expect(cleanupChain()).toEqual(CLEANUP_CHAIN);
		expect(cleanupChain('vendor/model')).toEqual(['vendor/model', ...CLEANUP_CHAIN]);
		expect(cleanupChain(CLEANUP_CHAIN[1])).toEqual([CLEANUP_CHAIN[1], CLEANUP_CHAIN[0], ...CLEANUP_CHAIN.slice(2)]);
	});
});
