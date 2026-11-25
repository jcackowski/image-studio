import { describe, expect, it } from 'vitest';
import { recipeFile } from '#lib/data/test-library.ts';
import * as change from '#lib/session-changes.ts';
import { applyChanges } from './apply-changes.ts';

const NOW = '2026-11-25T10:00:00.000Z';
const UID = 'r_0123456789abcdef';
const sha = (c: string) => c.repeat(64);
const ref = (c: string) => ({ id: sha(c), path: `refs/${sha(c)}.png`, label: `${c}-label`, role: 'style' as const, note: '' });
const stamp = { id: 'm_000000000001', at: NOW };
const ink = recipeFile('Ink wash', {
	always: [{ aspect: 'colour', detail: 'indigo' }, { aspect: 'style', detail: 'ink wash' }],
	references: [ref('a'), ref('b')]
});

describe('applyChanges', () => {
	const before = change.addRef(change.setKeepSource(change.resultSaved(change.blankSession('default', 's_0123456789ab', NOW), UID), 'style', { kind: 'image' }), ref('a'));

	it('lists the references added and the Keep sources switched by a restyle', () => {
		const after = change.applyRecipe(before, ink, { kind: 'restyle', aspects: ['colour', 'style'] }, stamp);
		expect(applyChanges(before, after, ink.id, '#4')).toEqual({
			refsAdded: ['b-label'],
			keep: [
				{ aspect: 'colour', label: 'Colour', from: 'off', to: 'Ink wash' },
				{ aspect: 'style', label: 'Style', from: '#4', to: 'Ink wash' }
			],
			newShot: false
		});
	});

	it('lists what stops being kept from the image in a new shot', () => {
		const after = change.applyRecipe(before, ink, { kind: 'new-shot' }, stamp);
		const changes = applyChanges(before, after, ink.id, '#4');
		expect(changes.newShot).toBe(true);
		expect(changes.keep.filter((k) => k.to === 'off').every((k) => k.from === '#4')).toBe(true);
		expect(changes.keep.find((k) => k.aspect === 'style')).toMatchObject({ from: '#4', to: 'Ink wash' });
	});
});
