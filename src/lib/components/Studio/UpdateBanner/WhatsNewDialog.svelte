<script lang="ts">
	import Modal from '#lib/components/Modal.svelte';
	import { formatDateTime } from '#lib/client/format.ts';
	import type { Unseen } from '#lib/whats-new.ts';

	/** The releases deployed since this tab's build, newest first, with a way to refresh to them. */
	interface Props {
		unseen: Unseen;
		onclose: () => void;
	}

	let { unseen, onclose }: Props = $props();

	let heading = $state<HTMLHeadingElement>();
</script>

<!-- Focus starts on the heading: the buttons come after the list, and focusing one would open a long list scrolled to its end. -->
<Modal --modal-width="32rem" backdropClose initialFocus={() => heading} {onclose}>
	{#snippet children({ headingId, close })}
		<h2 id={headingId} tabindex="-1" bind:this={heading}>What's new</h2>
		{#each unseen.releases as release (release.id)}
			<section>
				<h3>{formatDateTime(release.id)}</h3>
				<ul>
					{#each release.notes as note, i (i)}<li>{note}</li>{/each}
				</ul>
			</section>
		{/each}
		{#if unseen.cutOff}<p class="earlier">Earlier changes aren't listed.</p>{/if}
		<div class="row">
			<button class="btn primary" type="button" onclick={() => location.reload()}>Refresh</button>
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
	.earlier {
		margin: var(--s-4) 0 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.row {
		margin-top: var(--s-5);
	}
</style>
