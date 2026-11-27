<script lang="ts">
	import { isDamaged, libUrl } from '#lib/client/library-image.ts';
	import { stripReferenceLines } from '#lib/prompt.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import type { SessionItem } from '#lib/types.ts';

	/**
	 * One session image at full size, with Download and Close, and Mark changes when it is the image worked on.
	 * Escape or a click outside closes it.
	 */
	interface Props {
		item: SessionItem;
		/** Closes the viewer and opens Mark changes; given only for the image worked on. */
		onmark?: () => void;
		onclose: () => void;
	}

	let { item, onmark, onclose }: Props = $props();

	const path = $derived(item.files[0]);
	const url = $derived(libUrl(path, item.sha256[0]));
	const fileName = $derived(path.split('/').pop() ?? 'image.png');
	const alt = $derived(stripReferenceLines(item.prompt));
</script>

<Modal --modal-width="80rem" --modal-max-height="94vh" --modal-padding="var(--s-3)" --modal-backdrop="var(--backdrop-strong)" backdropClose {onclose}>
	{#snippet children({ headingId, close })}
		<div class="bar">
			<h2 id={headingId}>Image #{item.seq}{#if item.title}<span class="title">{`, ${item.title}`}</span>{/if}</h2>
			<div class="actions">
				{#if onmark && !isDamaged(path)}
					<button
						class="btn small"
						type="button"
						onclick={() => {
							close();
							onmark();
						}}><Icon name="edit" size={16} />Mark changes</button
					>
				{/if}
				{#if url}
					<a class="btn small" href={url} download={fileName}><Icon name="download" size={16} />Download</a>
				{/if}
				<button class="btn small" type="button" onclick={close}><Icon name="close" size={16} />Close</button>
			</div>
		</div>
		<div class="frame">
			{#if isDamaged(path)}
				<p class="hint">This image is damaged or incomplete.</p>
			{:else if url}
				<img src={url} {alt} />
			{:else}
				<p class="hint" role="status">Loading the image…</p>
			{/if}
		</div>
	{/snippet}
</Modal>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-4);
		margin-bottom: var(--s-3);
	}
	h2 {
		margin: 0;
		font-size: var(--step-0);
		font-weight: 600;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.title {
		font-weight: 400;
		color: var(--text-2);
	}
	.actions {
		display: flex;
		gap: var(--s-2);
	}
	.actions .btn {
		gap: var(--s-1);
	}
	.frame {
		display: grid;
		place-items: center;
		min-height: 12rem;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	img {
		display: block;
		max-width: 100%;
		max-height: calc(94vh - 6rem);
		object-fit: contain;
	}
	.hint {
		margin: var(--s-5);
	}
</style>
