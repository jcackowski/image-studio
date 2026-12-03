<script lang="ts">
	import { costLabel, shortModel } from '#lib/client/format.ts';
	import type { Placing } from '#lib/client/composer.svelte.ts';
	import { sniffImage } from '#lib/data/library.ts';

	/**
	 * A marked change's image held unsaved while its dialog is closed: reopen it to line up the areas, or, when they
	 * couldn't be pasted at all, download the model's own image; discard it either way.
	 */
	interface Props {
		placing: Placing;
		busy: boolean;
		onopen: () => void;
		ondiscard: () => void;
	}

	let { placing, busy, onopen, ondiscard }: Props = $props();

	const uid = $props.id();
	const cost = $derived(placing.held.meta.costUsd);
	const fileName = $derived(`model-image.${sniffImage(placing.held.images[0].bytes) ?? 'png'}`);
	const paid = $derived(cost !== null ? ` (${costLabel(cost)}, already paid)` : '');
</script>

<section class="panel waiting" aria-labelledby="{uid}-h">
	<h2 id="{uid}-h" class="panel-title">Not saved yet</h2>
	<div class="body">
		{#if placing.failed}
			<img src={placing.url} alt="What the model drew" />
			<p class="hint">{placing.failed} You can download the model's image{paid}. It stays here until you discard it or leave this page.</p>
		{:else}
			<img src={placing.url} alt="#{placing.from} with the marked areas pasted from the model's image" />
			<p class="hint">
				The image from {shortModel(placing.held.meta.model)} didn't line up with #{placing.from}. Line up its marked areas to save it{paid}. It stays here until
				you save it or leave this page.
			</p>
		{/if}
	</div>
	<div class="row">
		{#if placing.failed}
			<a class="btn" href={placing.url} download={fileName}>Download the model's image</a>
		{:else}
			<button class="btn primary" type="button" disabled={busy} onclick={onopen}>Line up…</button>
		{/if}
		<button class="btn" type="button" disabled={busy} onclick={ondiscard}>Discard</button>
	</div>
</section>

<style>
	.waiting {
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
