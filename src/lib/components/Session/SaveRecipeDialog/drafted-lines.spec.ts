import { describe, expect, it } from 'vitest';
import { emptyAspects, mergeDrafted } from './drafted-lines.ts';
import type { KeepItem } from '#lib/types.ts';

describe('emptyAspects', () => {
	it('lists the aspects of lines with no text', () => {
		expect(
			emptyAspects([
				{ aspect: 'subject', detail: 'Mara' },
				{ aspect: 'style', detail: '  ' },
				{ aspect: 'pose', detail: '' }
			])
		).toEqual(['style', 'pose']);
	});
});

describe('mergeDrafted', () => {
	it('fills empty lines, keeps written ones and adds missing aspects in aspect order', () => {
		const lines: KeepItem[] = [
			{ aspect: 'subject', detail: 'Mara, typed by hand' },
			{ aspect: 'style', detail: '' }
		];
		const r = mergeDrafted(lines, [
			{ aspect: 'subject', detail: 'a woman' },
			{ aspect: 'style', detail: ' ink wash ' },
			{ aspect: 'text', detail: 'no lettering' },
			{ aspect: 'lighting', detail: 'soft dusk light' },
			{ aspect: 'pose', detail: ' ' }
		]);
		expect(r).toEqual({ filled: ['style', 'text', 'lighting'], kept: ['subject'] });
		expect(lines).toEqual([
			{ aspect: 'subject', detail: 'Mara, typed by hand' },
			{ aspect: 'style', detail: 'ink wash' },
			{ aspect: 'lighting', detail: 'soft dusk light' },
			{ aspect: 'text', detail: 'no lettering' }
		]);
	});
});
