import { describe, expect, it } from 'vitest';
import type { Aspect, KeepItem } from '#lib/types.ts';
import { applyRedraft } from './redraft.ts';

describe('applyRedraft', () => {
	it('replaces lines left as they were, and keeps lines edited while drafting', () => {
		const lines: KeepItem[] = [
			{ aspect: 'subject', detail: 'red hair' },
			{ aspect: 'style', detail: 'gouache, edited' }
		];
		const before = new Map<Aspect, string>([
			['subject', 'red hair'],
			['style', 'gouache']
		]);
		const res = applyRedraft(lines, before, [
			{ aspect: 'subject', detail: ' red hair, scar ' },
			{ aspect: 'style', detail: 'ink' },
			{ aspect: 'pose', detail: 'standing' }
		]);
		expect(res).toEqual({ replaced: ['subject'], kept: ['style'] });
		expect(lines).toEqual([
			{ aspect: 'subject', detail: 'red hair, scar' },
			{ aspect: 'style', detail: 'gouache, edited' }
		]);
	});
});
