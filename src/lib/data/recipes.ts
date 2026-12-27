import { emptyContent, recipeNameProblem, recipeProblem } from '#lib/recipe-rules.ts';
import { FORMATS } from '#lib/types.ts';
import type { OutputSidecar, Recipe, RecipeContent, SkippedFile } from '#lib/types.ts';
import { folder, queued } from '#lib/data/context.ts';
import { readText, writeJson } from '#lib/data/folder.ts';
import { randomHex } from '#lib/data/hash.ts';
import { recordsWithRecipe } from '#lib/data/records.ts';
import { checkRecipe } from '#lib/data/validate.ts';

/*
 * The recipe store: one file per recipe, recipes/<id>.json, library-wide. Every save that changes a recipe's
 * content keeps the stored content as an earlier version. Reference images stay in refs/, shared with sessions.
 */

const DIR = 'recipes';
const ID = /^rc_[a-f0-9]{12}$/;
const fileOf = (id: string) => `${DIR}/${id}.json`;
const newId = () => `rc_${randomHex(6)}`;

const IN_TRASH = 'That recipe is in the trash. Restore it from All trash to use it.';

/** Checks a recipe and writes its file; returns it as checked. Not queued: callers already run inside the folder queue. */
async function write(r: Recipe): Promise<Recipe> {
	const checked = checkRecipe(r, r.id);
	await writeJson(folder(), fileOf(r.id), checked);
	return checked;
}

/** Reads one recipe, trashed or not. Not queued, so queued callers can use it. */
async function read(id: string): Promise<Recipe> {
	if (!ID.test(id)) throw new Error(`There is no recipe with the id "${id}".`);
	const text = await readText(folder(), fileOf(id));
	if (text === null) throw new Error(`There is no recipe with the id "${id}".`);
	try {
		return checkRecipe(JSON.parse(text), id);
	} catch (e) {
		throw new Error(`The recipe file ${fileOf(id)} could not be read: ${(e as Error).message}.`);
	}
}

/** Every readable recipe file, trashed or not; a damaged one is left out and named in `skipped`, with a console warning. */
async function readAll(): Promise<{ recipes: Recipe[]; skipped: SkippedFile[] }> {
	const f = folder();
	const recipes: Recipe[] = [];
	const skipped: SkippedFile[] = [];
	for (const entry of await f.list(DIR)) {
		const id = entry.name.replace(/\.json$/, '');
		if (entry.kind !== 'file' || !entry.name.endsWith('.json') || !ID.test(id)) continue;
		try {
			const text = await readText(f, fileOf(id));
			if (text !== null) recipes.push(checkRecipe(JSON.parse(text), id));
		} catch (e) {
			console.warn(`Skipped the damaged recipe file ${fileOf(id)}: ${(e as Error).message}`);
			skipped.push({ path: fileOf(id), reason: (e as Error).message });
		}
	}
	return { recipes, skipped };
}

function nameCheck(name: string, all: Recipe[], exceptId?: string): void {
	const problem = recipeNameProblem(name, all, exceptId);
	if (problem) throw new Error(problem);
}

function contentCheck(content: RecipeContent): void {
	const problem = recipeProblem(content);
	if (problem) throw new Error(problem);
}

/** A recipe's content alone, in a fixed shape, so two can be compared. */
function contentOf(r: RecipeContent): RecipeContent {
	const d = r.defaults;
	return {
		always: r.always.map((l) => ({ aspect: l.aspect, detail: l.detail })),
		notes: r.notes,
		references: r.references.map((x) => ({ id: x.id, path: x.path, label: x.label, role: x.role, note: x.note })),
		starter: r.starter,
		defaults: { target: d.target, aspect: d.aspect, resolution: d.resolution }
	};
}

const sameContent = (a: RecipeContent, b: RecipeContent) => JSON.stringify(contentOf(a)) === JSON.stringify(contentOf(b));

/** Points recipes saved from a session, trashed or not, at the workspace it moved to. Not queued. */
export async function refileRecipesFrom(workspace: string, session: string, to: string): Promise<void> {
	for (const r of (await readAll()).recipes) {
		if (r.from?.session === session && r.from.workspace === workspace) await write({ ...r, from: { workspace: to, session } });
	}
}

/** The recipes not in the trash, most recently changed first, and any recipe files that couldn't be read. */
export async function listRecipes(): Promise<{ recipes: Recipe[]; skipped: SkippedFile[] }> {
	const { recipes, skipped } = await readAll();
	return { recipes: recipes.filter((r) => !r.trashedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), skipped };
}

/** Recipes in the trash, most recently deleted first. */
export async function listTrashedRecipes(): Promise<Recipe[]> {
	return (await readAll()).recipes.filter((r) => r.trashedAt).sort((a, b) => b.trashedAt!.localeCompare(a.trashedAt!));
}

/** One recipe; throws when it doesn't exist, is in the trash, or its file is damaged. */
export async function getRecipe(id: string): Promise<Recipe> {
	const r = await read(id);
	if (r.trashedAt) throw new Error(IN_TRASH);
	return r;
}

/** Creates a recipe at version 1 with no earlier versions; content not given starts empty (see emptyContent). */
export function createRecipe(init: {
	name: string;
	summary?: string;
	content?: Partial<RecipeContent>;
	from?: { workspace: string; session: string } | null;
}): Promise<Recipe> {
	return queued(async () => {
		const { recipes } = await readAll();
		nameCheck(init.name, recipes);
		const content = { ...emptyContent(), ...init.content };
		contentCheck(content);
		const taken = new Set((await folder().list(DIR)).map((e) => e.name));
		let id = newId();
		while (taken.has(`${id}.json`)) id = newId();
		const now = new Date().toISOString();
		return write({
			format: FORMATS.recipe,
			id,
			name: init.name.trim(),
			summary: (init.summary ?? '').trim(),
			createdAt: now,
			updatedAt: now,
			trashedAt: null,
			version: 1,
			...contentOf(content),
			history: [],
			from: init.from ?? null
		});
	});
}

/**
 * Saves a recipe's name, summary and content, stamping `updatedAt`; returns what was written. When the content
 * differs from what is stored, the stored content becomes the newest earlier version (with its version and the
 * time it was saved) and the version goes up by one; a new name or summary alone keeps the version. Its id,
 * creation time, origin and earlier versions are kept from the file, which must exist and not be in the trash.
 */
export function saveRecipe(recipe: Recipe): Promise<Recipe> {
	return queued(async () => {
		const stored = await read(recipe.id);
		if (stored.trashedAt || recipe.trashedAt) throw new Error(IN_TRASH);
		nameCheck(recipe.name, (await readAll()).recipes, recipe.id);
		contentCheck(recipe);
		const changed = !sameContent(recipe, stored);
		return write({
			...stored,
			name: recipe.name.trim(),
			summary: recipe.summary.trim(),
			updatedAt: new Date().toISOString(),
			...contentOf(recipe),
			version: changed ? stored.version + 1 : stored.version,
			history: changed ? [{ ...contentOf(stored), version: stored.version, at: stored.updatedAt }, ...stored.history] : stored.history
		});
	});
}

/** Makes an earlier version's content current again, as a new version; every earlier version is kept. */
export function restoreRecipeVersion(id: string, version: number): Promise<Recipe> {
	return queued(async () => {
		const stored = await read(id);
		if (stored.trashedAt) throw new Error(IN_TRASH);
		if (version === stored.version) throw new Error(`Version ${version} is already the current one.`);
		const old = stored.history.find((h) => h.version === version);
		if (!old) throw new Error(`This recipe has no version ${version}.`);
		return write({
			...stored,
			updatedAt: new Date().toISOString(),
			...contentOf(old),
			version: stored.version + 1,
			history: [{ ...contentOf(stored), version: stored.version, at: stored.updatedAt }, ...stored.history]
		});
	});
}

/** Moves a recipe to the trash. Sessions that use it keep their copy. */
export function trashRecipe(id: string): Promise<void> {
	return queued(async () => {
		const r = await read(id);
		if (r.trashedAt) throw new Error('That recipe is already in the trash.');
		await write({ ...r, trashedAt: new Date().toISOString() });
	});
}

/** Brings a recipe back from the trash. */
export function restoreRecipe(id: string): Promise<void> {
	return queued(async () => {
		const r = await read(id);
		if (!r.trashedAt) throw new Error("That recipe isn't in the trash.");
		await write({ ...r, trashedAt: null });
	});
}

/** Permanently deletes a recipe in the trash, which frees its name. Its reference images stay in refs/. */
export function deleteRecipeForever(id: string): Promise<void> {
	return queued(async () => {
		const r = await read(id);
		if (!r.trashedAt) throw new Error('Move the recipe to the trash before deleting it forever.');
		await folder().remove(fileOf(id));
	});
}

/** Permanently deletes every recipe in the trash. Returns how many. */
export function deleteTrashedRecipes(): Promise<number> {
	return queued(async () => {
		const trashed = (await readAll()).recipes.filter((r) => r.trashedAt);
		for (const r of trashed) await folder().remove(fileOf(r.id));
		return trashed.length;
	});
}

/** The images made while a recipe was on that aren't in the trash, newest first. */
export async function recipeExamples(id: string): Promise<OutputSidecar[]> {
	if (!ID.test(id)) throw new Error(`There is no recipe with the id "${id}".`);
	return (await recordsWithRecipe(id)).filter((r) => !r.trashedAt);
}
