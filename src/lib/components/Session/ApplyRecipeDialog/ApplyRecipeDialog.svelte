<script lang="ts">
	import { plural } from '#lib/client/format.ts';
	import { routes } from '#lib/client/routes.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { ASPECT_INFO } from '#lib/config.ts';
	import { recipeAspects } from '#lib/recipe-rules.ts';
	import * as change from '#lib/session-changes.ts';
	import type { Aspect } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { applyRecipe } from '#lib/components/Session/session-actions.ts';
	import { applyChanges } from './apply-changes.ts';

	/**
	 * Applies a recipe to the open session. With an image to work on, it is used either in a new shot (no image
	 * attached) or to restyle that image (only the ticked aspects switch to the recipe). What changes is listed
	 * before you confirm; nothing is sent.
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
	// The first recipe is picked when the dialog opens; picking another resets the ticked aspects.
	// svelte-ignore state_referenced_locally
	let picked = $state(recipes[0]?.id ?? '');
	let how = $state<'new-shot' | 'restyle'>('new-shot');
	let unticked = $state<Aspect[]>([]);
	let error = $state('');
	let applying = $state(false);

	const recipe = $derived(recipes.find((r) => r.id === picked));
	const aspects = $derived(recipe ? recipeAspects(recipe) : []);
	const ticked = $derived(aspects.filter((a) => !unticked.includes(a)));
	const mode = $derived<change.ApplyMode>(working && how === 'restyle' ? { kind: 'restyle', aspects: ticked } : { kind: 'new-shot' });
	const inSession = (id: string) => c.session.recipes.find((r) => r.id === id);

	/** What applying would change, worked out on a copy of the session. */
	const preview = $derived.by(() => {
		if (!recipe) return null;
		try {
			const after = change.applyRecipe(c.session, recipe, mode, { id: 'm_000000000000', at: new Date(0).toISOString() });
			return { changes: applyChanges(c.session, after, recipe.id, working ? `#${working.seq}` : 'the image'), problem: '' };
		} catch (e) {
			return { changes: null, problem: (e as Error).message };
		}
	});

	function toggle(aspect: Aspect, on: boolean) {
		unticked = on ? unticked.filter((a) => a !== aspect) : [...unticked, aspect];
	}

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
						? 'A copy of the recipe goes into this session, turned on. Nothing is sent until your next message.'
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
										<input type="radio" name="{uid}-recipe" value={r.id} bind:group={picked} onchange={() => (unticked = [])} disabled={applying} />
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
									<span class="hint small">Your next message changes #{working.seq}; the ticked aspects come from the recipe.</span>
								</span>
							</label>
							{#if how === 'restyle'}
								{#if aspects.length}
									<div class="aspects" role="group" aria-label="Aspects that come from the recipe">
										{#each aspects as a (a)}
											<label class="aspect">
												<input type="checkbox" checked={ticked.includes(a)} onchange={(e) => toggle(a, e.currentTarget.checked)} disabled={applying} />
												{ASPECT_INFO[a].label}
											</label>
										{/each}
									</div>
								{:else}
									<p class="hint">This recipe has no Always lines, so only its references are added.</p>
								{/if}
							{/if}
						</fieldset>
					{/if}

					<section aria-labelledby="{uid}-changes-h" aria-live="polite">
						<h3 id="{uid}-changes-h">What changes</h3>
						{#if preview?.changes}
							{@const ch = preview.changes}
							<ul class="changes">
								{#if ch.newShot}<li>Starts a new shot: #{working?.seq} is no longer worked on.</li>{/if}
								{#each ch.keep as k (k.aspect)}
									<li><strong>{k.label}:</strong> {k.from} <span aria-hidden="true">→</span><span class="visually-hidden">becomes</span> {k.to}</li>
								{/each}
								{#if ch.refsAdded.length}
									<li>Adds {plural(ch.refsAdded.length, 'reference')}: {ch.refsAdded.join(', ')}</li>
								{/if}
								{#if !ch.newShot && !ch.keep.length && !ch.refsAdded.length}<li>Nothing else changes.</li>{/if}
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
	.choice:has(input:focus-visible),
	.aspect:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.choice input,
	.aspect input {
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
	.aspects {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1) var(--s-4);
		padding: var(--s-2) var(--s-3);
		background: var(--surface-2);
		border-radius: var(--r-control);
	}
	.aspect {
		display: inline-flex;
		align-items: center;
		gap: var(--s-2);
		min-height: 32px;
		cursor: pointer;
	}
	.aspect input {
		margin: 0;
	}
	.changes {
		margin: 0;
		padding-left: var(--s-4);
		display: grid;
		gap: var(--s-1);
		font-size: var(--step--1);
		overflow-wrap: anywhere;
	}
	.changes strong {
		font-weight: 600;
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
