import { describe, expect, it } from 'vitest';
import { LONG_TEXT } from '#lib/config.ts';
import { refinedRef, showLongHint, stripReferenceLines } from '#lib/prompt.ts';

describe('stripReferenceLines', () => {
	it('removes the trailing reference block', () => {
		expect(stripReferenceLines('A fox in snow.\n\nImage 1 is the subject: the fox.\nImage 2 is a reference.')).toBe('A fox in snow.');
	});

	it('removes stacked reference blocks', () => {
		expect(stripReferenceLines('A fox.\n\nImage 1 is the style reference: flat.\n\nImage 1 is the image to edit: result #1.')).toBe('A fox.');
	});

	it('removes reference lines that name their labels', () => {
		expect(stripReferenceLines('A fox.\n\nImage 1 (red-fox) is the subject: the fox.\nImage 2 (result-3) is a reference.')).toBe('A fox.');
	});

	it('keeps a prompt with no reference lines', () => {
		expect(stripReferenceLines('A fox.\n\nSecond paragraph.')).toBe('A fox.\n\nSecond paragraph.');
	});

	it('keeps a final block that only partly matches', () => {
		expect(stripReferenceLines('A fox.\n\nImage 1 is the subject.\nMake it bigger.')).toBe('A fox.\n\nImage 1 is the subject.\nMake it bigger.');
	});
});

describe('stripReferenceLines with a Keep block', () => {
	it('removes the Keep block and the reference lines after it', () => {
		const p = 'A pilot.\n\nFrom image 2, keep these exactly as they are:\n- Subject: her face\nEnsure these remain completely unchanged; everything else follows the description above.\n\nImage 1 is the style reference.\nImage 2 is the subject.';
		expect(stripReferenceLines(p)).toBe('A pilot.');
	});

	it('removes the merged Keep block, with its notes, and the reference lines after it', () => {
		const p = [
			'A pilot.',
			'',
			'Keep these in this image:',
			'- Subject (Mara): red hair',
			'- Lighting (from image 1): neon',
			'Mara: Never smiles.',
			'Ensure these remain completely unchanged; everything else follows the description above.',
			'',
			'Image 1 is the subject: result #4; keep only what the Keep lines list.',
			'Image 2 (mara-face) is the subject.'
		].join('\n');
		expect(stripReferenceLines(p)).toBe('A pilot.');
	});

	it('keeps a paragraph that only mentions keeping', () => {
		const p = 'A pilot.\n\nKeep these in this image: the bar.';
		expect(stripReferenceLines(p)).toBe(p);
	});
});

describe('refinedRef', () => {
	it('makes the image worked on the image to edit', () => {
		expect(refinedRef('out', 3)).toEqual({ id: 'out', role: 'edit-target', note: 'result #3, to be changed' });
	});
});

describe('showLongHint', () => {
	const typed = { text: 'x'.repeat(LONG_TEXT), first: true, cleaned: false, retried: false };

	it('shows from the limit, not counting space around the text', () => {
		expect(showLongHint(typed)).toBe(true);
		expect(showLongHint({ ...typed, text: `  ${'x'.repeat(LONG_TEXT - 1)}  ` })).toBe(false);
		expect(showLongHint({ ...typed, text: '' })).toBe(false);
	});

	it('shows only for the first image, and not for text Clean up wrote or that was sent before', () => {
		expect(showLongHint({ ...typed, first: false })).toBe(false);
		expect(showLongHint({ ...typed, cleaned: true })).toBe(false);
		expect(showLongHint({ ...typed, retried: true })).toBe(false);
	});
});
