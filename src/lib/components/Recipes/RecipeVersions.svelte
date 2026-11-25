<script lang="ts">
	import { formatDateTime, plural } from '#lib/client/format.ts';
	import type { Recipe } from '#lib/types.ts';

	/** The saved version, then earlier ones newest first, each with what it held and Restore. */
	interface Props {
		recipe: Recipe;
		disabled: boolean;
		onrestore: (version: number) => void;
	}

	let { recipe, disabled, onrestore }: Props = $props();

	const held = (v: Pick<Recipe, 'always' | 'references'>) => `${plural(v.always.length, 'Always line')}, ${plural(v.references.length, 'reference')}`;
</script>

<ol class="gone-list versions">
	<li>
		<p>
			<strong>Version {recipe.version} <span class="now">(saved)</span></strong>
			<span class="hint">{formatDateTime(recipe.updatedAt)}, {held(recipe)}</span>
		</p>
	</li>
	{#each recipe.history as v (v.version)}
		<li>
			<p>
				<strong>Version {v.version}</strong>
				<span class="hint">{formatDateTime(v.at)}, {held(v)}</span>
			</p>
			<button class="btn small" type="button" {disabled} onclick={() => onrestore(v.version)}>Restore<span class="visually-hidden"> version {v.version}</span></button>
		</li>
	{/each}
</ol>

<style>
	.versions {
		margin: 0;
		gap: var(--s-2);
	}
	.now {
		font-weight: 400;
		color: var(--text-2);
	}
</style>
