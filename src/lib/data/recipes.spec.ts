import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '#lib/data/api.ts';
import { readText } from '#lib/data/folder.ts';
import type { memoryFolder } from '#lib/data/folder-memory.ts';
import * as lib from '#lib/data/library.ts';
import {
	createRecipe,
	deleteRecipeForever,
	deleteTrashedRecipes,
	getRecipe,
	listRecipes,
	listTrashedRecipes,
	recipeExamples,
	restoreRecipe,
	restoreRecipeVersion,
	saveRecipe,
	trashRecipe
} from '#lib/data/recipes.ts';
import { memoryLibrary, recipeFile, resultMeta } from '#lib/data/test-library.ts';
import { FORMATS } from '#lib/types.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const sha = (c: string) => c.repeat(64);
const ref = (c: string) => ({ id: sha(c), path: `refs/${sha(c)}.png`, label: `${c}-ref`, role: 'subject' as const, note: '' });

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryLibrary();
	vi.useFakeTimers();
	vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const at = (time: string) => vi.setSystemTime(new Date(`2026-11-25T${time}Z`));
const fileOf = (id: string) => `recipes/${id}.json`;

describe('creating and reading recipes', () => {
	it('creates a recipe at version 1 with empty content where none is given, and reads it back', async () => {
		const r = await createRecipe({ name: '  Mara ', summary: ' A red-haired woman ', content: { always: [{ aspect: 'subject', detail: 'red hair' }] }, from: { workspace: 'default', session: 's_0123456789ab' } });
		expect(r.id).toMatch(/^rc_[a-f0-9]{12}$/);
		expect(r).toEqual(
			recipeFile('Mara', {
				id: r.id,
				summary: 'A red-haired woman',
				always: [{ aspect: 'subject', detail: 'red hair' }],
				from: { workspace: 'default', session: 's_0123456789ab' }
			})
		);
		expect(JSON.parse((await readText(folder, fileOf(r.id)))!)).toEqual(r);
		expect(await getRecipe(r.id)).toEqual(r);
		expect((await createRecipe({ name: 'Plain' })).from).toBeNull();
	});

	it('refuses a name already taken, trashed recipes included, and content that breaks the rules', async () => {
		const ink = await createRecipe({ name: 'Ink Wash' });
		await expect(createRecipe({ name: 'inkwash' })).rejects.toThrow('A recipe called "inkwash" already exists.');
		await trashRecipe(ink.id);
		await expect(createRecipe({ name: 'INK WASH' })).rejects.toThrow(/already exists/);
		await expect(createRecipe({ name: ' ' })).rejects.toThrow(/Enter a name/);
		await expect(createRecipe({ name: 'Two', content: { references: [ref('a'), ref('a')] } })).rejects.toThrow(/more than once/);
		expect((await listRecipes()).recipes).toEqual([]);
	});

	it('lists live recipes most recently changed first, and skips damaged files', async () => {
		const a = await createRecipe({ name: 'A' });
		at('11:00:00');
		const b = await createRecipe({ name: 'B' });
		at('12:00:00');
		await saveRecipe({ ...a, summary: 'changed' });
		await folder.write('recipes/rc_ffffffffffff.json', '{ not json');
		await folder.write('recipes/notes.txt', 'ignored');
		const { recipes, skipped } = await listRecipes();
		expect(recipes.map((r) => r.id)).toEqual([a.id, b.id]);
		expect(skipped).toEqual([{ path: 'recipes/rc_ffffffffffff.json', reason: expect.any(String) }]);
	});

	it('says plainly why a recipe cannot be had', async () => {
		await expect(getRecipe('rc_ffffffffffff')).rejects.toThrow('There is no recipe with the id "rc_ffffffffffff".');
		await expect(getRecipe('../x')).rejects.toThrow(/There is no recipe/);
		const r = await createRecipe({ name: 'Mara' });
		await trashRecipe(r.id);
		await expect(getRecipe(r.id)).rejects.toThrow(/in the trash/);
		await folder.write(fileOf(r.id), JSON.stringify({ ...r, format: FORMATS.recipe + 1 }));
		await expect(getRecipe(r.id)).rejects.toThrow(`The recipe file ${fileOf(r.id)} could not be read: it was made by another version of the app.`);
	});
});

describe('saving and versions', () => {
	it('adds a version when the content changes, keeping the stored content as the newest earlier version', async () => {
		const v1 = await createRecipe({ name: 'Mara', content: { always: [{ aspect: 'subject', detail: 'red hair' }] } });
		at('11:00:00');
		const v2 = await saveRecipe({ ...v1, notes: 'Barefoot.', version: 99, history: [] });
		expect(v2).toMatchObject({ version: 2, notes: 'Barefoot.', createdAt: v1.createdAt, updatedAt: '2026-11-25T11:00:00.000Z' });
		expect(v2.history).toEqual([{ always: v1.always, notes: '', references: [], starter: '', defaults: v1.defaults, version: 1, at: v1.updatedAt }]);
		at('12:00:00');
		const v3 = await saveRecipe({ ...v2, defaults: { ...v2.defaults, aspect: '2:3' } });
		expect(v3.version).toBe(3);
		expect(v3.history.map((h) => [h.version, h.at])).toEqual([
			[2, '2026-11-25T11:00:00.000Z'],
			[1, '2026-11-25T10:00:00.000Z']
		]);
		expect(await getRecipe(v1.id)).toEqual(v3);
	});

	it('keeps the version for a new name or summary alone, and checks the name against the others', async () => {
		const r = await createRecipe({ name: 'Mara' });
		await createRecipe({ name: 'Theo' });
		at('11:00:00');
		const renamed = await saveRecipe({ ...r, name: ' mara ', summary: 'A woman' });
		expect(renamed).toMatchObject({ name: 'mara', summary: 'A woman', version: 1, history: [], updatedAt: '2026-11-25T11:00:00.000Z' });
		await expect(saveRecipe({ ...renamed, name: 'THEO' })).rejects.toThrow(/already exists/);
		await expect(saveRecipe({ ...renamed, always: [{ aspect: 'pose', detail: '' }] })).rejects.toThrow(/Describe pose/);
	});

	it('refuses to save a recipe that is missing or in the trash', async () => {
		await expect(saveRecipe(recipeFile('Ghost', { id: 'rc_ffffffffffff' }))).rejects.toThrow(/There is no recipe/);
		const r = await createRecipe({ name: 'Mara' });
		await trashRecipe(r.id);
		await expect(saveRecipe(r)).rejects.toThrow(/in the trash/);
	});

	it('restores an earlier version as a new version, keeping every version', async () => {
		const v1 = await createRecipe({ name: 'Mara', content: { notes: 'one' } });
		at('11:00:00');
		const v2 = await saveRecipe({ ...v1, notes: 'two' });
		at('12:00:00');
		const v3 = await restoreRecipeVersion(v1.id, 1);
		expect(v3).toMatchObject({ version: 3, notes: 'one', updatedAt: '2026-11-25T12:00:00.000Z' });
		expect(v3.history.map((h) => [h.version, h.notes])).toEqual([
			[2, 'two'],
			[1, 'one']
		]);
		expect(v2.version).toBe(2);
		await expect(restoreRecipeVersion(v1.id, 3)).rejects.toThrow(/already the current one/);
		await expect(restoreRecipeVersion(v1.id, 7)).rejects.toThrow('This recipe has no version 7.');
	});
});

describe('the trash', () => {
	it('moves a recipe to the trash and back', async () => {
		const r = await createRecipe({ name: 'Mara' });
		at('11:00:00');
		await trashRecipe(r.id);
		expect((await listRecipes()).recipes).toEqual([]);
		expect(await listTrashedRecipes()).toEqual([{ ...r, trashedAt: '2026-11-25T11:00:00.000Z' }]);
		await expect(trashRecipe(r.id)).rejects.toThrow(/already in the trash/);
		await restoreRecipe(r.id);
		expect((await listRecipes()).recipes).toEqual([r]);
		await expect(restoreRecipe(r.id)).rejects.toThrow(/isn't in the trash/);
	});

	it('lists the most recently trashed first, and deletes for good only from the trash', async () => {
		const a = await createRecipe({ name: 'A', content: { references: [ref('a')] } });
		const b = await createRecipe({ name: 'B' });
		await expect(deleteRecipeForever(a.id)).rejects.toThrow(/Move the recipe to the trash/);
		await trashRecipe(a.id);
		at('11:00:00');
		await trashRecipe(b.id);
		expect((await listTrashedRecipes()).map((r) => r.id)).toEqual([b.id, a.id]);
		await folder.write(`refs/${sha('a')}.png`, PNG);
		await deleteRecipeForever(a.id);
		expect(await folder.size(fileOf(a.id))).toBeNull();
		expect(await folder.size(`refs/${sha('a')}.png`)).not.toBeNull();
		expect((await createRecipe({ name: 'A' })).name).toBe('A');
	});

	it('deletes every trashed recipe, and All trash counts and empties them', async () => {
		const a = await createRecipe({ name: 'A' });
		const b = await createRecipe({ name: 'B' });
		const live = await createRecipe({ name: 'Live' });
		await trashRecipe(a.id);
		expect(await deleteTrashedRecipes()).toBe(1);
		await trashRecipe(b.id);
		expect(await api.allTrashSummary()).toMatchObject({ recipes: 1, sessions: 0, results: 0 });
		expect(await api.emptyAllTrash()).toMatchObject({ recipes: 1, sessions: 0, results: 0 });
		expect(await listTrashedRecipes()).toEqual([]);
		expect((await listRecipes()).recipes).toEqual([live]);
	});
});

describe('recipeExamples', () => {
	it('lists the live images made with a recipe, newest first, and follows changes to the records', async () => {
		const id = 'rc_0123456789ab';
		const use = [{ id, version: 1 }];
		const first = await lib.saveOutputs([{ bytes: PNG }], resultMeta('First', { recipes: use }));
		at('11:00:00');
		const second = await lib.saveOutputs([{ bytes: PNG }], resultMeta('Second', { recipes: [{ id: 'rc_ffffffffffff', version: 2 }, ...use] }));
		await lib.saveOutputs([{ bytes: PNG }], resultMeta('Other', { recipes: [{ id: 'rc_ffffffffffff', version: 2 }] }));
		expect((await recipeExamples(id)).map((r) => r.uid)).toEqual([second.uid, first.uid]);
		await lib.trashResult('default', second.id);
		expect((await recipeExamples(id)).map((r) => r.uid)).toEqual([first.uid]);
		expect(await recipeExamples('rc_000000000000')).toEqual([]);
		await expect(recipeExamples('nope')).rejects.toThrow(/There is no recipe/);
	});
});
