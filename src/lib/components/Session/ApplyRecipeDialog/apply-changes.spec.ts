import { describe, expect, it } from 'vitest';
import { recipeFile } from '#lib/data/test-library.ts';
import * as change from '#lib/session-changes.ts';
import { applyChanges } from './apply-changes.ts';

const NOW = '2026-11-25T10:00:00.000Z';
const UID = 'r_0123456789abcdef';
const sha = (c: string) => c.repeat(64);
const ref = (c: string) => ({ id: sha(c), path: `refs/${sha(c)}.png`, label: `${c}-label`, role: 'style' as const, note: '' });
const ink = recipeFile('Ink wash', {
	always: [{ aspect: 'colour', detail: 'indigo' }, { aspect: 'style', detail: 'ink wash' }],
	references: [ref('a'), ref('b')]
});

describe('applyChanges', () => {
	const before = change.addRef(change.resultSaved(change.blankSession('default', 's_0123456789ab', NOW), UID), ref('a'));

	it('lists the references a restyle adds', () => {
		const after = change.applyRecipe(before, ink, { kind: 'restyle' });
		expect(applyChanges(before, after, ink.id)).toEqual({ refsAdded: ['b-label'], newShot: false });
	});

	it('says when it starts a new shot', () => {
		const after = change.applyRecipe(before, ink, { kind: 'new-shot' });
		expect(applyChanges(before, after, ink.id).newShot).toBe(true);
	});
});
