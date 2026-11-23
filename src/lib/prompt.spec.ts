import { describe, expect, it } from 'vitest';
import { stripReferenceLines } from './prompt';

describe('stripReferenceLines', () => {
	it('removes the trailing reference block', () => {
		expect(stripReferenceLines('A fox in snow.\n\nImage 1 is the subject: the fox.\nImage 2 is a reference.')).toBe('A fox in snow.');
	});

	it('removes stacked reference blocks', () => {
		expect(stripReferenceLines('A fox.\n\nImage 1 is the style reference: flat.\n\nImage 1 is the image to edit: result #1.')).toBe('A fox.');
	});

	it('keeps a prompt with no reference lines', () => {
		expect(stripReferenceLines('A fox.\n\nSecond paragraph.')).toBe('A fox.\n\nSecond paragraph.');
	});

	it('keeps a final block that only partly matches', () => {
		expect(stripReferenceLines('A fox.\n\nImage 1 is the subject.\nMake it bigger.')).toBe('A fox.\n\nImage 1 is the subject.\nMake it bigger.');
	});
});
