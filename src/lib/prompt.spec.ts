import { describe, expect, it } from 'vitest';
import { applyRefine, keepsLayout, orderPins, refinedRef, stripReferenceLines } from '#lib/prompt.ts';
import type { Draft } from '#lib/types.ts';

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

describe('applyRefine', () => {
	const draft: Draft = {
		prompt: 'A pilot in a bar.',
		references: [
			{ id: 'out', role: 'subject', note: 'bar pose reference' },
			{ id: 'old', role: 'edit-target', note: 'earlier version' },
			{ id: 'style', role: 'style', note: 'film grain' }
		],
		suggested: {},
		questions: []
	};

	it('edits the result in place when composition, camera and setting are all pinned', () => {
		const d = applyRefine(draft, 'out', 5, ['setting', 'composition', 'camera']);
		expect(d.references[0]).toEqual({ id: 'out', role: 'edit-target', note: 'result #5, to be changed' });
		expect(d.references.slice(1)).toEqual(draft.references.slice(1));
		expect(d.keep).toEqual({ ref: 'out', items: ['composition', 'camera', 'setting'].map((aspect) => ({ aspect, detail: '' })) });
	});

	it('makes it a subject, and nothing an image to edit, otherwise', () => {
		const d = applyRefine(draft, 'out', 5, ['subject']);
		expect(d.references[0]).toEqual({ id: 'out', role: 'subject', note: 'result #5; keep only what the Keep lines list' });
		expect(d.references[1]).toEqual({ id: 'old', role: 'subject', note: 'earlier version' });
		expect(d.references[2]).toEqual(draft.references[2]);
	});

	it('keeps details for aspects still pinned and drops the rest', () => {
		const described: Draft = {
			...draft,
			keep: { ref: 'out', items: [{ aspect: 'subject', detail: 'her face' }, { aspect: 'lighting', detail: 'neon' }] }
		};
		expect(applyRefine(described, 'out', 5, ['subject', 'colour']).keep?.items).toEqual([
			{ aspect: 'subject', detail: 'her face' },
			{ aspect: 'colour', detail: '' }
		]);
	});

	it('has no Keep block with nothing pinned, and adds the result when the draft lost it', () => {
		const d = applyRefine({ ...draft, references: [draft.references[2]] }, 'out', 2, []);
		expect(d.keep).toBeUndefined();
		expect(d.references.map((x) => x.id)).toEqual(['out', 'style']);
		expect(d.references[0].role).toBe('subject');
	});

	it('knows when the layout is kept, and orders pins', () => {
		expect(keepsLayout(['composition', 'camera'])).toBe(false);
		expect(keepsLayout(['camera', 'setting', 'composition', 'subject'])).toBe(true);
		expect(orderPins(['lighting', 'subject', 'nonsense', 'subject'])).toEqual(['subject', 'lighting']);
	});
});

describe('refinedRef', () => {
	it('gives the refined result the role and note applyRefine uses', () => {
		expect(refinedRef('out', 3, ['composition', 'camera', 'setting'])).toEqual({ id: 'out', role: 'edit-target', note: 'result #3, to be changed' });
		expect(refinedRef('out', 3, ['subject'])).toEqual({ id: 'out', role: 'subject', note: 'result #3; keep only what the Keep lines list' });
		expect(refinedRef('out', 3, [])).toEqual({ id: 'out', role: 'subject', note: 'result #3, for reference' });
	});
});
