<script lang="ts">
	import { plural } from '#lib/client/format.ts';
	import { MAX_RECIPE_NAME_LENGTH } from '#lib/recipe-rules.ts';
	import Icon from '#lib/components/Icon.svelte';
	import NameDialog from '#lib/components/NameDialog.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { startFromRecipe } from '#lib/components/Session/session-actions.ts';
	import type { Recipe } from '#lib/types.ts';
	import RecipeCard from './RecipeCard.svelte';

	/** Every recipe, by name, with New recipe; each card starts a session from it or opens its editor. */
	const studio = getStudio();

	let creating = $state(false);
	let starting = $state(false);

	async function start(r: Recipe) {
		starting = true;
		try {
			await startFromRecipe(studio, r);
		} catch (e) {
			studio.sayError(`Couldn't start a session from ${r.name}: ${(e as Error).message}`);
		} finally {
			starting = false;
		}
	}
</script>

<!-- Back from another window: recipe files may have been changed or added there. -->
<svelte:window onfocus={() => studio.loadRecipes()} />

<View heading="Recipes">
	<section class="panel" aria-label="Recipes">
		<div class="panel-head">
			<button class="btn primary" type="button" disabled={studio.libBusy} onclick={() => (creating = true)}><Icon name="plus" size={16} />New recipe</button>
		</div>
		{#if studio.recipes.length}
			<p class="hint">
				{plural(studio.recipes.length, 'recipe')}, by name. They belong to no workspace; a session started from one goes in {studio.currentWorkspace.name}.
			</p>
			<ul class="grid">
				{#each studio.recipes as r (r.id)}
					<li><RecipeCard recipe={r} busy={starting || studio.libBusy} onstart={() => start(r)} /></li>
				{/each}
			</ul>
		{:else}
			<div class="empty">
				<p><strong>No recipes yet.</strong></p>
				<p class="hint">
					A recipe keeps a character, style or place the same across sessions: Always lines that describe it, the reference images that show it, and the settings to start with. Make one with New recipe, then start sessions from it.
				</p>
			</div>
		{/if}
	</section>
</View>

{#if creating}
	<NameDialog
		heading="New recipe"
		hint={`Up to ${MAX_RECIPE_NAME_LENGTH} characters, and different from every other recipe's name, including those in the trash. Sessions show it, e.g. "Mara" or "Ink wash".`}
		maxLength={MAX_RECIPE_NAME_LENGTH}
		saveLabel="Create"
		onsave={(name) => studio.createRecipe(name)}
		onclose={() => (creating = false)}
	/>
{/if}

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: var(--s-4);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.grid li {
		display: grid;
		min-width: 0;
	}
	.empty {
		display: grid;
		gap: var(--s-2);
		padding: var(--s-5);
		border: 1px dashed var(--control);
		border-radius: 8px;
	}
	.empty p {
		margin: 0;
		max-width: 60ch;
	}
</style>
