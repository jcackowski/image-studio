<script lang="ts">
	import { formatUsd } from '#lib/client/format.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';

	/** A paid image that couldn't be saved to the folder: shown until it is saved, downloaded or discarded. */
	interface Props {
		unsaved: NonNullable<Composer['unsaved']>;
		busy: boolean;
		onretry: () => void;
		ondiscard: () => void;
	}

	let { unsaved, busy, onretry, ondiscard }: Props = $props();

	const uid = $props.id();
	const cost = $derived(unsaved.result.meta.costUsd);
</script>

<section class="panel unsaved" aria-labelledby="{uid}-h">
	<h2 id="{uid}-h" class="panel-title">Not saved yet</h2>
	<div class="body">
		{#each unsaved.images as img (img.url)}
			<img src={img.url} alt={unsaved.result.meta.prompt} />
		{/each}
		<p class="hint">
			This image was paid for{cost !== null ? ` (${formatUsd(cost)})` : ''} but isn't in your library folder. It stays here until you save or download it, or leave this page.
		</p>
	</div>
	<div class="row">
		<button class="btn primary" type="button" disabled={busy} onclick={onretry}>Try saving again</button>
		{#each unsaved.images as img, i (img.url)}
			<a class="btn" href={img.url} download={img.name}>Download{unsaved.images.length > 1 ? ` image ${i + 1}` : ''}</a>
		{/each}
		<button class="btn" type="button" disabled={busy} onclick={ondiscard}>Discard</button>
	</div>
</section>

<style>
	.unsaved {
		background: var(--ticket);
	}
	.body {
		display: grid;
		grid-template-columns: 6rem minmax(0, 1fr);
		gap: var(--s-3);
		align-items: start;
	}
	img {
		width: 6rem;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: var(--r-thumb);
	}
	.hint {
		margin: 0;
		line-height: var(--leading);
	}
</style>
