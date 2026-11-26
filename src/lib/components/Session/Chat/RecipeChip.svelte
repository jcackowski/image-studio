<script lang="ts" module>
	import type { SessionRecipe } from '#lib/types.ts';

	/** One of the recipe's references, as the next message treats it. */
	export interface RecipeChipRef {
		id: string;
		label: string;
		path: string;
		/** Ticked for the next message. */
		on: boolean;
		/** Its "Image N" number when it is sent, else null. */
		badge: number | null;
		/** Left out because it is past the model's limit. */
		dropped: boolean;
	}

	export interface Props {
		recipe: SessionRecipe;
		refs: RecipeChipRef[];
		/** The most references the image model takes. */
		max: number;
		disabled: boolean;
		ontoggle: (on: boolean) => void;
		onremove: () => void;
		/** Ticks one of its references for the next message, or leaves it out. */
		onref: (id: string) => void;
		/** The saved recipe's version when it is newer than this copy, else null. */
		newer: number | null;
		/** Uses the newer saved version in place of this copy. */
		onusenewer: () => void;
		/** Opens Update recipe; null when the recipe is no longer in the library. */
		onupdate: (() => void) | null;
	}
</script>

<script lang="ts">
	import { libUrl } from '#lib/client/library-image.ts';
	import IconButton from '#lib/components/IconButton.svelte';

	/**
	 * A recipe in the session: its name and version, Use (on or off), how many of the model's references it takes,
	 * Remove, and its references grouped under it, each a toggle with its "Image N" number; then a newer saved version
	 * when there is one, and Update recipe.
	 */
	let { recipe, refs, max, disabled, ontoggle, onremove, onref, newer, onusenewer, onupdate }: Props = $props();

	const uid = $props.id();
	const used = $derived(refs.filter((r) => r.badge !== null).length);
	const dropped = $derived(refs.filter((r) => r.dropped).length);
</script>

<div class={['recipe', { off: !recipe.on }]} role="group" aria-labelledby="{uid}-name">
	<div class="head">
		<span class="name" id="{uid}-name">{recipe.name} <span class="mono version">v{recipe.version}</span></span>
		<label class="use">
			<input type="checkbox" checked={recipe.on} {disabled} onchange={(e) => ontoggle(e.currentTarget.checked)} />
			Use<span class="visually-hidden"> {recipe.name}</span>
		</label>
		<IconButton icon="close" label="Remove recipe" detail={recipe.name} tone="danger" {disabled} onclick={onremove} />
	</div>
	<p class="meta">
		{#if recipe.on}
			Uses {used} of {max} references{#if dropped}; {dropped} over the limit{/if}.
		{:else}
			Off: its Keep lines and references are left out.
		{/if}
	</p>
	{#if refs.length}
		<span class="chip-list">
			{#each refs as r (r.id)}
				<button class="chip ref" type="button" aria-pressed={r.on} disabled={disabled || !recipe.on} onclick={() => onref(r.id)}>
					<img src={libUrl(r.path)} alt="" />{#if r.badge !== null}<span class="badge">Image {r.badge}</span>{/if}<span class="label">{r.label}</span>{#if r.dropped}<span class="gone"> (not sent)</span>{/if}
				</button>
			{/each}
		</span>
	{/if}
	{#if newer !== null || onupdate}
		<div class="foot">
			{#if newer !== null}
				<p class="newer">Version {newer} is saved.</p>
				<button class="btn small" type="button" {disabled} onclick={onusenewer}>Use v{newer}<span class="visually-hidden"> of {recipe.name}</span></button>
			{/if}
			{#if onupdate}
				<button class="btn small" type="button" {disabled} onclick={onupdate}>Update recipe…<span class="visually-hidden"> {recipe.name} from this session</span></button>
			{/if}
		</div>
	{/if}
</div>

<style>
	.recipe {
		display: grid;
		gap: var(--s-1);
		min-width: 0;
		padding: var(--s-2);
		background: var(--surface);
		border: 1px solid var(--accent);
		border-radius: var(--r-control);
	}
	/* Off: a dashed edge as well as the words, so the state doesn't rest on colour. */
	.recipe.off {
		border-color: var(--control);
		border-style: dashed;
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-width: 0;
	}
	.name {
		flex: 1 1 auto;
		min-width: 0;
		font-size: var(--step--1);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.version {
		font-weight: 400;
		color: var(--text-2);
	}
	.use {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		flex: none;
		min-height: 32px;
		font-size: var(--step--1);
		font-weight: 500;
		cursor: pointer;
	}
	.use input {
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: var(--accent);
		cursor: pointer;
	}
	.meta {
		margin: 0;
		font-size: var(--step--2);
		color: var(--text-2);
	}
	.chip-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 28px;
		max-width: 100%;
		padding: 0 var(--s-2) 0 2px;
		font: 500 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text-2);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 999px;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.chip img {
		width: 22px;
		height: 22px;
		object-fit: cover;
		border-radius: 999px;
		flex: none;
	}
	.chip[aria-pressed='true'] {
		color: var(--accent-text);
		background: var(--accent);
		border-color: var(--accent);
	}
	.chip:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.chip:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.badge {
		flex: none;
		font: 600 var(--step--2) / 1 var(--font-mono);
	}
	.gone {
		font-weight: 400;
	}
	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-1) var(--s-2);
		margin-top: var(--s-1);
	}
	.newer {
		margin: 0;
		font-size: var(--step--1);
		font-weight: 600;
	}
</style>
