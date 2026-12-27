import { describe, expect, it } from 'vitest';
import { recipeFile } from '#lib/data/test-library.ts';
import * as change from '#lib/session-changes.ts';
import { FORMATS } from '#lib/types.ts';
import type { ChatMessageEntry, Recipe, Session, SessionRecipe } from '#lib/types.ts';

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
	references: [{ ...ref('m'), role: 'subject', note: '' }]
};
const blank = (init: change.SessionInit = {}): Session => change.blankSession('default', 's_0123456789ab', NOW, init);
const message = (id = 'm_0123456789ab'): ChatMessageEntry => ({
	kind: 'message',
	id,
	at: NOW,
	text: 'A fox',
	cleanedBy: null,
	setup: { working: { kind: 'new-shot' }, keep: [], refIds: [], guide: null, recipes: [], model: 'm', settings: {} },
	result: null,
	costUsd: null,
	error: null
});

describe('blankSession', () => {
	it('starts a new shot with no restyle and empty fields', () => {
		expect(blank()).toEqual({
			format: FORMATS.session,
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
			restyle: null,
			target: '',
			newImage: { aspect: '1:1', resolution: '1K' },
			cleanupModel: null,
			planModel: null,
			plan: null,
			chat: []
		});
		expect(blank({ title: `  ${'x'.repeat(120)} ` }).title).toHaveLength(change.MAX_TITLE_LENGTH);
	});

	it('refuses a start that breaks the rules', () => {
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
	it('changes the image model, fitting the shape for new images to what it offers', () => {
		const s = change.setResolution(change.setAspect(blank(), '16:9'), '2K');
		expect(change.setTarget(s, 'other/model', { aspect: ['16:9'], resolution: ['1K'] })).toMatchObject({ target: 'other/model', newImage: { aspect: '16:9', resolution: '1K' } });
		expect(change.setTarget(s, 'other/model', { aspect: [], resolution: [] }).newImage).toEqual({ aspect: '', resolution: '' });
		expect(change.setTarget(s, 'other/model')).toMatchObject({ target: 'other/model', newImage: { aspect: '16:9', resolution: '2K' } });
	});

	it('fits a shape: keeps what is offered, takes the nearest aspect, the fallback or first resolution, empty for none', () => {
		const offers = { aspect: ['1:1', '3:2', '21:9'], resolution: ['512', '1K', '4K'] };
		expect(change.fitShape({ aspect: '3:2', resolution: '4K' }, offers)).toEqual({ aspect: '3:2', resolution: '4K' });
		expect(change.fitShape({ aspect: '16:9', resolution: '2K' }, offers)).toEqual({ aspect: '3:2', resolution: '1K' });
		expect(change.fitShape({ aspect: '', resolution: '2K' }, { aspect: ['3:2', '21:9'], resolution: ['512', '4K'] })).toEqual({ aspect: '3:2', resolution: '512' });
		expect(change.fitShape({ aspect: '16:9', resolution: '1K' }, { aspect: [], resolution: [] })).toEqual({ aspect: '', resolution: '' });
	});

	it('sets the Clean up and Plan models, empty meaning the free chain', () => {
		expect(change.setCleanupModel(blank(), 'openai/gpt-6-luna').cleanupModel).toBe('openai/gpt-6-luna');
		expect(change.setCleanupModel(blank(), '').cleanupModel).toBeNull();
		expect(change.setPlanModel(blank(), 'x/y').planModel).toBe('x/y');
		expect(change.setPlanModel(blank(), null).planModel).toBeNull();
	});
});

describe('working', () => {
	it('works on an image, and on a new shot', () => {
		const s = change.resultSaved(blank(), UID);
		expect(s.working).toEqual({ kind: 'image', result: UID });
		expect(change.setWorking(s, { kind: 'new-shot' }).working).toEqual({ kind: 'new-shot' });
	});

	it('refuses a working image that is not a uid', () => {
		expect(() => change.setWorking(blank(), { kind: 'image', result: 'outputs/x.json' })).toThrow(/not an image/);
	});
});

describe('recipes', () => {
	const MARA = 'rc_0123456789ab';
	const INK = 'rc_ffffffffffff';
	const maraRecipe: Recipe = recipeFile('Mara', {
		id: MARA,
		version: 2,
		always: [{ aspect: 'subject', detail: 'red hair' }, { aspect: 'style', detail: 'ink wash' }],
		notes: 'Barefoot.',
		references: [{ ...ref('m'), role: 'subject', note: '' }],
		starter: 'Mara at the market',
		defaults: { target: 'google/gemini-nano-banana-2.1', aspect: '2:3', resolution: '' }
	});
	const theo: Recipe = recipeFile('Theo', { id: INK, always: [{ aspect: 'subject', detail: 'grey beard' }], references: [{ ...ref('t'), role: 'subject', note: '' }] });

	it('copies a recipe into the session', () => {
		const s = change.addRecipe(blank(), maraRecipe);
		expect(s.recipes).toEqual([{ id: MARA, version: 2, name: 'Mara', always: maraRecipe.always, notes: 'Barefoot.', references: maraRecipe.references }]);
		expect(s.recipes[0].references).not.toBe(maraRecipe.references);
		expect(s.working).toEqual({ kind: 'new-shot' });
	});

	it('replaces the copy with a newer version in place', () => {
		let s = change.addRecipe(change.addRecipe(blank(), maraRecipe), theo);
		s = change.setRefOn(s, sha('m'), false);
		const newer = { ...maraRecipe, version: 3, always: [{ aspect: 'subject' as const, detail: 'red hair, scar' }, { aspect: 'lighting' as const, detail: 'dusk' }], references: [{ ...ref('n'), role: 'subject' as const, note: '' }] };
		s = change.addRecipe(s, newer);
		expect(s.recipes.map((r) => [r.id, r.version])).toEqual([
			[MARA, 3],
			[INK, 1]
		]);
		expect(s.recipes[0].always.map((l) => l.aspect)).toEqual(['subject', 'lighting']);
		expect(s.refsOff).toEqual([]);
		expect(() => change.addRecipe(s, { ...theo, trashedAt: NOW })).toThrow(/in the trash/);
	});

	it('removes a recipe, its restyle and its left-out references, unless the board has them', () => {
		let s = change.addRecipe(change.addRef(blank(), ref('m')), maraRecipe);
		s = change.addRecipe(s, theo);
		s = change.setRefOn(change.setRefOn(s, sha('m'), false), sha('t'), false);
		const without = change.removeRecipe(s, INK);
		expect(without.recipes.map((r) => r.id)).toEqual([MARA]);
		expect(without.refsOff).toEqual([sha('m')]);
		const none = change.removeRecipe(without, MARA);
		expect(none.recipes).toEqual([]);
		expect(none.refsOff).toEqual([sha('m')]);
		expect(() => change.removeRecipe(none, MARA)).toThrow(/not in the session/);
		const restyled = change.applyRecipe(change.resultSaved(s, UID), theo, { kind: 'restyle' });
		expect(restyled.restyle).toBe(INK);
		expect(change.removeRecipe(restyled, INK).restyle).toBeNull();
	});

	it('adds a recipe and keeps the working image and any restyle', () => {
		const working = change.resultSaved(blank(), UID);
		const added = change.applyRecipe(working, theo, { kind: 'add' });
		expect(added.working).toEqual(working.working);
		expect(added.restyle).toBeNull();
		expect(added.recipes.map((r) => r.id)).toEqual([INK]);
		expect(added.chat).toEqual(working.chat);
		const restyled = change.applyRecipe(working, theo, { kind: 'restyle' });
		const both = change.applyRecipe(restyled, maraRecipe, { kind: 'add' });
		expect(both.restyle).toBe(INK);
		expect(both.working).toEqual(working.working);
	});

	it('sets up a new session from a recipe: its default settings and its name', () => {
		const s = change.sessionFromRecipe(change.setResolution(blank(), '2K'), maraRecipe);
		expect(s).toMatchObject({ title: 'Mara', named: false, target: 'google/gemini-nano-banana-2.1', newImage: { aspect: '2:3', resolution: '2K' } });
		expect(s.recipes.map((r) => r.id)).toEqual([MARA]);
		const named = change.sessionFromRecipe(change.setTitle(blank(), 'Mine', true), maraRecipe);
		expect(named).toMatchObject({ title: 'Mine', named: true });
	});

	it('refuses a restyle with a recipe not in the session, or without an image', () => {
		expect(change.sessionProblem({ ...blank(), restyle: MARA })).toMatch(/not in the session/);
		expect(change.sessionProblem({ ...blank({ recipes: [mara] }), restyle: mara.id })).toMatch(/no image to restyle/);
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

describe('chat markers', () => {
	const stamp = (n: number) => ({ id: `m_00000000000${n}`, at: NOW });
	const sent = (result: string | null, working: Session['working'] = { kind: 'new-shot' }): ChatMessageEntry => ({
		...message(`m_aaaaaaaaaaa${result === UID ? 1 : 2}`),
		setup: { ...message().setup, working },
		result
	});
	const markers = (s: Session) => s.chat.flatMap((e) => (e.kind === 'marker' ? [[e.marker, e.result, e.recipe?.name ?? null]] : []));
	/** A session whose one message made UID, now worked on. */
	const afterFirst = () => change.resultSaved(change.addChat(blank(), sent(UID)), UID);

	it('adds no marker for a new shot before the first message', () => {
		expect(change.steer(blank(), { kind: 'new-shot' }, stamp(1)).chat).toEqual([]);
	});

	it('marks a new shot and a move back to an earlier image', () => {
		let s = change.steer(afterFirst(), { kind: 'new-shot' }, stamp(1));
		expect(s.working).toEqual({ kind: 'new-shot' });
		expect(markers(s)).toEqual([['new-shot', null, null]]);
		s = change.resultSaved(change.addChat(s, sent(OTHER)), OTHER);
		s = change.steer(s, { kind: 'image', result: UID }, stamp(2));
		expect(markers(s)).toEqual([
			['new-shot', null, null],
			['back-to', UID, null]
		]);
	});

	it('replaces an unsent marker, and removes it when you go back to what the chat follows on from', () => {
		let s = change.steer(afterFirst(), { kind: 'new-shot' }, stamp(1));
		s = change.steer(s, { kind: 'new-shot' }, stamp(2));
		expect(markers(s)).toHaveLength(1);
		s = change.steer(s, { kind: 'image', result: UID }, stamp(3));
		expect(markers(s)).toEqual([]);
		expect(s.working).toEqual({ kind: 'image', result: UID });
	});

	it('follows on from what a failed message worked on', () => {
		let s = change.addChat(afterFirst(), { ...sent(null, { kind: 'image', result: UID }), id: 'm_bbbbbbbbbbbb' });
		s = change.steer(s, { kind: 'image', result: UID }, stamp(1));
		expect(markers(s)).toEqual([]);
	});

	it('marks a recipe applied, or a newer version used, before the message that first sends it', () => {
		const mara = recipeFile('Mara', { always: [{ aspect: 'style', detail: 'ink' }] });
		const uses = (id: string, recipes: { id: string; version: number }[], result: string | null, working: Session['working']) => ({
			...sent(result, working),
			id,
			setup: { ...sent(result, working).setup, recipes }
		});
		let s = change.addRecipe(afterFirst(), mara);
		let n = 0;
		const next = () => stamp(++n);
		s = change.resultSaved(change.addMessage(s, uses('m_bbbbbbbbbbbb', [{ id: mara.id, version: 1 }], OTHER, { kind: 'image', result: UID }), next), OTHER);
		expect(markers(s)).toEqual([['applied', UID, 'Mara']]);
		expect(s.chat.map((e) => e.kind)).toEqual(['message', 'marker', 'message']);
		expect(s.chat[1].at).toBe(s.chat[2].at);
		s = change.addMessage(s, uses('m_cccccccccccc', [{ id: mara.id, version: 1 }], null, { kind: 'image', result: OTHER }), next);
		expect(markers(s)).toHaveLength(1);
		s = change.addMessage(s, uses('m_dddddddddddd', [{ id: mara.id, version: 2 }], null, { kind: 'image', result: OTHER }), next);
		expect(s.chat.at(-2)).toMatchObject({ marker: 'applied', result: OTHER, recipe: { id: mara.id, version: 2, name: 'Mara' } });
	});

	it('marks nothing for the first message, and an applied recipe that is never sent leaves no marker', () => {
		const mara = recipeFile('Mara', { always: [{ aspect: 'style', detail: 'ink' }] });
		const first = { ...sent(UID), setup: { ...sent(UID).setup, recipes: [{ id: mara.id, version: 1 }] } };
		expect(change.addMessage(change.addRecipe(blank(), mara), first, () => stamp(1)).chat.map((e) => e.kind)).toEqual(['message']);
		const s = change.removeRecipe(change.applyRecipe(afterFirst(), mara, { kind: 'new-shot' }), mara.id);
		expect(markers(s)).toEqual([]);
	});

	it('replaces an unsent New shot marker with the recipe applied in a new shot', () => {
		const mara = recipeFile('Mara', { always: [{ aspect: 'style', detail: 'ink' }] });
		let s = change.addRecipe(change.steer(afterFirst(), { kind: 'new-shot' }, stamp(1)), mara);
		const msg = { ...sent(OTHER), setup: { ...sent(OTHER).setup, recipes: [{ id: mara.id, version: 1 }] } };
		s = change.addMessage(s, msg, () => stamp(2));
		expect(markers(s)).toEqual([['applied', null, 'Mara']]);
	});
});

describe('applyRecipe', () => {
	const ink: Recipe = recipeFile('Ink wash', {
		id: 'rc_ffffffffffff',
		version: 3,
		always: [{ aspect: 'colour', detail: 'indigo' }, { aspect: 'style', detail: 'loose ink wash' }],
		references: [{ ...ref('i'), role: 'style', note: '' }]
	});
	const working = () => change.resultSaved(blank(), UID);

	it('restyles the working image: the next message sends the recipe with it', () => {
		const before = working();
		const s = change.applyRecipe(before, ink, { kind: 'restyle' });
		expect(s.working).toEqual({ kind: 'image', result: UID });
		expect(s.restyle).toBe(ink.id);
		expect(s.recipes.map((r) => [r.name, r.version])).toEqual([['Ink wash', 3]]);
		expect(s.chat).toEqual(before.chat);
	});

	it('needs an image to restyle, and drops the restyle once the next image is saved or another is chosen', () => {
		expect(() => change.applyRecipe(blank(), ink, { kind: 'restyle' })).toThrow(/no image/);
		const s = change.applyRecipe(working(), ink, { kind: 'restyle' });
		expect(change.resultSaved(s, OTHER).restyle).toBeNull();
		expect(change.setWorking(s, { kind: 'new-shot' }).restyle).toBeNull();
	});

	it('starts a new shot with the recipe', () => {
		const s = change.applyRecipe(working(), ink, { kind: 'new-shot' });
		expect(s.working).toEqual({ kind: 'new-shot' });
		expect(s.restyle).toBeNull();
		expect(s.recipes.map((r) => r.id)).toEqual([ink.id]);
	});

	it('drops an unsent New shot marker for a new shot', () => {
		let s = change.resultSaved(change.addChat(blank(), { ...message('m_aaaaaaaaaaa1'), result: UID }), UID);
		s = change.steer(s, { kind: 'new-shot' }, { id: 'm_000000000001', at: NOW });
		s = change.applyRecipe(s, ink, { kind: 'new-shot' });
		expect(s.chat.map((e) => (e.kind === 'marker' ? e.marker : e.kind))).toEqual(['message']);
	});
});

describe('useRecipeVersion', () => {
	const v1: Recipe = recipeFile('Mara', { always: [{ aspect: 'subject', detail: 'red hair' }], references: [{ ...ref('m'), role: 'subject', note: '' }] });
	const v2: Recipe = { ...v1, version: 2, always: [{ aspect: 'subject', detail: 'red hair, scar' }, { aspect: 'style', detail: 'gouache' }], references: [{ ...ref('n'), role: 'subject', note: '' }] };

	it('replaces the copy with the new version', () => {
		const s = change.useRecipeVersion(change.resultSaved(change.addRecipe(blank(), v1), UID), v2);
		expect(s.recipes.map((r) => [r.version, r.always.length, r.references[0].id])).toEqual([[2, 2, sha('n')]]);
		expect(s.chat).toEqual([]);
		expect(() => change.useRecipeVersion(blank(), v2)).toThrow(/not in the session/);
	});
});

describe('restoreMessage and undoRestore', () => {
	const stamp = { id: 'm_aaaaaaaaaaaa', at: NOW };
	const board = [{ ...ref('a'), role: 'other' as const, note: '' }, { ...ref('b'), role: 'other' as const, note: '' }];
	const sent = (setup: Partial<ChatMessageEntry['setup']>): ChatMessageEntry => ({ ...message(), setup: { ...message().setup, ...setup } });
	const live = () => true;

	it('starts a new shot with only the references the message sent', () => {
		const s = blank({ working: { kind: 'image', result: UID }, references: board, refsOff: [sha('a')], recipes: [mara] });
		const { session, missing } = change.restoreMessage(s, sent({ refIds: [sha('a')], recipes: [{ id: mara.id, version: 1 }] }), null, stamp);
		expect(session.working).toEqual({ kind: 'new-shot' });
		expect(session.refsOff).toEqual([sha('b'), sha('m')]);
		expect(session.restyle).toBeNull();
		expect(missing).toEqual({ refs: 0, recipes: 0 });
	});

	it('works on the same image, without counting it as a missing reference', () => {
		const m = sent({ working: { kind: 'image', result: UID }, refIds: [sha('c'), sha('d')] });
		const { session, missing } = change.restoreMessage(blank({ references: board }), m, sha('c'), stamp);
		expect(session.working).toEqual({ kind: 'image', result: UID });
		expect(missing).toEqual({ refs: 1, recipes: 0 });
	});

	it('restyles again only while the recipe is in the session', () => {
		const m = sent({ working: { kind: 'image', result: UID }, keep: [{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } }] });
		expect(change.restoreMessage(blank({ recipes: [mara] }), m, null, stamp).session.restyle).toBe(mara.id);
		const gone = change.restoreMessage(blank(), m, null, stamp);
		expect(gone.session.restyle).toBeNull();
		expect(gone.missing.recipes).toBe(1);
	});

	it('is undone, chat markers included', () => {
		const before = change.steer({ ...blank({ references: board, refsOff: [sha('b')], chat: [{ ...message(), result: UID }] }) }, { kind: 'image', result: OTHER }, stamp);
		const { session } = change.restoreMessage(before, sent({ refIds: [] }), null, stamp);
		expect(session).not.toEqual(before);
		expect(change.undoRestore({ ...session, newImage: { aspect: '16:9', resolution: '2K' } }, before, live, stamp)).toEqual(before);
	});

	it('undoes on the current image when the earlier one is gone, and drops references removed since', () => {
		const before = blank({ working: { kind: 'image', result: OTHER }, references: board, refsOff: [sha('a'), sha('b')] });
		const { session } = change.restoreMessage(before, sent({ working: { kind: 'image', result: UID } }), null, stamp);
		const undone = change.undoRestore(change.removeRef(session, sha('a')), before, (uid) => uid === UID, stamp);
		expect(undone.working).toEqual({ kind: 'image', result: UID });
		expect(undone.refsOff).toEqual([sha('b')]);
	});
});
