<script lang="ts">
	import { onMount } from 'svelte';
	import { isDamaged, libUrl } from '../client/library-image';
	import { stripReferenceLines } from '../prompt';
	import Icon from './Icon.svelte';
	import type { SessionItem } from '../types';

	/** One session image at full size, with Download and Close. Escape or a click outside closes it. */
	interface Props {
		item: SessionItem;
		onclose: () => void;
	}

	let { item, onclose }: Props = $props();

	let dialog = $state<HTMLDialogElement>();
	let returnFocus: HTMLElement | null = null;

	const path = $derived(item.files[0]);
	const url = $derived(libUrl(path, item.sha256?.[0]));
	const fileName = $derived(path.split('/').pop() ?? 'image.png');
	const alt = $derived(stripReferenceLines(item.prompt));

	onMount(() => {
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialog?.showModal();
	});
</script>

<dialog
	bind:this={dialog}
	class="image-dialog"
	aria-labelledby="image-dialog-h"
	onclick={(e) => e.target === dialog && dialog?.close()}
	onclose={() => {
		onclose();
		if (returnFocus?.isConnected) returnFocus.focus();
	}}
>
	<div class="bar">
		<h2 id="image-dialog-h">Image #{item.seq}{#if item.title}<span class="title">{`, ${item.title}`}</span>{/if}</h2>
		<div class="actions">
			{#if url}
				<a class="btn small" href={url} download={fileName}><Icon name="download" size={16} />Download</a>
			{/if}
			<button class="btn small" type="button" onclick={() => dialog?.close()}><Icon name="close" size={16} />Close</button>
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
</dialog>

<style>
	.image-dialog {
		width: min(96vw, 80rem);
		max-width: 96vw;
		max-height: 94vh;
		padding: var(--s-3);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.image-dialog::backdrop {
		background: rgb(0 0 0 / 0.7);
	}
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
