<script lang="ts">
	import { Clock } from '#lib/client/clock.svelte.ts';
	import { libUrl, thumbUrl } from '#lib/client/library-image.ts';
	import { routes } from '#lib/client/routes.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { ASPECT_INFO } from '#lib/config.ts';
	import Modal from '#lib/components/Modal.svelte';
	import AlwaysLines from '#lib/components/Recipes/AlwaysLines.svelte';
	import Progress from '#lib/components/Session/Chat/Progress.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import type { Recipe } from '#lib/types.ts';
	import { UpdateRecipeState } from './update-recipe.svelte.ts';

	/**
	 * Updates a recipe from this session: its saved Always lines beside the new ones (edited, or redrafted from the
	 * working image by a free model), which references it keeps, and whether to add the working image. Saving makes a
	 * new version, which this session then uses.
	 */
	interface Props {
		c: Composer;
		/** The recipe as saved in the library. */
		recipe: Recipe;
		onclose: () => void;
	}

	let { c, recipe, onclose }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();
	// Read once, when the dialog opens.
	// svelte-ignore state_referenced_locally
	const st = new UpdateRecipeState(studio, c, recipe);
	const clock = new Clock();
	const seconds = $derived(st.draftStartedAt === null ? 0 : Math.max(0, Math.floor((clock.now - st.draftStartedAt) / 1000)));
	const copy = $derived(c.session.recipes.find((r) => r.id === recipe.id));
	const seq = st.working?.seq;

	async function submit(e: SubmitEvent, close: () => void) {
		e.preventDefault();
		const res = await st.save();
		if (!res) return;
		close();
		const link = { href: routes.recipe(res.recipe.id), label: `Open ${res.recipe.name}` };
		studio.say(res.changed ? `Saved ${res.recipe.name} v${res.recipe.version}. This session uses it now.` : `Nothing changed, so ${res.recipe.name} stays at v${res.recipe.version}.`, link);
	}
</script>

<Modal
	--modal-width="52rem"
	--modal-max-height="min(52rem, calc(100dvh - 2rem))"
	describedby="{uid}-intro"
	onclose={() => {
		st.dispose();
		onclose();
	}}
>
	{#snippet children({ headingId, close })}
		<form class="layout" onsubmit={(e) => submit(e, close)} novalidate>
			<div class="head">
				<h2 id={headingId}>Update {recipe.name}</h2>
				<p class="hint" id="{uid}-intro">
					Saves version {recipe.version + 1} of the recipe if anything changes, and this session uses it. Sessions using an earlier version keep theirs.
					{#if copy && copy.version !== recipe.version}This session has v{copy.version}; you are changing the saved v{recipe.version}.{/if}
				</p>
			</div>

			<div class="body">
				<section aria-labelledby="{uid}-always-h">
					<h3 id="{uid}-always-h">Always</h3>
					{#if st.working && seq !== undefined}
						<div class="draft">
							<button class="btn small" type="button" disabled={st.drafting || st.saving} aria-describedby="{uid}-draft-hint" onclick={() => st.redraft()}>
								{#if st.drafting}<Progress label="Redrafting" {seconds} />{:else if st.draftError}Try again{:else}Redraft from #{seq}{/if}
							</button>
							<p class="hint" id="{uid}-draft-hint">Free: a free vision model looks at image #{seq} and rewrites the new lines, for you to compare and edit.</p>
						</div>
					{/if}
					<p class="hint" role="status">{st.draftDone}</p>
					{#if st.draftError}<p class="error" role="alert">{st.draftError}</p>{/if}
					<div class="compare">
						<div class="side" role="group" aria-labelledby="{uid}-old-h">
							<h4 id="{uid}-old-h">Saved, v{recipe.version}</h4>
							{#if recipe.always.length}
								<dl class="old">
									{#each recipe.always as line (line.aspect)}
										<dt>{ASPECT_INFO[line.aspect].label}</dt>
										<dd>{line.detail}</dd>
									{/each}
								</dl>
							{:else}
								<p class="hint">No Always lines.</p>
							{/if}
						</div>
						<div class="side" role="group" aria-labelledby="{uid}-new-h">
							<h4 id="{uid}-new-h">New</h4>
							<AlwaysLines bind:lines={st.lines} disabled={st.saving} />
						</div>
					</div>
				</section>

				<fieldset>
					<legend><h3>References</h3></legend>
					<p class="hint">Unticked references are taken out of the recipe; the images stay in the library.</p>
					<ul class="refs">
						{#each st.refs as r (r.ref.id)}
							{@const src = libUrl(r.ref.path)}
							<li>
								<label class={['ref', { off: !r.on }]}>
									<input type="checkbox" bind:checked={r.on} disabled={st.saving} />
									<span class="thumb">{#if src}<img {src} alt="" />{/if}</span>
									<span class="label">{r.ref.label}</span>
								</label>
							</li>
						{/each}
						{#if st.working}
							{@const w = st.working}
							{@const src = thumbUrl(w.files[0], w.sha256[0])}
							<li>
								<label class={['ref', { off: !st.addWorking }]}>
									<input type="checkbox" bind:checked={st.addWorking} disabled={st.saving} />
									<span class="thumb">{#if src}<img {src} alt="" />{/if}</span>
									<span class="name">
										<span class="label">Add #{w.seq}</span>
										<span class="hint small">The working image, as a subject reference</span>
									</span>
								</label>
							</li>
						{/if}
					</ul>
				</fieldset>
			</div>

			<div class="foot">
				{#if st.error}<p class="error" role="alert">{st.error}</p>{/if}
				<div class="row">
					<button class="btn primary" type="submit" disabled={st.saving || st.drafting}>{st.saving ? 'Saving…' : 'Save new version'}</button>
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
	h3,
	h4 {
		margin: 0;
		font-size: var(--step-0);
	}
	h4 {
		font-size: var(--step--1);
		color: var(--text-2);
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
		padding: 2px;
	}
	section,
	fieldset {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		margin-bottom: var(--s-2);
	}
	.small {
		font-size: var(--step--2);
	}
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
	/* Saved and new side by side; stacked when there isn't room for both. */
	.compare {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(18rem, 100%), 1fr));
		gap: var(--s-4);
		align-items: start;
	}
	.side {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	.old {
		display: grid;
		gap: var(--s-1) 0;
		margin: 0;
		padding: var(--s-2) var(--s-3);
		font-size: var(--step--1);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.old dt {
		font-weight: 600;
	}
	.old dd {
		margin: 0 0 var(--s-2);
		overflow-wrap: anywhere;
		color: var(--text-2);
	}
	.refs {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(13rem, 100%), 1fr));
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
	.foot {
		display: grid;
		gap: var(--s-2);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
</style>
