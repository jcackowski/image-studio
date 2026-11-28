import { describe, expect, it } from 'vitest';
import { costLabel, formatBytes, formatUsd, plural, priceTagged, shortModel } from '#lib/client/format.ts';

describe('format', () => {
	it('formats money', () => {
		expect(formatUsd(0)).toBe('$0');
		expect(formatUsd(0.0041)).toBe('$0.0041');
		expect(formatUsd(0.04)).toBe('$0.04');
		expect(formatUsd(12.5)).toBe('$12.5');
		expect(costLabel(null)).toBe('cost n/a');
		expect(costLabel(0.04)).toBe('$0.04');
	});

	it('pluralises', () => {
		expect(plural(1, 'image')).toBe('1 image');
		expect(plural(0, 'image')).toBe('0 images');
		expect(plural(1200, 'token')).toBe('1,200 tokens');
	});

	it('formats sizes and model names', () => {
		expect(formatBytes(10)).toBe('1 KB');
		expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
		expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB');
		expect(shortModel('google/gemini-x')).toBe('gemini-x');
		expect(shortModel('plain')).toBe('plain');
	});

	it('tags a model free or paid once', () => {
		expect(priceTagged('Gemma 4 (free)', true)).toBe('Gemma 4 (free)');
		expect(priceTagged('vendor/model:free', true)).toBe('vendor/model (free)');
		expect(priceTagged('GPT-6 Luna', false)).toBe('GPT-6 Luna (paid)');
	});
});
