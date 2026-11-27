<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import * as api from '#lib/data/api.ts';
	import { MAX_NAME_LENGTH } from '#lib/data/workspaces.ts';
	import { formatDateTime, plural } from '#lib/client/format.ts';
	import { isImageFile, makePreview } from '#lib/client/images.ts';
	import { thumbUrl } from '#lib/client/library-image.ts';
	import { routes } from '#lib/client/routes.ts';
	import { MAX_RECIPE_NAME_LENGTH, recipeAspects } from '#lib/recipe-rules.ts';
	import { refLabel } from '#lib/slug.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import HeadButton from '#lib/components/HeadButton.svelte';
	import NameDialog from '#lib/components/NameDialog.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { startFromRecipe } from '#lib/components/Session/session-actions.ts';
	import type { OutputSidecar, RefInfo, SessionItem } from '#lib/types.ts';
	import AlwaysLines from './AlwaysLines.svelte';
	import RecipeDefaults from './RecipeDefaults.svelte';
	import RecipeRefs from './RecipeRefs.svelte';
	import RecipeVersions from './RecipeVersions.svelte';
	import RefPickDialog from './RefPickDialog.svelte';
	import { RecipeEditorState } from './recipe.svelte.ts';

	/**
	 * One recipe's editor: name and summary, Always lines, notes, references, starter, defaults, the images made with
	 * it, and its versions. Changes stay in the page until Save, which writes a new version; leaving with unsaved
	 * changes asks first.
	 */
	interface Props {
		id: string;
	}

	let { id }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	let ed = $state<RecipeEditorState | null>(null);
	let examples = $state<OutputSidecar[]>([]);
	/** The session the recipe was saved from, when it still exists: its title and workspace. */
	let origin = $state<{ title: string; workspace: string; session: string } | null>(null);
	const originWorkspace = $derived(origin ? (studio.workspaces.find((w) => w.id === origin?.workspace)?.name ?? '') : '');
	/** Saving, restoring or adding references. */
	let working = $state(false);
	/** Set by Save when the content can't be saved; cleared by the next Save. */
	let saveError = $state('');
	let errorBox = $state<HTMLElement>();

	/** The open dialogs. */
	let renamingRef = $state<number | null>(null);
	let picking = $state(false);
	let askDelete = $state(false);
	let askRestore = $state<number | null>(null);
	let askLeave = $state<URL | null>(null);
	/** Set once leaving is confirmed (or the recipe was deleted), so the navigation isn't asked about again. */
	let leaving = false;

	const busy = $derived(working || studio.libBusy);
	const nameProblem = $derived(ed ? studio.recipeNameProblem(ed.draft.name, ed.saved.id) : null);
	const covered = $derived(ed ? recipeAspects(ed.draft) : []);

	onMount(async () => {
		try {
			const r = await api.getRecipe(id);
			if (r.trashedAt) throw new Error('It is in the trash. Restore it from All trash.');
			ed = new RecipeEditorState(r);
		} catch (e) {
			studio.sayError(`Couldn't open that recipe: ${(e as Error).message}`);
			leaving = true;
			await goto(routes.recipes, { replace: true });
			return;
		}
		const from = ed?.saved.from ?? null;
		const [found, session] = await Promise.all([api.recipeExamples(id).catch(() => []), from ? api.getSession(from.workspace, from.session).catch(() => null) : null]);
		examples = found;
		// A session that was deleted (or is in the trash) isn't named: the recipe no longer depends on it.
		if (from && session) origin = { title: session.title || 'Untitled session', ...from };
	});

	beforeNavigate((nav) => {
		if (leaving || !ed?.dirty) return;
		// Closing or reloading the tab: the browser asks on its own.
		if (nav.type === 'leave' || !nav.to) {
			nav.cancel();
			return;
		}
		nav.cancel();
		askLeave = nav.to.url;
	});

	async function save() {
		if (!ed || working) return;
		saveError = nameProblem ?? ed.contentProblem ?? '';
		if (saveError) {
			await tick();
			errorBox?.focus();
			return;
		}
		working = true;
		const before = ed.saved.version;
		try {
			const r = await api.saveRecipe(ed.toSave());
			ed.reset(r);
			await studio.loadRecipes();
			studio.say(r.version > before ? `Saved ${r.name} as version ${r.version}. Sessions already using it keep their copy.` : `Saved ${r.name}.`);
		} catch (e) {
			saveError = `Couldn't save: ${(e as Error).message}`;
			await tick();
			errorBox?.focus();
		} finally {
			working = false;
		}
	}

	function discard() {
		if (!ed) return;
		ed.reset(ed.saved);
		saveError = '';
		studio.say('Changes discarded.');
	}

	async function restore(version: number) {
		if (!ed) return;
		const r = await api.restoreRecipeVersion(ed.saved.id, version);
		ed.reset(r);
		saveError = '';
		await studio.loadRecipes();
		studio.say(`Restored version ${version} of ${r.name} as version ${r.version}.`);
	}

	async function trash() {
		if (!ed) return;
		leaving = true;
		try {
			await studio.trashRecipe(ed.saved);
		} catch (e) {
			leaving = false;
			throw e;
		}
	}

	async function leave(to: URL) {
		leaving = true;
		await goto(to);
	}

	async function start() {
		if (!ed || ed.dirty) return;
		working = true;
		try {
			await startFromRecipe(studio, ed.saved);
		} catch (e) {
			studio.sayError(`Couldn't start a session from ${ed.saved.name}: ${(e as Error).message}`);
		} finally {
			working = false;
		}
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key.toLowerCase() !== 's' || !(e.ctrlKey || e.metaKey) || document.querySelector('dialog[open]')) return;
		e.preventDefault();
		if (ed?.dirty) save();
	}

	// ---------- References ----------

	/** The label a pasted image has until a model names it; a rename before then is kept. */
	const PASTED_LABEL = 'pasted-image';

	function addRef(info: RefInfo, label: string, preview: string): boolean {
		if (!ed || ed.draft.references.some((r) => r.id === info.id)) return false;
		if (preview) ed.previews[info.id] = preview;
		ed.draft.references.push({ id: info.id, path: info.path, label: refLabel(label) || 'image', role: 'other', note: '' });
		return true;
	}

	async function addFiles(files: File[], pasted = false) {
		const images = files.filter(isImageFile);
		if (!images.length) {
			studio.sayError('Those files are not PNG, JPEG, WebP or GIF images.');
			return;
		}
		const toName: { id: string; preview: string }[] = [];
		let added = 0;
		working = true;
		try {
			for (const file of images) {
				const info = await api.addRefFile(file);
				const preview = await makePreview(file);
				if (!addRef(info, pasted ? PASTED_LABEL : file.name, preview)) continue;
				added += 1;
				if (pasted) toName.push({ id: info.id, preview });
			}
			const skipped = files.length - images.length;
			studio.say(
				added
					? `Added ${plural(added, 'reference')}. Save to keep ${added === 1 ? 'it' : 'them'}.${skipped ? ` Skipped ${plural(skipped, 'file')} that were not images.` : ''}`
					: 'Those images are already in the recipe.'
			);
		} catch (e) {
			studio.sayError((e as Error).message);
		} finally {
			working = false;
		}
		for (const ref of toName) void nameInBackground(ref);
	}

	/** Asks a free vision model to name a pasted reference, and uses the name if the label is still the placeholder. */
	async function nameInBackground(ref: { id: string; preview: string }) {
		try {
			const res = await api.nameRef(ref, studio.workspace);
			const r = ed?.draft.references.find((x) => x.id === ref.id);
			if (!res.ok || !r || r.label !== PASTED_LABEL) return;
			r.label = refLabel(res.value) || PASTED_LABEL;
		} catch {
			// The label stays pasted-image; Rename still works.
		}
	}

	function onPaste(e: ClipboardEvent) {
		if (!ed || busy || document.querySelector('dialog[open]')) return;
		const files = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
		if (!files.length) return;
		e.preventDefault();
		addFiles(files, true);
	}

	async function addResult(item: SessionItem, sessionTitle: string) {
		const info = await api.addOutputRef(studio.workspace, item.files[0]);
		const label = `${sessionTitle || 'image'} ${item.seq}`;
		studio.say(addRef(info, label, '') ? `Added #${item.seq} of ${sessionTitle || 'the session'}. Save to keep it.` : 'That image is already in the recipe.');
	}

	async function addSource(name: string) {
		const info = await api.addSourceRef(studio.workspace, name);
		const preview = await makePreview(await api.readImage(info.path));
		studio.say(addRef(info, name, preview) ? `Added ${name}. Save to keep it.` : `${name} is already in the recipe.`);
	}
</script>

<svelte:window onpaste={onPaste} {onkeydown} onfocus={() => studio.loadSource()} />

<View heading={ed ? ed.saved.name : 'Recipe'}>
	{#snippet actions()}
		{#if ed}
			<HeadButton icon="trash" label="Delete this recipe" text="Delete" disabled={busy} onclick={() => (askDelete = true)} />
		{/if}
	{/snippet}

	{#if ed}
		{@const draft = ed.draft}
		<div class="savebar" role="group" aria-label="Save">
			<p class="state" role="status">
				{#if ed.dirty}
					<span class="dot" aria-hidden="true"></span><strong>Unsaved changes</strong>
				{:else}
					<span>Saved as version {ed.saved.version}, {formatDateTime(ed.saved.updatedAt)}</span>
				{/if}
			</p>
			<span class="row">
				{#if ed.dirty}
					<button class="btn small" type="button" disabled={busy} onclick={discard}>Discard changes</button>
					<button class="btn primary" type="button" disabled={busy} onclick={save} aria-keyshortcuts="Control+S">Save</button>
				{:else}
					<button class="btn small accent" type="button" disabled={busy} onclick={start}>New session from this</button>
				{/if}
			</span>
		</div>
		{#if saveError}
			<p class="error save-error" role="alert" tabindex="-1" bind:this={errorBox}>{saveError}</p>
		{/if}

		<div class="sheet">
			<section class="part" aria-labelledby="{uid}-about-h">
				<div class="about">
					<h2 class="part-h" id="{uid}-about-h">Name and summary</h2>
					<p class="hint">How the recipe is listed, and named in sessions that use it.</p>
				</div>
				<div class="body fields">
					<label class="field" for="{uid}-name">
						Name
						<input
							id="{uid}-name"
							type="text"
							autocomplete="off"
							maxlength={MAX_RECIPE_NAME_LENGTH}
							bind:value={draft.name}
							disabled={busy}
							aria-invalid={nameProblem ? 'true' : undefined}
							aria-describedby={nameProblem ? `${uid}-name-error` : `${uid}-name-hint`}
						/>
						{#if nameProblem}
							<span class="error" id="{uid}-name-error">{nameProblem}</span>
						{:else}
							<span class="hint" id="{uid}-name-hint">Up to {MAX_RECIPE_NAME_LENGTH} characters, different from every other recipe's.</span>
						{/if}
					</label>
					<label class="field" for="{uid}-summary">
						Summary
						<input id="{uid}-summary" type="text" autocomplete="off" maxlength="160" bind:value={draft.summary} disabled={busy} placeholder="One line: what it makes" />
					</label>
				</div>
			</section>

			<section class="group" aria-labelledby="{uid}-sent-h">
				<h2 class="group-h" id="{uid}-sent-h">Sent with every message</h2>
				<section class="part" aria-labelledby="{uid}-always-h">
					<div class="about">
						<h3 class="part-h" id="{uid}-always-h">Always</h3>
						<p class="hint" id="{uid}-always-hint">What must hold in every image, one line per aspect. Sessions keep these parts from the recipe, named after it.</p>
					</div>
					<div class="body" role="group" aria-labelledby="{uid}-always-h" aria-describedby="{uid}-always-hint">
						<AlwaysLines bind:lines={draft.always} disabled={busy} />
					</div>
				</section>

				<section class="part" aria-labelledby="{uid}-refs-h">
					<div class="about">
						<h3 class="part-h" id="{uid}-refs-h">References <span class="hint mono">{draft.references.length}</span></h3>
						<p class="hint">Sent after the image being worked on and before the session's own, in this order. They count toward the model's limit, so a few strong images work best.</p>
					</div>
					<div class="body">
						<RecipeRefs bind:refs={draft.references} previews={ed.previews} disabled={busy} onfiles={(files) => addFiles(files)} onpick={() => (picking = true)} onrename={(i) => (renamingRef = i)} />
					</div>
				</section>

				<section class="part" aria-labelledby="{uid}-notes-h">
					<div class="about">
						<h3 class="part-h"><label id="{uid}-notes-h" for="{uid}-notes">Notes</label></h3>
						<p class="hint" id="{uid}-notes-hint">Anything else the model should know, sent after the Always lines. Optional.</p>
					</div>
					<div class="body">
						<textarea id="{uid}-notes" rows="3" bind:value={draft.notes} disabled={busy} aria-describedby="{uid}-notes-hint"></textarea>
					</div>
				</section>
			</section>

			<section class="group" aria-labelledby="{uid}-start-h">
				<h2 class="group-h" id="{uid}-start-h">Starting a session</h2>
				<section class="part" aria-labelledby="{uid}-starter-h">
					<div class="about">
						<h3 class="part-h"><label id="{uid}-starter-h" for="{uid}-starter">Starter message</label></h3>
						<p class="hint" id="{uid}-starter-hint">Put in the message box when a session starts from this recipe, to edit before sending. Optional.</p>
					</div>
					<div class="body">
						<textarea id="{uid}-starter" rows="3" bind:value={draft.starter} disabled={busy} aria-describedby="{uid}-starter-hint"></textarea>
					</div>
				</section>

				<section class="part" aria-labelledby="{uid}-defaults-h">
					<div class="about">
						<h3 class="part-h" id="{uid}-defaults-h">Defaults</h3>
						<p class="hint">The model, shape and parts to keep that a session from this recipe starts with.</p>
					</div>
					<div class="body">
						<RecipeDefaults bind:defaults={draft.defaults} {covered} disabled={busy} />
					</div>
				</section>
			</section>

			<section class="group" aria-labelledby="{uid}-history-h">
				<h2 class="group-h" id="{uid}-history-h">History</h2>
				<section class="part" aria-labelledby="{uid}-examples-h">
					<div class="about">
						<h3 class="part-h" id="{uid}-examples-h">Examples <span class="hint mono">{examples.length}</span></h3>
						<p class="hint">Images made with this recipe, in any workspace.</p>
						{#if origin}
							<p class="hint">
								Saved from
								{#if origin.workspace === studio.workspace}
									<a href={routes.session(origin.session)}>{origin.title}</a>.
								{:else}
									{origin.title}{originWorkspace ? ` in ${originWorkspace}` : ''}.
								{/if}
							</p>
						{/if}
					</div>
					<div class="body">
						{#if examples.length}
							<ul class="examples">
								{#each examples as ex (ex.uid)}
									{@const url = thumbUrl(ex.files[0], ex.sha256[0])}
									<li>
										{#if ex.workspace === studio.workspace}
											<a class="example" href={routes.session(ex.session)}>
												<span class="img">{#if url}<img src={url} alt="" />{/if}</span>
												<span class="title">{ex.title}<span class="visually-hidden"> (opens its session)</span></span>
											</a>
										{:else}
											<span class="example">
												<span class="img">{#if url}<img src={url} alt="" />{/if}</span>
												<span class="title">{ex.title}</span>
											</span>
										{/if}
									</li>
								{/each}
							</ul>
						{:else}
							<p class="hint empty">None yet. Every image made in a session that uses this recipe is listed here.</p>
						{/if}
					</div>
				</section>

				<section class="part" aria-labelledby="{uid}-versions-h">
					<div class="about">
						<h3 class="part-h" id="{uid}-versions-h">Versions</h3>
						<p class="hint">Each save that changes what the recipe holds is a new version. Restoring an earlier one saves it as the newest; sessions keep the version they started with.</p>
					</div>
					<div class="body">
						<RecipeVersions recipe={ed.saved} disabled={busy} onrestore={(v) => (askRestore = v)} />
					</div>
				</section>
			</section>
		</div>
	{:else}
		<p class="panel hint" role="status">Reading the recipe…</p>
	{/if}
</View>

{#if ed && renamingRef !== null && ed.draft.references[renamingRef]}
	{@const i = renamingRef}
	{@const refs = ed.draft.references}
	<NameDialog
		heading="Rename reference"
		hint={`Up to ${MAX_NAME_LENGTH} characters, saved in kebab case (mara-face). Prompts name the image by it.`}
		maxLength={MAX_NAME_LENGTH}
		initial={refs[i].label}
		onsave={async (name) => {
			const label = refLabel(name);
			if (!label) throw new Error('Use at least one letter or digit.');
			refs[i].label = label;
		}}
		onclose={() => (renamingRef = null)}
	/>
{/if}

{#if picking}
	<RefPickDialog
		workspaceName={studio.currentWorkspace.name}
		cards={studio.cards}
		sourceFiles={studio.sourceFiles}
		onresult={addResult}
		onsource={addSource}
		onclose={() => (picking = false)}
	/>
{/if}

{#if ed && askDelete}
	<ConfirmDialog
		title={`Delete recipe "${ed.saved.name}"?`}
		message={`It moves to the trash; restore it from All trash. Sessions that use it keep their copy.${ed.dirty ? ' Your unsaved changes are lost.' : ''}`}
		confirmLabel="Delete recipe"
		onconfirm={trash}
		onclose={() => (askDelete = false)}
	/>
{/if}

{#if ed && askRestore !== null}
	{@const v = askRestore}
	<ConfirmDialog
		title={`Restore version ${v}?`}
		message={`It is saved as version ${ed.saved.version + 1}, and version ${ed.saved.version} stays in the list.${ed.dirty ? ' Your unsaved changes are lost.' : ''}`}
		confirmLabel="Restore version"
		onconfirm={() => restore(v)}
		onclose={() => (askRestore = null)}
	/>
{/if}

{#if askLeave}
	{@const to = askLeave}
	<ConfirmDialog
		title="Leave without saving?"
		message="Your changes to this recipe haven't been saved. Leaving discards them."
		confirmLabel="Discard changes"
		onconfirm={() => leave(to)}
		onclose={() => (askLeave = null)}
	/>
{/if}

<style>
	/* Stays at the top while the editor scrolls, so Save is always in reach. Phones scroll the whole page under a sticky top bar, so it scrolls with the rest there. */
	.savebar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-4);
		padding: var(--s-2) var(--gutter);
		min-height: calc(var(--target-main) + 2 * var(--s-2));
		background: var(--ticket);
		border-bottom: 1px solid var(--grid);
	}
	@media (min-width: 50.01rem) {
		.savebar {
			position: sticky;
			top: 0;
			z-index: 4;
		}
	}
	.state {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.state strong {
		color: var(--text);
	}
	/* A filled dot beside the words, so the state shows in text and shape. */
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 999px;
		background: var(--accent);
	}
	.save-error {
		margin: 0;
		padding: var(--s-2) var(--gutter);
		border-bottom: 1px solid var(--grid);
	}
	.save-error:focus {
		outline: none;
	}
	.save-error:focus-visible {
		outline: var(--focus-ring);
		outline-offset: -2px;
	}
	/*
	 * A spec sheet: each part's title and help in a narrow left column, its controls on one shared edge to the
	 * right. Groups (what is sent with every message, how a session starts, history) are set apart by a rule;
	 * parts within a group by space alone. Narrow, each part stacks.
	 */
	.sheet {
		container-type: inline-size;
		padding-bottom: var(--s-7);
	}
	.group {
		border-top: 1px solid var(--grid);
	}
	.group-h {
		margin: 0;
		padding: var(--s-5) var(--gutter) 0;
		font-size: var(--step-0);
		font-weight: 600;
		color: var(--text);
	}
	.part {
		display: grid;
		gap: var(--s-3);
		padding: var(--s-5) var(--gutter);
		min-width: 0;
	}
	/* Within a group, parts are set apart by space alone, and the first sits close under the group's heading. */
	.group > .part {
		padding-top: var(--s-3);
	}
	.about {
		display: grid;
		align-content: start;
		gap: var(--s-1);
		min-width: 0;
	}
	.about .hint {
		margin: 0;
		max-width: 60ch;
	}
	.part-h {
		margin: 0;
		font-size: var(--step--1);
		font-weight: 600;
		color: var(--text);
	}
	.part-h .hint {
		margin-left: var(--s-1);
		font-weight: 400;
	}
	.body {
		min-width: 0;
	}
	@container (min-width: 52rem) {
		.part {
			grid-template-columns: 15rem minmax(0, 46rem);
			gap: var(--s-6);
		}
	}
	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		align-items: start;
		gap: var(--s-3) var(--s-4);
	}
	.empty {
		margin: 0;
	}
	input[type='text'] {
		width: 100%;
		min-width: 0;
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		font: 400 var(--step-0) / 1.2 var(--font-ui);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
	input[aria-invalid='true'] {
		border-color: var(--danger);
	}
	.field .hint,
	.field .error {
		font-size: var(--step--2);
	}
	.examples {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
		gap: var(--s-3);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.example {
		display: grid;
		gap: var(--s-1);
		color: var(--text);
		text-decoration: none;
		font-size: var(--step--2);
		overflow-wrap: anywhere;
	}
	a.example:hover .title {
		text-decoration: underline;
	}
	a.example:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
		border-radius: var(--r-thumb);
	}
	.img {
		display: block;
		aspect-ratio: 1;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.img img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
</style>
