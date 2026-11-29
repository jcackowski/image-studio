<script lang="ts">
	import { plural } from '#lib/client/format.ts';
	import { routes } from '#lib/client/routes.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { recipeAspects } from '#lib/recipe-rules.ts';
	import * as change from '#lib/session-changes.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { applyRecipe } from '#lib/components/Session/session-actions.ts';
	import { applyChanges } from './apply-changes.ts';

	/**
	 * Applies a recipe to the open session. With an image to work on, it is added while that image stays the one
	 * worked on (the default), used in a new shot (no image attached), or used to restyle that image with its Always
	 * lines on the next message. What changes is listed before
	 * you confirm; nothing is sent.
	 */
	interface Props {
		c: Composer;
		onclose: () => void;
	}

	let { c, onclose }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const recipes = $derived(studio.recipes);
	const working = $derived(studio.workingItem(c));
	// The first recipe is picked when the dialog opens.
	// svelte-ignore state_referenced_locally
	let picked = $state(recipes[0]?.id ?? '');
	let how = $state<'add' | 'new-shot' | 'restyle'>('add');
	let error = $state('');
	let applying = $state(false);

	const recipe = $derived(recipes.find((r) => r.id === picked));
	/** True when the recipe has Always lines, which a restyle sends with the next message. */
	const hasLines = $derived(recipe ? recipeAspects(recipe).length > 0 : false);
	const mode = $derived<change.ApplyMode>(working ? { kind: how } : { kind: 'new-shot' });
	const inSession = (id: string) => c.session.recipes.find((r) => r.id === id);

	/** What applying would change, worked out on a copy of the session. */
	const preview = $derived.by(() => {
		if (!recipe) return null;
		try {
			const after = change.applyRecipe(c.session, recipe, mode);
			return { changes: applyChanges(c.session, after, recipe.id), problem: '' };
		} catch (e) {
			return { changes: null, problem: (e as Error).message };
		}
	});

	async function submit(e: SubmitEvent, close: () => void) {
		e.preventDefault();
		if (!recipe) return;
		applying = true;
		error = '';
		try {
			await applyRecipe(studio, c, recipe, mode);
			close();
		} catch (err) {
			error = (err as Error).message;
		} finally {
			applying = false;
		}
	}
</script>

<Modal --modal-width="38rem" --modal-max-height="min(48rem, calc(100dvh - 2rem))" describedby="{uid}-intro" {onclose}>
	{#snippet children({ headingId, close })}
		<form class="layout" onsubmit={(e) => submit(e, close)} novalidate>
			<div class="head">
				<h2 id={headingId}>Apply a recipe</h2>
				<p class="hint" id="{uid}-intro">
					{recipes.length
						? 'A copy of the recipe goes into this session. Nothing is sent until your next message.'
						: 'There are no recipes yet. A recipe keeps a character, style or place the same across sessions.'}
				</p>
			</div>

			{#if recipes.length}
				<div class="body">
					<fieldset>
						<legend><h3>Recipe</h3></legend>
						<ul class="choices">
							{#each recipes as r (r.id)}
								{@const copy = inSession(r.id)}
								<li>
									<label class="choice">
										<input type="radio" name="{uid}-recipe" value={r.id} bind:group={picked} disabled={applying} />
										<span class="text">
											<span class="name">{r.name} <span class="mono version">v{r.version}</span></span>
											{#if r.summary}<span class="hint small">{r.summary}</span>{/if}
											{#if copy}<span class="hint small">In this session as v{copy.version}{copy.version < r.version ? `; applying it uses v${r.version}` : ''}.</span>{/if}
										</span>
									</label>
								</li>
							{/each}
						</ul>
					</fieldset>

					{#if working}
						<fieldset>
							<legend><h3>How</h3></legend>
							<label class="choice">
								<input type="radio" name="{uid}-how" value="add" bind:group={how} disabled={applying} />
								<span class="text">
									<span class="name">Keep working on #{working.seq}</span>
									<span class="hint small">Its references go with changes to the whole image; its Always lines go with a new shot or a restyle.</span>
								</span>
							</label>
							<label class="choice">
								<input type="radio" name="{uid}-how" value="new-shot" bind:group={how} disabled={applying} />
								<span class="text">
									<span class="name">New shot with this recipe</span>
									<span class="hint small">Your next message makes a new image; #{working.seq} isn't attached.</span>
								</span>
							</label>
							<label class="choice">
								<input type="radio" name="{uid}-how" value="restyle" bind:group={how} disabled={applying} />
								<span class="text">
									<span class="name">Restyle #{working.seq}</span>
									<span class="hint small">Your next message changes #{working.seq} with the recipe's Always lines.</span>
								</span>
							</label>
						</fieldset>
					{/if}

					<section aria-labelledby="{uid}-changes-h" aria-live="polite">
						<h3 id="{uid}-changes-h">What changes</h3>
						{#if preview?.changes}
							{@const ch = preview.changes}
							<ul class="changes">
								{#if ch.newShot}<li>Starts a new shot: #{working?.seq} is no longer worked on.</li>{/if}
								{#if working && mode.kind === 'add'}<li>#{working.seq} stays the image you're working on.</li>{/if}
								{#if mode.kind === 'restyle'}
									<li>{hasLines ? `Your next message restyles #${working?.seq} with ${recipe?.name}'s Always lines.` : 'This recipe has no Always lines, so only its references are added.'}</li>
								{/if}
								{#if ch.refsAdded.length}
									<li>Adds {plural(ch.refsAdded.length, 'reference')}: {ch.refsAdded.join(', ')}</li>
								{/if}
								{#if !ch.newShot && mode.kind === 'new-shot' && !ch.refsAdded.length}<li>Nothing else changes.</li>{/if}
							</ul>
						{:else if preview?.problem}
							<p class="error">{preview.problem}</p>
						{/if}
					</section>
				</div>
			{:else}
				<a class="btn go" href={routes.recipes} onclick={close}><Icon name="recipe" size={16} />Go to Recipes</a>
			{/if}

			<div class="foot">
				{#if error}<p class="error" role="alert">{error}</p>{/if}
				<div class="row">
					{#if recipes.length}
						<button class="btn primary" type="submit" disabled={applying || !preview?.changes}>{applying ? 'Applying…' : 'Apply'}</button>
					{/if}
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
		max-height: calc(min(48rem, 100dvh - 2rem) - 2 * var(--s-5) - 2px);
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
	.body {
		display: grid;
		align-content: start;
		gap: var(--s-5);
		min-height: 0;
		overflow-y: auto;
		/* Room for focus rings inside the scrolling area. */
		padding: 2px;
	}
	.go {
		justify-self: start;
	}
	fieldset,
	section {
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
	.choices {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--s-1);
		max-height: 16rem;
		overflow-y: auto;
	}
	.choice {
		display: flex;
		align-items: flex-start;
		gap: var(--s-2);
		min-height: 44px;
		padding: var(--s-2) var(--s-3);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.choice:has(input:checked) {
		border-color: var(--accent);
	}
	.choice:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.choice input {
		flex: none;
		width: 18px;
		height: 18px;
		margin: 2px 0 0;
	}
	.text {
		display: grid;
		gap: 2px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.name {
		font-weight: 600;
	}
	.version {
		font-weight: 400;
		color: var(--text-2);
	}
	.changes {
		margin: 0;
		padding-left: var(--s-4);
		display: grid;
		gap: var(--s-1);
		font-size: var(--step--1);
		overflow-wrap: anywhere;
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
