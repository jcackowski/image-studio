import { describe, expect, it } from 'vitest';
import { MAX_RECIPE_NAME_LENGTH, emptyContent, recipeAspects, recipeNameProblem, recipeProblem } from '#lib/recipe-rules.ts';
import type { RecipeContent } from '#lib/types.ts';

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
