import * as api from '#lib/data/api.ts';
import { ASPECT_INFO } from '#lib/config.ts';
import { makePreview } from '#lib/client/images.ts';
import { shortModel } from '#lib/client/format.ts';
import type { Composer } from '#lib/client/composer.svelte.ts';
import { contentFromSession, emptyContent, linesToDraft, recipeProblem } from '#lib/recipe-rules.ts';
import { refLabel } from '#lib/slug.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import type { Aspect, KeepItem, Recipe, Ref, SessionItem } from '#lib/types.ts';
import { emptyAspects, mergeDrafted } from './drafted-lines.ts';

/** An image that can be saved with the recipe: the working image, a board reference, or a recipe's reference. */
export interface RefChoice {
	id: string;
	label: string;
	/** Its file, for the thumbnail. */
	path: string;
	/** The working image's checksum, for its thumbnail; null for references. */
	sha256: string | null;
	/** Where it comes from, as shown under its name. */
	from: string;
	working: boolean;
	on: boolean;
}

/** "Subject, pose and style" from aspects, in the order given. */
export function aspectList(aspects: readonly Aspect[], lower = false): string {
	const names = aspects.map((a) => (lower ? ASPECT_INFO[a].label.toLowerCase() : ASPECT_INFO[a].label));
	return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * The Save as recipe dialog's state: the name and summary, the Always lines (recipe lines filled in, the parts kept
 * from the image left to draft or type), and which images go with it. Read from the session once, when it opens;
 * saving never changes the session.
 */
export class SaveRecipeState {
	name = $state('');
	summary = $state('');
	lines = $state<KeepItem[]>([]);
	refs = $state<RefChoice[]>([]);
	/** Set once the name was edited or Save pressed, so an empty name isn't flagged the moment the dialog opens. */
	touched = $state(false);

	/** The image the session's next message works on, or null. */
	readonly working: SessionItem | null;
	/** Drafting is offered when there is a working image and the session keeps something from it (or keeps nothing). */
	readonly canDraft: boolean;
	/** How many lines came from the session's recipes. */
	readonly fromRecipes: number;
	/** The settings saved as the recipe's defaults, in one line. */
	readonly alsoSaved: string;

	drafting = $state(false);
	draftStartedAt = $state<number | null>(null);
	/** What the last draft did, for the status line. */
	draftDone = $state('');
	draftError = $state('');

	saving = $state(false);
	error = $state('');

	readonly nameProblem = $derived.by(() => this.studio.recipeNameProblem(this.name));
	/** The aspects drafting would describe: lines with nothing written yet. */
	readonly toDraft = $derived(emptyAspects(this.lines));

	#open = true;

	constructor(
		readonly studio: StudioState,
		readonly c: Composer
	) {
		const session = c.session;
		const next = studio.nextMessage(c);
		this.working = next.working?.item ?? null;
		this.name = session.title;

		const { draft, fromRecipes } = linesToDraft(session);
		this.fromRecipes = fromRecipes.length;
		this.canDraft = this.working !== null && draft.length > 0;
		this.lines = [
			...fromRecipes.map((l) => ({ ...l })),
			...draft.filter((a) => !fromRecipes.some((l) => l.aspect === a)).map((aspect) => ({ aspect, detail: '' }))
		];

		const refs: RefChoice[] = [];
		const workingRef = next.working?.ref ?? null;
		if (next.working) {
			const item = next.working.item;
			refs.push({ id: next.working.ref, label: `Image #${item.seq}`, path: item.files[0], sha256: item.sha256[0], from: 'The working image', working: true, on: true });
		}
		const seen = new Set(workingRef ? [workingRef] : []);
		for (const r of session.references) {
			if (seen.has(r.id)) continue;
			seen.add(r.id);
			refs.push({ id: r.id, label: r.label, path: r.path, sha256: null, from: 'Board', working: false, on: !session.refsOff.includes(r.id) });
		}
		for (const recipe of session.recipes) {
			for (const r of recipe.references) {
				if (seen.has(r.id)) continue;
				seen.add(r.id);
				refs.push({ id: r.id, label: r.label, path: r.path, sha256: null, from: recipe.name, working: false, on: recipe.on && !session.refsOff.includes(r.id) });
			}
		}
		this.refs = refs;

		const model = studio.models.find((m) => m.id === session.target)?.name ?? (session.target ? shortModel(session.target) : '');
		const kept = session.keep.filter((k) => k.from.kind === 'image').map((k) => k.aspect);
		const parts = [
			model ? `image model ${model}` : 'no image model',
			session.aspect ? `aspect ${session.aspect}` : "the model's default aspect",
			session.resolution ? `resolution ${session.resolution}` : "the model's default resolution",
			kept.length ? `keeping ${aspectList(kept, true)} from the image` : 'nothing kept from the image'
		];
		this.alsoSaved = `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`;
	}

	/** The dialog closed: a draft still running is not used. */
	dispose() {
		this.#open = false;
	}

	/** Asks a free vision model to write the empty lines from the working image. Lines written meanwhile are kept. */
	async draft() {
		const item = this.working;
		const aspects = this.toDraft;
		if (!item || !this.canDraft || this.drafting || !aspects.length) return;
		this.drafting = true;
		this.draftStartedAt = Date.now();
		this.draftError = '';
		this.draftDone = `Drafting ${aspectList(aspects, true)} from #${item.seq}…`;
		try {
			const preview = await makePreview(await api.readImage(item.files[0], item.sha256[0]));
			const res = await api.draftRecipeLines({ id: item.sha256[0], preview }, aspects, this.c.workspace);
			if (!this.#open) return;
			if (!res.ok) {
				this.draftDone = '';
				this.draftError = `Couldn't draft the lines: ${res.message}`;
				return;
			}
			const { filled, kept } = mergeDrafted(this.lines, res.value);
			this.draftDone = filled.length
				? `Drafted ${aspectList(filled, true)} from #${item.seq}. Check ${filled.length === 1 ? 'it' : 'them'} before saving.${kept.length ? ` Kept what you wrote for ${aspectList(kept, true)}.` : ''}`
				: `The model didn't describe ${aspectList(aspects, true)}. Write ${aspects.length === 1 ? 'it' : 'them'} yourself, or try again.`;
		} catch (e) {
			if (!this.#open) return;
			this.draftDone = '';
			this.draftError = `Couldn't draft the lines: ${(e as Error).message}`;
		} finally {
			this.drafting = false;
			this.draftStartedAt = null;
		}
	}

	/**
	 * Checks the name and lines, adds the working image to refs/ if it is ticked, and writes the recipe. Returns it,
	 * or null with `nameProblem` or `error` saying why; nothing typed is lost either way.
	 */
	async save(): Promise<Recipe | null> {
		this.touched = true;
		this.error = '';
		if (this.nameProblem || this.saving) return null;
		const always = this.lines.map((l) => ({ aspect: l.aspect, detail: l.detail.trim() }));
		const problem = recipeProblem({ ...emptyContent(), always });
		if (problem) {
			this.error = problem;
			return null;
		}
		this.saving = true;
		try {
			const session = this.c.session;
			let workingRef: Ref | null = null;
			if (this.working && this.refs.some((r) => r.working && r.on)) {
				const info = await api.addOutputRef(this.c.workspace, this.working.files[0]);
				const label = refLabel(session.title) || refLabel(`Image #${this.working.seq}`);
				workingRef = { id: info.id, path: info.path, label, role: 'subject', note: '' };
			}
			const refIds = this.refs.filter((r) => !r.working && r.on).map((r) => r.id);
			const content = contentFromSession(session, { workingRef, refIds, always });
			const recipe = await api.createRecipe({
				name: this.name.trim(),
				summary: this.summary.trim(),
				content,
				from: { workspace: this.c.workspace, session: session.id }
			});
			await this.studio.loadRecipes();
			return recipe;
		} catch (e) {
			this.error = `Couldn't save the recipe: ${(e as Error).message}`;
			return null;
		} finally {
			this.saving = false;
		}
	}
}
