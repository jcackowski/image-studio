<script lang="ts">
	import { tick } from 'svelte';
	import { Clock } from '#lib/client/clock.svelte.ts';
	import { libUrl, thumbUrl } from '#lib/client/library-image.ts';
	import { routes } from '#lib/client/routes.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { MAX_RECIPE_NAME_LENGTH } from '#lib/recipe-rules.ts';
	import Modal from '#lib/components/Modal.svelte';
	import AlwaysLines from '#lib/components/Recipes/AlwaysLines.svelte';
	import Progress from '#lib/components/Session/Chat/Progress.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { aspectList, SaveRecipeState } from './save-recipe.svelte.ts';

	/**
	 * Saves a session as a new recipe: a name and summary, Always lines (filled in from the session's recipes, the
	 * rest drafted from the working image by a free model or typed), and the images to keep with it. The session
	 * itself is not changed.
	 */
	interface Props {
		c: Composer;
		onclose: () => void;
	}

	let { c, onclose }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();
	// Read from the session once, when the dialog opens; later changes to the session don't reach an open dialog.
	// svelte-ignore state_referenced_locally
	const st = new SaveRecipeState(studio, c);
	const clock = new Clock();
	const seconds = $derived(st.draftStartedAt === null ? 0 : Math.max(0, Math.floor((clock.now - st.draftStartedAt) / 1000)));
	const showName = $derived(st.touched && st.nameProblem !== null);
	const seq = st.working?.seq;

	let nameInput = $state<HTMLInputElement>();
	let errorBox = $state<HTMLElement>();

	async function submit(e: SubmitEvent, close: () => void) {
		e.preventDefault();
		const recipe = await st.save();
		if (recipe) {
			close();
			studio.say(`Saved ${recipe.name} as a recipe. This session is unchanged.`, { link: { href: routes.recipe(recipe.id), label: `Open ${recipe.name}` } });
			return;
		}
		await tick();
		(st.nameProblem ? nameInput : errorBox)?.focus();
	}
</script>

<Modal
	--modal-width="42rem"
	--modal-max-height="min(52rem, calc(100dvh - 2rem))"
	describedby="{uid}-intro"
	initialFocus={() => (nameInput?.select(), nameInput)}
	onclose={() => {
		st.dispose();
		onclose();
	}}
>
	{#snippet children({ headingId, close })}
		<form class="layout" onsubmit={(e) => submit(e, close)} novalidate>
			<div class="head">
				<h2 id={headingId}>Save as recipe</h2>
				<p class="hint" id="{uid}-intro">A new recipe from this session, to start other sessions from. The session stays as it is.</p>
			</div>

			<div class="body">
				<div class="fields">
					<label class="field" for="{uid}-name">
						Name
						<input
							bind:this={nameInput}
							id="{uid}-name"
							type="text"
							autocomplete="off"
							maxlength={MAX_RECIPE_NAME_LENGTH}
							bind:value={st.name}
							oninput={() => (st.touched = true)}
							disabled={st.saving}
							aria-invalid={showName ? 'true' : undefined}
							aria-describedby={showName ? `${uid}-name-error` : `${uid}-name-hint`}
						/>
						{#if showName}
							<span class="error small" id="{uid}-name-error">{st.nameProblem}</span>
						{:else}
							<span class="hint small" id="{uid}-name-hint">Up to {MAX_RECIPE_NAME_LENGTH} characters, different from every other recipe's.</span>
						{/if}
					</label>
					<label class="field" for="{uid}-summary">
						<span>Summary <span class="hint">(optional)</span></span>
						<input id="{uid}-summary" type="text" autocomplete="off" maxlength="160" bind:value={st.summary} disabled={st.saving} placeholder="One line: what it makes" />
					</label>
				</div>

				<section aria-labelledby="{uid}-always-h">
					<h3 id="{uid}-always-h">Always</h3>
					<p class="hint">
						What must hold in every image made with it, one line per aspect.{#if st.fromRecipes}
							Lines from this session's recipes are filled in.{/if}
					</p>
					{#if st.canDraft && seq !== undefined}
						<div class="draft">
							<button class="btn small" type="button" disabled={st.drafting || st.saving || st.toDraft.length === 0} aria-describedby="{uid}-draft-hint" onclick={() => st.draft()}>
								{#if st.drafting}<Progress label="Drafting" {seconds} />{:else if st.draftError}Try again{:else}Draft from #{seq}{/if}
							</button>
							<p class="hint" id="{uid}-draft-hint">
								{#if st.toDraft.length}
									Free: a free vision model looks at image #{seq} and writes {aspectList(st.toDraft, true)}, for you to edit.
								{:else}
									Every line has text. Clear one, or add a line, to draft it from #{seq}.
								{/if}
							</p>
						</div>
					{:else if !st.working}
						<p class="hint">This session has no image to work on, so write the lines yourself.</p>
					{/if}
					<p class="hint" role="status">{st.draftDone}</p>
					{#if st.draftError}<p class="error" role="alert">{st.draftError} Try again, or write the lines yourself.</p>{/if}
					<AlwaysLines bind:lines={st.lines} disabled={st.saving} />
				</section>

				<fieldset>
					<legend><h3>References</h3></legend>
					<p class="hint">Ticked images are saved with the recipe and sent with every message that uses it.</p>
					{#if st.refs.length}
						<ul class="refs">
							{#each st.refs as r (r.id)}
								{@const src = r.sha256 ? thumbUrl(r.path, r.sha256) : libUrl(r.path)}
								<li>
									<label class={['ref', { off: !r.on }]}>
										<input type="checkbox" bind:checked={r.on} disabled={st.saving} />
										<span class="thumb">{#if src}<img {src} alt="" />{/if}</span>
										<span class="name">
											<span class="label">{r.label}{#if r.working}<span class="visually-hidden">, the working image</span>{/if}</span>
											<span class="hint small" aria-hidden={r.working ? 'true' : undefined}>{r.from}</span>
										</span>
									</label>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="hint">This session has no images or references yet. Add references to the recipe in its editor after saving.</p>
					{/if}
				</fieldset>

				<p class="also"><strong>Also saved:</strong> {st.alsoSaved}</p>
			</div>

			<div class="foot">
				{#if st.error}<p class="error" role="alert" tabindex="-1" bind:this={errorBox}>{st.error}</p>{/if}
				<div class="row">
					<button class="btn primary" type="submit" disabled={st.saving}>{st.saving ? 'Saving…' : 'Save recipe'}</button>
					<button class="btn" type="button" onclick={close}>Cancel</button>
				</div>
			</div>
		</form>
	{/snippet}
</Modal>

<style>
	/* The body scrolls between the fixed heading and the buttons; the height is the dialog's, less its padding and border. */
	.layout {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		gap: var(--s-4);
		max-height: calc(min(52rem, 100dvh - 2rem) - 2 * var(--s-5) - 2px);
	}
	.head {
		display: grid;
		gap: var(--s-1);
	}
	h2 {
		font-size: var(--step-1);
	}
	h3 {
		margin: 0;
		font-size: var(--step-0);
	}
	p {
		margin: 0;
	}
	p:empty {
		display: none;
	}
	.body {
		display: grid;
		align-content: start;
		gap: var(--s-5);
		min-height: 0;
		overflow-y: auto;
		/* Room for focus rings inside the scrolling area. */
		padding: 2px;
	}
	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(14rem, 100%), 1fr));
		gap: var(--s-3) var(--s-4);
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
	.small {
		font-size: var(--step--2);
	}
	section,
	fieldset {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		margin-bottom: var(--s-2);
	}
	/* Drafting sits on a quiet band of its own, so it reads as an offer rather than a step that must be taken. */
	.draft {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-2) var(--s-3);
		padding: var(--s-2) var(--s-3);
		background: var(--surface-2);
		border-radius: var(--r-control);
	}
	.draft .btn {
		flex: none;
	}
	.draft .hint {
		flex: 1 1 14rem;
	}
	.refs {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
		gap: var(--s-2);
	}
	.ref {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-height: 44px;
		padding: var(--s-1) var(--s-2);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.ref:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.ref input {
		flex: none;
		width: 18px;
		height: 18px;
		margin: 0;
	}
	.thumb {
		flex: none;
		width: 40px;
		height: 40px;
		overflow: hidden;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.ref.off .thumb {
		opacity: 0.45;
	}
	.name {
		display: grid;
		min-width: 0;
	}
	.label {
		overflow-wrap: anywhere;
		font-size: var(--step--1);
	}
	.also {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.also strong {
		color: var(--text);
		font-weight: 600;
	}
	.foot {
		display: grid;
		gap: var(--s-2);
	}
	.foot .error:focus {
		outline: none;
	}
	.foot .error:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
</style>
