import * as api from '#lib/data/api.ts';
import { makePreview } from '#lib/client/images.ts';
import type { Composer } from '#lib/client/composer.svelte.ts';
import { recipeProblem } from '#lib/recipe-rules.ts';
import { refLabel } from '#lib/slug.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import { useRecipeVersion } from '#lib/components/Session/session-actions.ts';
import { aspectList } from '#lib/components/Session/SaveRecipeDialog/save-recipe.svelte.ts';
import type { Aspect, KeepItem, Recipe, Ref, SessionItem } from '#lib/types.ts';
import { applyRedraft } from './redraft.ts';

/**
 * The Update recipe dialog's state: the recipe as saved, its Always lines to edit (redrafted from the working image
 * on request), which of its references to keep, and whether to add the working image. Saving writes a new version
 * of the recipe, then this session uses it.
 */
export class UpdateRecipeState {
	/** The new Always lines, starting as the saved ones. */
	lines = $state<KeepItem[]>([]);
	/** The recipe's references, each kept or not. */
	refs = $state<{ ref: Ref; on: boolean }[]>([]);
	/** Adds the working image to the recipe as a subject reference. */
	addWorking = $state(false);

	/** The image the session's next message works on, or null. */
	readonly working: SessionItem | null;

	drafting = $state(false);
	draftStartedAt = $state<number | null>(null);
	draftDone = $state('');
	draftError = $state('');
	saving = $state(false);
	error = $state('');

	#open = true;

	constructor(
		readonly studio: StudioState,
		readonly c: Composer,
		/** The recipe as saved in the library, which may be newer than the session's copy. */
		readonly saved: Recipe
	) {
		this.working = studio.nextMessage(c).working?.item ?? null;
		this.lines = saved.always.map((l) => ({ ...l }));
		this.refs = saved.references.map((ref) => ({ ref, on: true }));
	}

	/** The aspects a redraft describes: those with a line, or subject when there are none. */
	get toDraft(): Aspect[] {
		return this.lines.length ? this.lines.map((l) => l.aspect) : ['subject'];
	}

	dispose() {
		this.#open = false;
	}

	/** Asks a free vision model to describe the lines' aspects from the working image; lines edited meanwhile are kept. */
	async redraft() {
		const item = this.working;
		if (!item || this.drafting) return;
		const aspects = this.toDraft;
		if (!this.lines.length) this.lines.push({ aspect: 'subject', detail: '' });
		const before = new Map(this.lines.map((l) => [l.aspect, l.detail]));
		this.drafting = true;
		this.draftStartedAt = Date.now();
		this.draftError = '';
		this.draftDone = `Redrafting ${aspectList(aspects, true)} from #${item.seq}…`;
		try {
			const preview = await makePreview(await api.readImage(item.files[0], item.sha256[0]));
			const res = await api.draftRecipeLines({ id: item.sha256[0], preview }, aspects, this.c.workspace);
			if (!this.#open) return;
			if (!res.ok) {
				this.draftDone = '';
				this.draftError = `Couldn't redraft the lines: ${res.message}`;
				return;
			}
			const { replaced, kept } = applyRedraft(this.lines, before, res.value);
			this.draftDone = replaced.length
				? `Redrafted ${aspectList(replaced, true)} from #${item.seq}. Compare with the saved lines before saving.${kept.length ? ` Kept your edits to ${aspectList(kept, true)}.` : ''}`
				: `The model didn't describe ${aspectList(aspects, true)}. Edit the lines yourself, or try again.`;
		} catch (e) {
			if (!this.#open) return;
			this.draftDone = '';
			this.draftError = `Couldn't redraft the lines: ${(e as Error).message}`;
		} finally {
			this.drafting = false;
			this.draftStartedAt = null;
		}
	}

	/**
	 * Writes the new version (the working image added to refs/ first, if ticked), reloads the recipe list and switches
	 * this session to it. Returns the saved recipe and whether its content changed, or null with `error` saying why.
	 */
	async save(): Promise<{ recipe: Recipe; changed: boolean } | null> {
		this.error = '';
		if (this.saving) return null;
		const always = this.lines.map((l) => ({ aspect: l.aspect, detail: l.detail.trim() }));
		const references = this.refs.filter((r) => r.on).map((r) => r.ref);
		const problem = recipeProblem({ ...this.saved, always, references });
		if (problem) {
			this.error = problem;
			return null;
		}
		this.saving = true;
		try {
			if (this.addWorking && this.working) {
				const info = await api.addOutputRef(this.c.workspace, this.working.files[0]);
				if (!references.some((r) => r.id === info.id)) {
					const label = refLabel(`${this.c.session.title} ${this.working.seq}`) || `image-${this.working.seq}`;
					references.push({ id: info.id, path: info.path, label, role: 'subject', note: '' });
				}
			}
			const recipe = await api.saveRecipe({ ...this.saved, always, references });
			await this.studio.loadRecipes();
			const changed = recipe.version !== this.saved.version;
			const copy = this.c.session.recipes.find((r) => r.id === recipe.id);
			if (copy && copy.version !== recipe.version) await useRecipeVersion(this.studio, this.c, recipe, true);
			return { recipe, changed };
		} catch (e) {
			this.error = `Couldn't save the recipe: ${(e as Error).message}`;
			return null;
		} finally {
			this.saving = false;
		}
	}
}
