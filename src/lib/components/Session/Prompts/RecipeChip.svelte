<script lang="ts" module>
	import type { SessionRecipe } from '#lib/types.ts';

	export interface Props {
		recipe: SessionRecipe;
		disabled: boolean;
		onremove: () => void;
		/** The saved recipe's version when it is newer than this copy, else null. */
		newer: number | null;
		/** Uses the newer saved version in place of this copy. */
		onusenewer: () => void;
	}
</script>

<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';

	/** A recipe in the session as a pill: its name and version, Use vN when a newer version is saved, and Remove. */
	let { recipe, disabled, onremove, newer, onusenewer }: Props = $props();
</script>

<span class="pill">
	<Icon name="recipe" size={14} />
	<span class="name">{recipe.name} <span class="mono version">v{recipe.version}</span></span>
	{#if newer !== null}
		<button class="newer" type="button" {disabled} onclick={onusenewer}>Use v{newer}<span class="visually-hidden"> of {recipe.name}, saved since this copy</span></button>
	{/if}
	<Tip text="Remove from this session">
		<button class="remove" type="button" {disabled} onclick={onremove}>
			<Icon name="close" size={14} /><span class="visually-hidden">Remove {recipe.name} from this session</span>
		</button>
	</Tip>
</span>

<style>
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 28px;
		max-width: 100%;
		padding: 0 2px 0 var(--s-2);
		font: 500 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text);
		background: var(--accent-soft);
		border: 1px solid var(--accent);
		border-radius: 999px;
	}
	.pill > :global(svg) {
		flex: none;
		color: var(--accent);
	}
	.name {
		min-width: 0;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.version {
		font-weight: 400;
		color: var(--text-2);
	}
	.newer,
	.remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		min-width: 24px;
		min-height: 24px;
		padding: 0 var(--s-1);
		font: inherit;
		color: var(--text-2);
		background: none;
		border: 0;
		border-radius: 999px;
		cursor: pointer;
	}
	.newer {
		font-weight: 600;
		color: var(--text);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.remove {
		padding: 0;
	}
	.remove:hover:not(:disabled) {
		color: var(--danger);
	}
	.newer:focus-visible,
	.remove:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 1px;
	}
	.newer:disabled,
	.remove:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
</style>
