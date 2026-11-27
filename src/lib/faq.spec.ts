import { describe, expect, it } from 'vitest';
import { FAQ, emphasis } from '#lib/faq.ts';

describe('faq', () => {
	it('splits a paragraph into plain and emphasised runs', () => {
		expect(emphasis('Choose **Send** or **Clean up**.')).toEqual([
			{ text: 'Choose ', strong: false },
			{ text: 'Send', strong: true },
			{ text: ' or ', strong: false },
			{ text: 'Clean up', strong: true },
			{ text: '.', strong: false }
		]);
		expect(emphasis('**Usage** shows it')).toEqual([
			{ text: 'Usage', strong: true },
			{ text: ' shows it', strong: false }
		]);
	});

	it('closes every emphasis mark and has no empty answers', () => {
		for (const group of FAQ) {
			expect(group.items.length).toBeGreaterThan(0);
			for (const item of group.items) {
				expect(item.a.length).toBeGreaterThan(0);
				for (const p of item.a) expect(p.split('**').length % 2, `${item.q}: ${p}`).toBe(1);
			}
		}
	});

	it('has no repeated questions', () => {
		const questions = FAQ.flatMap((g) => g.items.map((i) => i.q));
		expect(new Set(questions).size).toBe(questions.length);
	});
});
