import { describe, expect, it } from 'vitest';
import { DEFAULT_CHOICE, downloadName, needsConversion, parseChoice, storedExt, typeLabel } from './download.ts';

describe('needsConversion', () => {
	it('never converts for Original', () => {
		for (const stored of ['png', 'jpg', 'webp', 'gif']) expect(needsConversion(stored, 'original')).toBe(false);
	});
	it('passes a PNG through as PNG', () => {
		expect(needsConversion('png', 'png')).toBe(false);
	});
	it('converts other types to PNG', () => {
		for (const stored of ['jpg', 'webp', 'gif']) expect(needsConversion(stored, 'png')).toBe(true);
	});
	it('always re-encodes for JPEG and WebP, the same type included', () => {
		for (const stored of ['png', 'jpg', 'webp', 'gif']) {
			expect(needsConversion(stored, 'jpg')).toBe(true);
			expect(needsConversion(stored, 'webp')).toBe(true);
		}
	});
});

describe('downloadName', () => {
	it('keeps the library name for Original', () => {
		expect(downloadName('outputs/2026-11/fox-nb2.jpg', 'original')).toBe('fox-nb2.jpg');
	});
	it('swaps the extension for a chosen format', () => {
		expect(downloadName('outputs/2026-11/fox-nb2.png', 'webp')).toBe('fox-nb2.webp');
		expect(downloadName('outputs/2026-11/fox.v2.png', 'jpg')).toBe('fox.v2.jpg');
	});
	it('adds an extension to a name without one', () => {
		expect(downloadName('outputs/fox', 'png')).toBe('fox.png');
	});
});

describe('storedExt and typeLabel', () => {
	it('reads the type from the name', () => {
		expect(storedExt('a/b.JPEG')).toBe('jpg');
		expect(storedExt('a/b.webp')).toBe('webp');
	});
	it('names types for people', () => {
		expect(typeLabel('jpg')).toBe('JPEG');
		expect(typeLabel('webp')).toBe('WebP');
		expect(typeLabel('gif')).toBe('GIF');
	});
});

describe('parseChoice', () => {
	it('gives the default for nothing or junk', () => {
		expect(parseChoice(null)).toEqual(DEFAULT_CHOICE);
		expect(parseChoice('{')).toEqual(DEFAULT_CHOICE);
		expect(parseChoice('{"format":"bmp","quality":"x"}')).toEqual(DEFAULT_CHOICE);
	});
	it('reads a stored choice', () => {
		expect(parseChoice('{"format":"webp","quality":70}')).toEqual({ format: 'webp', quality: 70 });
	});
	it('keeps quality in range and whole', () => {
		expect(parseChoice('{"format":"jpg","quality":3}').quality).toBe(10);
		expect(parseChoice('{"format":"jpg","quality":250}').quality).toBe(100);
		expect(parseChoice('{"format":"jpg","quality":72.6}').quality).toBe(73);
	});
});
