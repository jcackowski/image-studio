import { describe, expect, it } from 'vitest';
import * as change from '#lib/session-changes.ts';
import type { ChatMessageEntry, Session, SessionRecipe } from '#lib/types.ts';

const NOW = '2026-11-25T10:00:00.000Z';
const UID = 'r_0123456789abcdef';
const OTHER = 'r_fedcba9876543210';
const sha = (c: string) => c.repeat(64);
const ref = (c: string, label = `${c}-label`) => ({ id: sha(c), path: `refs/${sha(c)}.png`, label });
const mara: SessionRecipe = {
	id: 'rc_0123456789ab',
	version: 1,
	name: 'Mara',
	always: [{ aspect: 'subject', detail: 'red hair' }],
	notes: '',
	references: [{ ...ref('m'), role: 'subject', note: '' }],
	on: true
};
const blank = (init: change.SessionInit = {}): Session => change.blankSession('default', 's_0123456789ab', NOW, init);
const message = (id = 'm_0123456789ab'): ChatMessageEntry => ({
	kind: 'message',
	id,
	at: NOW,
	text: 'A fox',
	cleanedBy: null,
	setup: { working: { kind: 'new-shot' }, keep: [], refIds: [], recipes: [], model: 'm', settings: {} },
	result: null,
	costUsd: null,
	error: null
});

describe('blankSession', () => {
	it('starts a new shot with nothing kept and empty fields', () => {
		expect(blank()).toEqual({
			format: 1,
			id: 's_0123456789ab',
			workspace: 'default',
			title: '',
			named: false,
			createdAt: NOW,
			updatedAt: NOW,
			trashedAt: null,
			working: { kind: 'new-shot' },
			references: [],
			refsOff: [],
			recipes: [],
			keep: [],
			target: '',
			aspect: '',
			resolution: '',
			cleanupModel: null,
			planModel: null,
			plan: null,
			chat: []
		});
		expect(blank({ title: `  ${'x'.repeat(120)} ` }).title).toHaveLength(change.MAX_TITLE_LENGTH);
	});

	it('refuses a start that breaks the rules', () => {
		expect(() => blank({ keep: [{ aspect: 'subject', from: { kind: 'image' } }] })).toThrow(/no image to work on/);
		expect(() => blank({ refsOff: [sha('a')] })).toThrow(/not in the session/);
	});
});

describe('the references board', () => {
	it('adds a reference once, with the default role and no note', () => {
		const s = change.addRef(blank(), ref('a'));
		expect(s.references).toEqual([{ ...ref('a'), role: 'other', note: '' }]);
		expect(change.addRef(s, ref('a', 'again'))).toBe(s);
	});

	it('renames in kebab case, sets a role, and refuses an unknown reference', () => {
		let s = change.addRef(blank(), ref('a'));
		s = change.renameRef(s, sha('a'), 'Red Fox.png');
		s = change.setRefRole(s, sha('a'), 'style');
		expect(s.references[0]).toMatchObject({ label: 'red-fox', role: 'style' });
		expect(() => change.renameRef(s, sha('a'), '!!!')).toThrow(/at least one letter/);
		expect(() => change.setRefRole(s, sha('b'), 'style')).toThrow(/not on the board/);
		expect(() => change.setRefRole(s, sha('a'), 'mood' as never)).toThrow(/Unknown role/);
	});

	it('ticks and unticks board and recipe references, and only those', () => {
		let s = change.addRef(blank({ recipes: [mara] }), ref('a'));
		s = change.toggleRef(s, sha('a'));
		s = change.setRefOn(s, sha('m'), false);
		expect(s.refsOff).toEqual([sha('a'), sha('m')]);
		s = change.toggleRef(s, sha('a'));
		expect(s.refsOff).toEqual([sha('m')]);
		expect(change.setRefOn(s, sha('m'), false).refsOff).toEqual([sha('m')]);
		expect(() => change.toggleRef(s, sha('z'))).toThrow(/not in the session/);
	});

	it('removes a reference from the board and from refsOff', () => {
		let s = change.addRef(change.addRef(blank(), ref('a')), ref('b'));
		s = change.toggleRef(s, sha('a'));
		s = change.removeRef(s, sha('a'));
		expect(s.references.map((r) => r.id)).toEqual([sha('b')]);
		expect(s.refsOff).toEqual([]);
		expect(() => change.removeRef(s, sha('a'))).toThrow(/not on the board/);
	});
});

describe('settings', () => {
	it('changes the image model, putting settings it does not offer back to automatic', () => {
		const s = change.setResolution(change.setAspect(blank(), '16:9'), '2K');
		expect(change.setTarget(s, 'other/model', { aspect: ['16:9'], resolution: ['1K'] })).toMatchObject({ target: 'other/model', aspect: '16:9', resolution: '' });
		expect(change.setTarget(s, 'other/model')).toMatchObject({ target: 'other/model', aspect: '16:9', resolution: '2K' });
	});

	it('sets the Clean up and Plan models, empty meaning the free chain', () => {
		expect(change.setCleanupModel(blank(), 'openai/gpt-6-luna').cleanupModel).toBe('openai/gpt-6-luna');
		expect(change.setCleanupModel(blank(), '').cleanupModel).toBeNull();
		expect(change.setPlanModel(blank(), 'x/y').planModel).toBe('x/y');
		expect(change.setPlanModel(blank(), null).planModel).toBeNull();
	});
});

describe('working and Keep', () => {
	it('keeps the subject from the first image the session works on', () => {
		const s = change.resultSaved(blank(), UID);
		expect(s.working).toEqual({ kind: 'image', result: UID });
		expect(s.keep).toEqual([{ aspect: 'subject', from: { kind: 'image' } }]);
	});

	it('leaves Keep as it is when moving between images', () => {
		let s = change.toggleKeepFromImage(change.resultSaved(blank(), UID), 'subject');
		expect(s.keep).toEqual([]);
		s = change.setWorking(s, { kind: 'image', result: OTHER });
		expect(s.keep).toEqual([]);
	});

	it('does not keep the subject from the image when a recipe keeps it', () => {
		const s = change.setKeepSource(blank({ recipes: [mara] }), 'subject', { kind: 'recipe', id: mara.id });
		expect(change.resultSaved(s, UID).keep).toEqual([{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } }]);
	});

	it('drops what was kept from the image on a new shot, keeping recipe entries', () => {
		let s = change.resultSaved(blank({ recipes: [mara] }), UID);
		s = change.toggleKeepFromImage(s, 'lighting');
		s = change.setKeepSource(s, 'style', { kind: 'recipe', id: mara.id });
		s = change.setWorking(s, { kind: 'new-shot' });
		expect(s.working).toEqual({ kind: 'new-shot' });
		expect(s.keep).toEqual([{ aspect: 'style', from: { kind: 'recipe', id: mara.id } }]);
	});

	it('toggles aspects kept from the image in aspect order, and only with an image', () => {
		let s = change.resultSaved(blank(), UID);
		s = change.toggleKeepFromImage(s, 'lighting');
		s = change.toggleKeepFromImage(s, 'pose');
		expect(s.keep.map((e) => e.aspect)).toEqual(['subject', 'pose', 'lighting']);
		expect(() => change.toggleKeepFromImage(blank(), 'pose')).toThrow(/no image/);
	});

	it('refuses Keep that breaks the rule, and a working image that is not a uid', () => {
		expect(() => change.setKeepSource(blank(), 'style', { kind: 'recipe', id: 'rc_0123456789ff' })).toThrow(/not in the session/);
		expect(() => change.setWorking(blank(), { kind: 'image', result: 'outputs/x.json' })).toThrow(/not an image/);
	});

	it('removes one source of an aspect', () => {
		const s = change.setKeepSource(blank({ recipes: [mara] }), 'subject', { kind: 'recipe', id: mara.id });
		expect(change.removeKeepSource(s, 'subject', { kind: 'recipe', id: mara.id }).keep).toEqual([]);
	});
});

describe('chat, title and plan', () => {
	it('adds chat entries once and updates a message', () => {
		let s = change.addChat(blank(), message());
		expect(() => change.addChat(s, message())).toThrow(/already/);
		s = change.updateMessage(s, 'm_0123456789ab', { result: UID, costUsd: 0.04 });
		expect(s.chat[0]).toMatchObject({ result: UID, costUsd: 0.04, error: null });
		expect(() => change.updateMessage(s, 'm_ffffffffffff', { error: 'x' })).toThrow(/not in the session/);
	});

	it('sets the title, trimmed, and refuses an empty or overlong one', () => {
		expect(change.setTitle(blank(), '  Night fox ', true)).toMatchObject({ title: 'Night fox', named: true });
		expect(() => change.setTitle(blank(), '  ', true)).toThrow(/Enter a title/);
		expect(() => change.setTitle(blank(), 'x'.repeat(101), true)).toThrow(/at most 100/);
	});

	it("takes a model's title only while unnamed, and an image's only while untitled", () => {
		const named = change.setTitle(blank(), 'Mine', true);
		expect(change.suggestTitle(named, 'Theirs')).toBe(named);
		expect(change.suggestTitle(blank(), 'Theirs')).toMatchObject({ title: 'Theirs', named: true });
		expect(change.titleFromImage(blank(), 'Red fox')).toMatchObject({ title: 'Red fox', named: false });
		const titled = change.titleFromImage(blank(), 'Red fox');
		expect(change.titleFromImage(titled, 'Other')).toBe(titled);
	});

	it('sets the plan', () => {
		const plan = { story: 's', model: 'm', summary: '', assumed: [], questions: [], answers: [], prompt: 'p' };
		expect(change.setPlan(blank(), plan).plan).toEqual(plan);
	});

	it('never changes the session it was given', () => {
		const s = blank();
		const copy = structuredClone(s);
		change.resultSaved(change.addRef(change.setAspect(s, '1:1'), ref('a')), UID);
		expect(s).toEqual(copy);
	});
});
