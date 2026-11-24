import { describe, expect, it } from 'vitest';
import { fallbackTitle, outputBaseName, slugify } from '#lib/slug.ts';

describe('slugify', () => {
	it('makes lowercase kebab case', () => {
		expect(slugify('Red Fox Asleep in Snow')).toBe('red-fox-asleep-in-snow');
	});

	it('drops accents, punctuation and repeated separators', () => {
		expect(slugify('  Café — "Night" & Day!! ')).toBe('cafe-night-day');
	});

	it('cuts long titles at a word boundary', () => {
		const s = slugify('a very long title that keeps going well past the limit for file names', 30);
		expect(s.length).toBeLessThanOrEqual(30);
		expect(s).toBe('a-very-long-title-that-keeps');
	});

	it('returns an empty string when nothing usable is left', () => {
		expect(slugify('!!! ???')).toBe('');
	});
});

describe('outputBaseName', () => {
	const when = new Date(2026, 10, 23, 2, 15, 30);

	it('joins the kebab-case title and a local timestamp', () => {
		expect(outputBaseName('Lighthouse on stormy cliff', 'google/gemini-nano-banana-2.1', when)).toBe(
			'lighthouse-on-stormy-cliff-20261123-021530'
		);
	});

	it('falls back to the model name without a usable title', () => {
		expect(outputBaseName(undefined, 'google/gemini-nano-banana-2.1', when)).toBe('gemini-nano-banana-2-1-20261123-021530');
		expect(outputBaseName('!!!', 'google/gemini-nano-banana-2.1', when)).toBe('gemini-nano-banana-2-1-20261123-021530');
	});
});

describe('fallbackTitle', () => {
	it('takes the first words', () => {
		expect(fallbackTitle('a red fox curled up in fresh snow at dusk', 4)).toBe('a red fox curled');
	});
});
