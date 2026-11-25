import { describe, expect, it } from 'vitest';
import { MAX_RECIPE_NAME_LENGTH, contentFromSession, emptyContent, linesToDraft, recipeAspects, recipeNameProblem, recipeProblem } from '#lib/recipe-rules.ts';
import { blankSession, type SessionInit } from '#lib/session-changes.ts';
import type { KeepItem, RecipeContent, Ref, Session, SessionRecipe } from '#lib/types.ts';

const sha = (c: string) => c.repeat(64);
const ref = (c: string) => ({ id: sha(c), path: `refs/${sha(c)}.png`, label: c, role: 'subject' as const, note: '' });
const content = (changes: Partial<RecipeContent> = {}): RecipeContent => ({ ...emptyContent(), ...changes });

describe('recipeNameProblem', () => {
	const others = [
		{ id: 'rc_000000000001', name: 'Ink Wash' },
		{ id: 'rc_000000000002', name: 'Mara' }
	];

	it('needs a name of at most 60 characters', () => {
		expect(recipeNameProblem('   ', others)).toMatch(/Enter a name/);
		expect(recipeNameProblem('x'.repeat(MAX_RECIPE_NAME_LENGTH + 1), others)).toMatch(/at most 60/);
		expect(recipeNameProblem(`  ${'x'.repeat(MAX_RECIPE_NAME_LENGTH)}  `, others)).toBeNull();
	});

	it('refuses a name taken by another recipe, ignoring case and spaces, but not its own', () => {
		expect(recipeNameProblem(' inkwash ', others)).toBe('A recipe called "inkwash" already exists.');
		expect(recipeNameProblem('MARA', others)).toMatch(/already exists/);
		expect(recipeNameProblem('mara', others, 'rc_000000000002')).toBeNull();
		expect(recipeNameProblem('Theo', others)).toBeNull();
	});
});

describe('recipeProblem', () => {
	it('accepts empty content and well-formed lines', () => {
		expect(recipeProblem(emptyContent())).toBeNull();
		expect(
			recipeProblem(content({ always: [{ aspect: 'subject', detail: 'red hair' }, { aspect: 'style', detail: 'ink' }], references: [ref('a'), ref('b')], defaults: { target: '', aspect: '', resolution: '', keepFromImage: ['pose', 'lighting'] } }))
		).toBeNull();
	});

	it('refuses unknown aspects, two lines for one aspect, and empty lines', () => {
		expect(recipeProblem(content({ always: [{ aspect: 'mood' as never, detail: 'x' }] }))).toMatch(/Unknown aspect "mood"/);
		expect(recipeProblem(content({ always: [{ aspect: 'subject', detail: 'a' }, { aspect: 'subject', detail: 'b' }] }))).toBe('Subject has more than one Always line.');
		expect(recipeProblem(content({ always: [{ aspect: 'lighting', detail: '  ' }] }))).toBe('Describe lighting or remove its line.');
	});

	it('refuses a reference twice and bad aspects to keep from the image', () => {
		expect(recipeProblem(content({ references: [ref('a'), ref('a')] }))).toMatch(/more than once/);
		const defaults = (keepFromImage: string[]) => ({ target: '', aspect: '', resolution: '', keepFromImage: keepFromImage as never });
		expect(recipeProblem(content({ defaults: defaults(['mood']) }))).toMatch(/Unknown aspect "mood" to keep/);
		expect(recipeProblem(content({ defaults: defaults(['pose', 'pose']) }))).toMatch(/listed more than once/);
	});
});

describe('recipeAspects', () => {
	it('lists the aspects with a description, in aspect order', () => {
		expect(recipeAspects({ always: [{ aspect: 'style', detail: 'ink' }, { aspect: 'subject', detail: 'Mara' }, { aspect: 'pose', detail: ' ' }] })).toEqual(['subject', 'style']);
	});
});

const IMAGE = 'r_0123456789abcdef';
const session = (init: SessionInit = {}): Session =>
	blankSession('default', 's_0123456789ab', '2026-11-25T12:00:00.000Z', { target: 'google/gemini-nano-banana-2.1', aspect: '16:9', resolution: '2K', ...init });
const sessionRecipe = (id: string, always: KeepItem[], references: Ref[] = []): SessionRecipe => ({
	id,
	version: 1,
	name: id,
	always,
	notes: '',
	references,
	keepFromImage: [],
	on: true
});

describe('contentFromSession', () => {
	const mara = sessionRecipe('rc_00000000000a', [{ aspect: 'subject', detail: 'Mara' }], [ref('c'), ref('d')]);
	const s = session({
		working: { kind: 'image', result: IMAGE },
		references: [ref('a'), ref('b')],
		recipes: [mara],
		keep: [
			{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } },
			{ aspect: 'lighting', from: { kind: 'image' } },
			{ aspect: 'pose', from: { kind: 'image' } }
		]
	});

	it('puts the working image first, then the chosen board and recipe references, each once', () => {
		const c = contentFromSession(s, { workingRef: ref('w'), refIds: [ref('d').id, ref('a').id, ref('w').id], always: [] });
		expect(c.references.map((r) => r.label)).toEqual(['w', 'a', 'd']);
		expect(contentFromSession(s, { workingRef: null, refIds: [], always: [] }).references).toEqual([]);
	});

	it('keeps one line per aspect in aspect order and drops empty ones', () => {
		const always: KeepItem[] = [
			{ aspect: 'style', detail: ' ink wash ' },
			{ aspect: 'lighting', detail: '  ' },
			{ aspect: 'subject', detail: 'Mara' },
			{ aspect: 'subject', detail: 'Theo' }
		];
		expect(contentFromSession(s, { workingRef: null, refIds: [], always }).always).toEqual([
			{ aspect: 'subject', detail: 'Mara' },
			{ aspect: 'style', detail: 'ink wash' }
		]);
	});

	it('takes the session settings and the aspects kept from the image as defaults, with no notes or starter', () => {
		const c = contentFromSession(s, { workingRef: null, refIds: [], always: [] });
		expect(c).toMatchObject({ notes: '', starter: '', defaults: { target: 'google/gemini-nano-banana-2.1', aspect: '16:9', resolution: '2K', keepFromImage: ['pose', 'lighting'] } });
		expect(recipeProblem(c)).toBeNull();
	});
});

describe('linesToDraft', () => {
	it('drafts subject when nothing is kept', () => {
		expect(linesToDraft(session())).toEqual({ draft: ['subject'], fromRecipes: [] });
	});

	it('drafts aspects kept from the image and reuses lines of aspects kept from recipes', () => {
		const mara = sessionRecipe('rc_00000000000a', [{ aspect: 'subject', detail: 'Mara, red hair' }, { aspect: 'style', detail: 'ink wash' }]);
		const theo = sessionRecipe('rc_00000000000b', [{ aspect: 'subject', detail: ' Theo, grey beard ' }]);
		const s = session({
			working: { kind: 'image', result: IMAGE },
			recipes: [mara, theo],
			keep: [
				{ aspect: 'subject', from: { kind: 'recipe', id: theo.id } },
				{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } },
				{ aspect: 'lighting', from: { kind: 'image' } },
				{ aspect: 'style', from: { kind: 'recipe', id: mara.id } },
				{ aspect: 'camera', from: { kind: 'image' } }
			]
		});
		expect(linesToDraft(s)).toEqual({
			draft: ['camera', 'lighting'],
			fromRecipes: [
				{ aspect: 'subject', detail: 'Theo, grey beard; Mara, red hair' },
				{ aspect: 'style', detail: 'ink wash' }
			]
		});
	});

	it('drafts nothing from the image when every kept aspect comes from a recipe', () => {
		const mara = sessionRecipe('rc_00000000000a', [{ aspect: 'subject', detail: 'Mara' }]);
		const s = session({ recipes: [mara], keep: [{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } }] });
		expect(linesToDraft(s)).toEqual({ draft: [], fromRecipes: [{ aspect: 'subject', detail: 'Mara' }] });
	});
});
