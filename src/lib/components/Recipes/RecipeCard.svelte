<script lang="ts">
	import * as api from '#lib/data/api.ts';
	import { plural } from '#lib/client/format.ts';
	import { thumbUrl } from '#lib/client/library-image.ts';
	import { routes } from '#lib/client/routes.ts';
	import Icon from '#lib/components/Icon.svelte';
	import type { Recipe } from '#lib/types.ts';

	/**
	 * One recipe in the list: its cover (an image made with it, else its first reference), name, summary and
	 * version, with New session from this and Edit.
	 */
	interface Props {
		recipe: Recipe;
		busy: boolean;
		/** Starts a session from the recipe in the current workspace. */
		onstart: () => void;
	}

	let { recipe, busy, onstart }: Props = $props();

	const uid = $props.id();
	/**
	 * The cover: a thumbnail of the recipe's first reference, so it changes only when the recipe is edited. A recipe
	 * with no references shows its newest example instead (an image made with it), else a placeholder.
	 */
	const firstRef = $derived(recipe.references[0]);
	const examples = $derived(firstRef ? Promise.resolve([]) : api.recipeExamples(recipe.id).catch(() => []));
	const lines = $derived(recipe.always.length);
</script>

<article class="card" aria-labelledby="{uid}-name">
	<span class="cover" aria-hidden="true">
		{#await examples then list}
			{@const ex = list[0]}
			{@const url = firstRef ? thumbUrl(firstRef.path, firstRef.id) : ex ? thumbUrl(ex.files[0], ex.sha256[0]) : undefined}
			{#if url}<img src={url} alt="" />{:else if !ex && !firstRef}<span class="placeholder"><Icon name="recipe" size={28} /></span>{/if}
		{/await}
	</span>
	<div class="info">
		<h2 class="name" id="{uid}-name"><a href={routes.recipe(recipe.id)}>{recipe.name}</a></h2>
		{#if recipe.summary}<p class="summary">{recipe.summary}</p>{/if}
		<p class="meta">
			<span class="mono">v{recipe.version}</span>
			<span>{lines ? plural(lines, 'Always line') : 'No Always lines yet'}, {plural(recipe.references.length, 'reference')}</span>
		</p>
	</div>
	<div class="actions">
		<button class="btn small accent" type="button" disabled={busy} onclick={onstart}>New session from this<span class="visually-hidden">: {recipe.name}</span></button>
		<a class="btn small" href={routes.recipe(recipe.id)}><Icon name="edit" size={14} />Edit<span class="visually-hidden"> {recipe.name}</span></a>
	</div>
</article>

<style>
	.card {
		display: grid;
		grid-template-rows: auto 1fr auto;
		gap: var(--s-2);
		min-width: 0;
		height: 100%;
		padding: var(--s-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.card:has(.name a:hover) {
		border-color: var(--accent);
	}
	.cover {
		display: grid;
		place-items: center;
		width: 100%;
		aspect-ratio: 4 / 3;
		color: var(--text-2);
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.cover img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.placeholder {
		display: grid;
		place-items: center;
		width: 100%;
		height: 100%;
		border: 1px dashed var(--control);
		border-radius: var(--r-thumb);
	}
	.info {
		display: grid;
		align-content: start;
		gap: 2px;
		min-width: 0;
		padding-inline: 2px;
	}
	.name {
		font-size: var(--step-0);
		font-weight: 600;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.name a {
		color: var(--text);
		text-decoration: none;
	}
	.name a:hover {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.name a:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
		border-radius: 2px;
	}
	.summary {
		font-size: var(--step--1);
		color: var(--text);
		overflow-wrap: anywhere;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--s-2);
		font-size: var(--step--2);
		color: var(--text-2);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
	.actions .btn {
		gap: var(--s-1);
	}
</style>
