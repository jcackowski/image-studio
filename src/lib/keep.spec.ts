import { describe, expect, it } from 'vitest';
import { recipeKeep } from '#lib/keep.ts';
import type { KeepItem } from '#lib/types.ts';

const recipe = (id: string, ...always: KeepItem[]) => ({ id, always });
const line = (aspect: KeepItem['aspect'], detail = `${aspect} line`): KeepItem => ({ aspect, detail });

describe('recipeKeep', () => {
	it("keeps each aspect a recipe's Always lines cover, in aspect order", () => {
		expect(recipeKeep([recipe('rc_000000000001', line('style'), line('subject'))])).toEqual([
			{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_000000000001' } },
			{ aspect: 'style', from: { kind: 'recipe', id: 'rc_000000000001' } }
		]);
	});

	it('keeps subject from every recipe that covers it, in recipe order, and any other aspect from the last', () => {
		const a = recipe('rc_000000000001', line('subject'), line('style'));
		const b = recipe('rc_000000000002', line('subject'), line('style'));
		expect(recipeKeep([a, b])).toEqual([
			{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_000000000001' } },
			{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_000000000002' } },
			{ aspect: 'style', from: { kind: 'recipe', id: 'rc_000000000002' } }
		]);
	});

	it('leaves out lines without a description, and is empty without recipes', () => {
		expect(recipeKeep([recipe('rc_000000000001', line('subject', '  '))])).toEqual([]);
		expect(recipeKeep([])).toEqual([]);
	});
});
