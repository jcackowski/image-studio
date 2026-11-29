<script module lang="ts">
	/** Dismissed for the rest of this page load, even if the studio remounts for another folder. */
	let dismissed = $state(false);
</script>

<script lang="ts">
	import { updated } from '$app/state';
	import IconButton from '#lib/components/IconButton.svelte';
	import { getStudio } from '../studio.svelte.ts';

	/** Offers a refresh once a newer build of the app has been deployed. It never reloads by itself. */
	const studio = getStudio();

	const shown = $derived(updated.current && !dismissed);
	const message = $derived(
		studio.anyTaskRunning
			? 'AI Image Studio was updated. Refresh when the current task finishes to get the new version.'
			: 'AI Image Studio was updated. Refresh to get the new version.'
	);
</script>

<!-- Announced from a region that is always there, so screen readers hear it when the banner appears. The text is
     fixed, so the wording changing as tasks start and end isn't announced again each time. -->
<div class="visually-hidden" role="status">{shown ? 'AI Image Studio was updated. A refresh gets the new version.' : ''}</div>

{#if shown}
	<section class="banner" aria-label="App update">
		<p>{message}</p>
		<div class="actions">
			<button class="btn primary small" type="button" onclick={() => location.reload()}>Refresh</button>
			<IconButton icon="close" label="Dismiss" onclick={() => (dismissed = true)} />
		</div>
	</section>
{/if}

<style>
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-4);
		padding: var(--s-2) var(--s-2) var(--s-2) var(--s-4);
		background: var(--ticket);
		border-bottom: 1px solid var(--grid);
	}
	p {
		flex: 1 1 18rem;
		min-width: 0;
		margin: 0;
		font-size: var(--step--1);
		color: var(--text);
	}
	.actions {
		display: flex;
		align-items: center;
		gap: var(--s-2);
	}
</style>
