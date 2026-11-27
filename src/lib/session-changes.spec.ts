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
	references: [{ ...ref('m'), role: 'subject', note: '' }],
	keepFromImage: []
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
	it('starts a new shot with nothing kept and empty fields', () => {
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
		defaults: { target: 'google/gemini-nano-banana-2.1', aspect: '2:3', resolution: '', keepFromImage: ['pose'] }
	});
	const theo: Recipe = recipeFile('Theo', { id: INK, always: [{ aspect: 'subject', detail: 'grey beard' }], references: [{ ...ref('t'), role: 'subject', note: '' }] });
	const subjectFrom = (s: Session) => s.keep.filter((e) => e.aspect === 'subject').map((e) => e.from);

	it('copies a recipe into the session and keeps the aspects it covers from it', () => {
		const s = change.addRecipe(blank(), maraRecipe);
		expect(s.recipes).toEqual([
			{ id: MARA, version: 2, name: 'Mara', always: maraRecipe.always, notes: 'Barefoot.', references: maraRecipe.references, keepFromImage: ['pose'] }
		]);
		expect(s.keep).toEqual([
			{ aspect: 'subject', from: { kind: 'recipe', id: MARA } },
			{ aspect: 'style', from: { kind: 'recipe', id: MARA } }
		]);
		expect(s.recipes[0].references).not.toBe(maraRecipe.references);
	});

	it('keeps the subject from several recipes, and replaces the image as its source', () => {
		let s = change.resultSaved(blank(), UID);
		expect(subjectFrom(s)).toEqual([{ kind: 'image' }]);
		s = change.addRecipe(change.addRecipe(s, maraRecipe), theo);
		expect(subjectFrom(s)).toEqual([
			{ kind: 'recipe', id: MARA },
			{ kind: 'recipe', id: INK }
		]);
	});

	it('replaces the copy with a newer version in place and applies its aspects again', () => {
		let s = change.addRecipe(change.addRecipe(blank(), maraRecipe), theo);
		s = change.setRefOn(s, sha('m'), false);
		s = change.setKeepSource(s, 'style', null);
		const newer = { ...maraRecipe, version: 3, always: [{ aspect: 'subject' as const, detail: 'red hair, scar' }, { aspect: 'lighting' as const, detail: 'dusk' }], references: [{ ...ref('n'), role: 'subject' as const, note: '' }] };
		s = change.addRecipe(s, newer);
		expect(s.recipes.map((r) => [r.id, r.version])).toEqual([
			[MARA, 3],
			[INK, 1]
		]);
		expect(s.keep.filter((e) => e.from.kind === 'recipe' && e.from.id === MARA).map((e) => e.aspect)).toEqual(['subject', 'lighting']);
		expect(s.refsOff).toEqual([]);
		expect(() => change.addRecipe(s, { ...theo, trashedAt: NOW })).toThrow(/in the trash/);
	});

	it('removes a recipe, its Keep entries and its left-out references, unless the board has them', () => {
		let s = change.addRecipe(change.addRef(blank(), ref('m')), maraRecipe);
		s = change.addRecipe(s, theo);
		s = change.setRefOn(change.setRefOn(s, sha('m'), false), sha('t'), false);
		const without = change.removeRecipe(s, INK);
		expect(without.recipes.map((r) => r.id)).toEqual([MARA]);
		expect(subjectFrom(without)).toEqual([{ kind: 'recipe', id: MARA }]);
		expect(without.refsOff).toEqual([sha('m')]);
		const none = change.removeRecipe(without, MARA);
		expect(none.keep).toEqual([]);
		expect(none.refsOff).toEqual([sha('m')]);
		expect(() => change.removeRecipe(none, MARA)).toThrow(/not in the session/);
	});

	it('sets up a new session from a recipe: its Keep, its default settings, and its name', () => {
		const s = change.sessionFromRecipe(change.setResolution(blank(), '2K'), maraRecipe);
		expect(s).toMatchObject({ title: 'Mara', named: false, target: 'google/gemini-nano-banana-2.1', aspect: '2:3', resolution: '2K' });
		expect(s.recipes.map((r) => r.id)).toEqual([MARA]);
		expect(s.keep.map((e) => e.aspect)).toEqual(['subject', 'style']);
		const named = change.sessionFromRecipe(change.setTitle(blank(), 'Mine', true), maraRecipe);
		expect(named).toMatchObject({ title: 'Mine', named: true });
	});

	it("keeps the recipe's keepFromImage aspects from the first image beside the recipe aspects", () => {
		const s = change.resultSaved(change.sessionFromRecipe(blank(), maraRecipe), UID);
		expect(s.keep).toEqual([
			{ aspect: 'subject', from: { kind: 'recipe', id: MARA } },
			{ aspect: 'pose', from: { kind: 'image' } },
			{ aspect: 'style', from: { kind: 'recipe', id: MARA } }
		]);
	});
});

describe('the first image with recipes', () => {
	const recipe = recipeFile('Mara', {
		always: [{ aspect: 'subject', detail: 'red hair' }],
		defaults: { target: '', aspect: '', resolution: '', keepFromImage: ['subject', 'lighting', 'style'] }
	});

	it('keeps what the recipes ask for from the first image, except aspects a recipe already keeps', () => {
		const s = change.resultSaved(change.addRecipe(blank(), recipe), UID);
		expect(s.recipes[0].keepFromImage).toEqual(['subject', 'lighting', 'style']);
		expect(s.keep).toEqual([
			{ aspect: 'subject', from: { kind: 'recipe', id: recipe.id } },
			{ aspect: 'lighting', from: { kind: 'image' } },
			{ aspect: 'style', from: { kind: 'image' } }
		]);
	});

	it('keeps the default subject when the recipes ask for nothing', () => {
		const plain = recipeFile('Ink', { always: [{ aspect: 'style', detail: 'ink wash' }] });
		const s = change.resultSaved(change.addRecipe(blank(), plain), UID);
		expect(s.keep).toEqual([
			{ aspect: 'subject', from: { kind: 'image' } },
			{ aspect: 'style', from: { kind: 'recipe', id: plain.id } }
		]);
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
		expect(s.keep).toEqual([]);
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
	/** Working on UID, keeping the default aspects plus style from it. */
	const working = () => change.setKeepSource(change.resultSaved(blank(), UID), 'style', { kind: 'image' });

	it('restyles the working image: ticked aspects switch to the recipe, the rest stay', () => {
		const before = working();
		const s = change.applyRecipe(before, ink, { kind: 'restyle', aspects: ['style'] });
		expect(s.working).toEqual({ kind: 'image', result: UID });
		expect(s.keep.find((e) => e.aspect === 'style')?.from).toEqual({ kind: 'recipe', id: ink.id });
		expect(s.keep.some((e) => e.aspect === 'colour')).toBe(false);
		expect(s.keep.filter((e) => e.from.kind === 'image').map((e) => e.aspect)).toEqual(before.keep.filter((e) => e.aspect !== 'style').map((e) => e.aspect));
		expect(s.recipes.map((r) => [r.name, r.version])).toEqual([['Ink wash', 3]]);
		expect(s.chat).toEqual(before.chat);
	});

	it('ignores ticked aspects the recipe has no line for, and needs an image to restyle', () => {
		const s = change.applyRecipe(working(), ink, { kind: 'restyle', aspects: ['subject', 'colour'] });
		expect(s.keep.filter((e) => e.from.kind === 'recipe').map((e) => e.aspect)).toEqual(['colour']);
		expect(() => change.applyRecipe(blank(), ink, { kind: 'restyle', aspects: ['style'] })).toThrow(/no image/);
	});

	it('starts a new shot with the recipe: nothing kept from the image, all its aspects on', () => {
		const s = change.applyRecipe(working(), ink, { kind: 'new-shot' });
		expect(s.working).toEqual({ kind: 'new-shot' });
		expect(s.keep).toEqual([
			{ aspect: 'colour', from: { kind: 'recipe', id: ink.id } },
			{ aspect: 'style', from: { kind: 'recipe', id: ink.id } }
		]);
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

	it('replaces the copy with the new version and applies its aspects again', () => {
		const s = change.useRecipeVersion(change.resultSaved(change.addRecipe(blank(), v1), UID), v2);
		expect(s.recipes.map((r) => [r.version, r.always.length, r.references[0].id])).toEqual([[2, 2, sha('n')]]);
		expect(s.keep.filter((e) => e.from.kind === 'recipe').map((e) => e.aspect)).toEqual(['subject', 'style']);
		expect(s.chat).toEqual([]);
		expect(() => change.useRecipeVersion(blank(), v2)).toThrow(/not in the session/);
	});
});
