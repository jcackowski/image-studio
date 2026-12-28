import { describe, expect, it } from 'vitest';
import { isSuggested } from '#lib/questions.ts';

const q = { question: 'Which?', options: [{ label: 'A', detail: 'a' }, { label: 'B', detail: 'b' }], default: 1 };

describe('isSuggested', () => {
	it("is true for the model's pick, Let AI decide and an empty Other", () => {
		expect(isSuggested(q, { choice: 1 })).toBe(true);
		expect(isSuggested(q, { decide: true })).toBe(true);
		expect(isSuggested(q, { other: ' ' })).toBe(true);
	});

	it('is false for another option or your own words', () => {
		expect(isSuggested(q, { choice: 0 })).toBe(false);
		expect(isSuggested(q, { other: 'both' })).toBe(false);
	});
});
