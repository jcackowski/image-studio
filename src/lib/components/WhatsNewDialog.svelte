<script lang="ts">
	import Modal from '#lib/components/Modal.svelte';
	import { formatDate } from '#lib/client/format.ts';
	import { releasesByDay, type Release } from '#lib/whats-new.ts';

	/**
	 * Release notes, newest first, one list per day however many releases it had. The update banner shows the
	 * releases a tab missed, with Refresh to get them; the sidebar shows the ones this version knows about.
	 */
	interface Props {
		releases: Release[];
		/** Releases older than these may have been dropped from the list. */
		cutOff?: boolean;
		/** Reloads to the newer version; without it there's no Refresh button. */
		onrefresh?: () => void;
		onclose: () => void;
	}

	let { releases, cutOff = false, onrefresh, onclose }: Props = $props();

	let heading = $state<HTMLHeadingElement>();
	const days = $derived(releasesByDay(releases, formatDate));
</script>

<!-- Focus starts on the heading: the buttons come after the list, and focusing one would open a long list scrolled to its end. -->
<Modal --modal-width="32rem" backdropClose initialFocus={() => heading} {onclose}>
	{#snippet children({ headingId, close })}
		<h2 id={headingId} tabindex="-1" bind:this={heading}>What's new</h2>
		{#each days as day (day.key)}
			<section>
				<h3>{day.date}</h3>
				<ul>
					{#each day.notes as note, i (i)}<li>{note}</li>{/each}
				</ul>
			</section>
		{:else}
			<p class="empty">No release notes yet.</p>
		{/each}
		{#if cutOff}<p class="earlier">Earlier changes aren't listed.</p>{/if}
		<div class="row">
			{#if onrefresh}<button class="btn primary" type="button" onclick={onrefresh}>Refresh</button>{/if}
			<button class="btn" type="button" onclick={close}>Close</button>
		</div>
	{/snippet}
</Modal>

<style>
	h2 {
		font-size: var(--step-1);
		margin-bottom: var(--s-3);
	}
	section + section {
		margin-top: var(--s-4);
	}
	h3 {
		font-size: var(--step--1);
		font-weight: 600;
		color: var(--text-2);
		margin: 0 0 var(--s-1);
	}
	ul {
		margin: 0;
		padding-left: var(--s-4);
		display: grid;
		gap: var(--s-1);
		overflow-wrap: anywhere;
	}
	.empty {
		margin: 0;
		color: var(--text-2);
	}
	.earlier {
		margin: var(--s-4) 0 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.row {
		margin-top: var(--s-5);
	}
</style>
