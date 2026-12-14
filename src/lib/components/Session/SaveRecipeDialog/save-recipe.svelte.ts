import * as api from '#lib/data/api.ts';
import { ASPECT_INFO } from '#lib/config.ts';
import { makePreview } from '#lib/client/images.ts';
import { shortModel } from '#lib/client/format.ts';
import type { Composer } from '#lib/client/composer.svelte.ts';
import { contentFromSession, emptyContent, linesToDraft, recipeProblem } from '#lib/recipe-rules.ts';
import { refLabel } from '#lib/slug.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import { track } from '#lib/client/analytics.ts';
import type { Aspect, KeepItem, Recipe, Ref, SessionItem } from '#lib/types.ts';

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

/** The last rewrite, so it can be undone while the line still holds what the model wrote. */
interface Rewrite {
	aspect: Aspect;
	before: string;
	after: string;
}

/**
 * The Save as recipe dialog's state: the name and summary, the Always lines (recipe lines filled in, an empty
 * subject when no recipe covers it, each one written or updated from the working image on request), and which
 * images go with it. Read from the session once, when it opens; saving never changes the session.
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
	/** How many lines came from the session's recipes. */
	readonly fromRecipes: number;
	/** The settings saved as the recipe's defaults, in one line. */
	readonly alsoSaved: string;

	/** The aspect whose line is being rewritten, or null. */
	rewriting = $state<Aspect | null>(null);
	rewriteStartedAt = $state<number | null>(null);
	/** What the last rewrite did, for the status line. */
	rewriteDone = $state('');
	rewriteError = $state('');
	#last = $state<Rewrite | null>(null);

	saving = $state(false);
	error = $state('');

	readonly nameProblem = $derived.by(() => this.studio.recipeNameProblem(this.name));
	/** True while the last rewrite can be undone: its line is still there and holds what the model wrote. */
	readonly canUndo = $derived.by(() => {
		const last = this.#last;
		return last !== null && this.lines.some((l) => l.aspect === last.aspect && l.detail === last.after);
	});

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
				refs.push({ id: r.id, label: r.label, path: r.path, sha256: null, from: recipe.name, working: false, on: !session.refsOff.includes(r.id) });
			}
		}
		this.refs = refs;

		const model = studio.models.find((m) => m.id === session.target)?.name ?? (session.target ? shortModel(session.target) : '');
		const parts = [
			model ? `image model ${model}` : 'no image model',
			session.newImage.aspect ? `aspect ${session.newImage.aspect}` : "the model's default aspect",
			session.newImage.resolution ? `resolution ${session.newImage.resolution}` : "the model's default resolution"
		];
		this.alsoSaved = `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`;
	}

	/** The dialog closed: a draft still running is not used. */
	dispose() {
		this.#open = false;
	}

	/**
	 * Asks a free vision model to write the line for `aspect` from the working image, or to update the text it has
	 * so it matches the image. One line at a time; the line is locked meanwhile, and pressing again does nothing.
	 */
	async rewrite(aspect: Aspect) {
		const item = this.working;
		const line = this.lines.find((l) => l.aspect === aspect);
		if (!item || !line || this.rewriting || this.saving) return;
		const before = line.detail;
		const name = ASPECT_INFO[aspect].label.toLowerCase();
		const updating = before.trim() !== '';
		this.rewriting = aspect;
		this.rewriteStartedAt = Date.now();
		this.rewriteError = '';
		this.#last = null;
		this.rewriteDone = `${updating ? 'Updating' : 'Writing'} ${name} from #${item.seq}…`;
		try {
			const preview = await makePreview(await api.readImage(item.files[0], item.sha256[0]));
			const res = await api.rewriteRecipeLine({ id: item.sha256[0], preview }, aspect, before, this.c.workspace, this.c.session.id);
			if (!this.#open) return;
			if (!res.ok) {
				this.rewriteDone = '';
				this.rewriteError = `Couldn't ${updating ? 'update' : 'write'} ${name}: ${res.message}`;
				return;
			}
			// The line may have been removed meanwhile; then there is nothing to put the text in.
			const target = this.lines.find((l) => l.aspect === aspect);
			if (!target) {
				this.rewriteDone = '';
				return;
			}
			target.detail = res.value;
			this.#last = { aspect, before, after: res.value };
			this.rewriteDone =
				res.value === before.trim()
					? `${ASPECT_INFO[aspect].label} already matches #${item.seq}.`
					: `${updating ? 'Updated' : 'Wrote'} ${name} from #${item.seq}. Check it before saving.`;
		} catch (e) {
			if (!this.#open) return;
			this.rewriteDone = '';
			this.rewriteError = `Couldn't ${updating ? 'update' : 'write'} ${name}: ${(e as Error).message}`;
		} finally {
			this.rewriting = null;
			this.rewriteStartedAt = null;
		}
	}

	/** Puts back what the last rewritten line said before, while it still holds what the model wrote; returns its aspect. */
	undoRewrite(): Aspect | null {
		const last = this.#last;
		if (!last || !this.canUndo) return null;
		const line = this.lines.find((l) => l.aspect === last.aspect && l.detail === last.after);
		if (line) line.detail = last.before;
		this.#last = null;
		this.rewriteDone = `Put back what ${ASPECT_INFO[last.aspect].label.toLowerCase()} said before.`;
		return last.aspect;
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
				const label = refLabel(this.name) || refLabel(`Image #${this.working.seq}`);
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
			track('create_recipe', { source: 'session' });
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
