import { describe, expect, it } from 'vitest';
import { clearDrafts, isEmptyDraft, loadDraft, saveDraft, type DraftStore, type SavedDraft } from './drafts';

/** A Storage stand-in backed by a Map. */
function memoryStore(): DraftStore & { map: Map<string, string> } {
	const map = new Map<string, string>();
	return {
		map,
		getItem: (k) => map.get(k) ?? null,
		setItem: (k, v) => void map.set(k, v),
		removeItem: (k) => void map.delete(k),
		key: (i) => [...map.keys()][i] ?? null,
		get length() {
			return map.size;
		}
	};
}

const draft = (idea: string): SavedDraft => ({
	target: 'google/gemini-nano-banana-2.1',
	idea,
	aspect: '16:9',
	resolution: '',
	refs: [{ id: 'a'.repeat(64), path: `refs/${'a'.repeat(64)}.png`, label: 'Fox' }],
	draft: { title: 'Fox', prompt: 'A fox.', references: [], suggested: {}, questions: [] },
	cleanupModel: null,
	override: 'My own prompt',
	refining: null,
	refineState: { id: 'a'.repeat(64), seq: 2, seriesId: 'r_1', pins: ['subject', 'lighting'] }
});

describe('drafts', () => {
	it('saves and restores each workspace separately', () => {
		const store = memoryStore();
		saveDraft(store, 'default', draft('fox'));
		saveDraft(store, 'ws_aaaaaa', draft('dragon'));
		expect(loadDraft(store, 'default')).toEqual(draft('fox'));
		expect(loadDraft(store, 'ws_aaaaaa')?.idea).toBe('dragon');
		expect(loadDraft(store, 'ws_bbbbbb')).toBeNull();
	});

	it('drops unknown pins and a refine state without a series', () => {
		const store = memoryStore();
		store.setItem('draft:default', JSON.stringify({ ...draft('fox'), refineState: { id: 'x', seq: 1, seriesId: 'r_1', pins: ['subject', 'mood'] } }));
		expect(loadDraft(store, 'default')?.refineState?.pins).toEqual(['subject']);
		store.setItem('draft:default', JSON.stringify({ ...draft('fox'), refineState: { id: 'x', seq: 1, pins: [] } }));
		expect(loadDraft(store, 'default')?.refineState).toBeNull();
	});

	it('ignores a damaged draft', () => {
		const store = memoryStore();
		store.setItem('draft:default', '{not json');
		expect(loadDraft(store, 'default')).toBeNull();
		store.setItem('draft:default', JSON.stringify({ idea: 3 }));
		expect(loadDraft(store, 'default')).toBeNull();
	});

	it('clears every draft and nothing else', () => {
		const store = memoryStore();
		saveDraft(store, 'default', draft('fox'));
		saveDraft(store, 'ws_aaaaaa', draft('dragon'));
		store.setItem('theme', 'dark');
		clearDrafts(store);
		expect([...store.map.keys()]).toEqual(['theme']);
	});

	it('knows an empty draft', () => {
		expect(isEmptyDraft({ ...draft(''), refs: [], draft: null, aspect: '' })).toBe(true);
		expect(isEmptyDraft(draft(''))).toBe(false);
	});
});
