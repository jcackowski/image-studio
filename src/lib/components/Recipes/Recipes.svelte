<script lang="ts">
	import RecipeEditor from './RecipeEditor.svelte';
	import RecipeList from './RecipeList.svelte';

	/** The Recipes view: every recipe (no id), or one recipe's editor. */
	interface Props {
		/** The recipe to edit, or null for the list. */
		id: string | null;
	}

	let { id }: Props = $props();
</script>

{#if id}
	<!-- Another recipe's address starts a fresh editor, so nothing from the last one carries over. -->
	{#key id}
		<RecipeEditor {id} />
	{/key}
{:else}
	<RecipeList />
{/if}
