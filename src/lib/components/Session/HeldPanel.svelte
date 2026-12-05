<script lang="ts">
	import { costLabel } from '#lib/client/format.ts';
	import type { Held } from '#lib/client/composer.svelte.ts';
	import { sniffImage } from '#lib/data/library.ts';

	/**
	 * A marked change's paid answers that didn't line up with their marked areas, held unsaved: download each, or
	 * discard them all. The image worked on is never replaced by them.
	 */
	interface Props {
		held: Held;
		busy: boolean;
		ondiscard: () => void;
	}

	let { held, busy, ondiscard }: Props = $props();

	const uid = $props.id();
	const costs = $derived(held.answers.map((a) => a.held.meta.costUsd));
	const paid = $derived(costs.every((c) => c !== null) ? ` (${costLabel(costs.reduce<number>((t, c) => t + c!, 0))}, already paid)` : '');
	const one = $derived(held.answers.length === 1);
	const fileName = (bytes: Uint8Array, i: number) => `model-image${one ? '' : `-${i + 1}`}.${sniffImage(bytes) ?? 'png'}`;
</script>

<section class="panel waiting" aria-labelledby="{uid}-h">
	<h2 id="{uid}-h" class="panel-title">Not saved yet</h2>
	<div class="body">
		<div class="thumbs">
			{#each held.answers as a, i (a.url)}
				<img src={a.url} alt="What the model drew{one ? '' : `, image ${i + 1}`}" />
			{/each}
		</div>
		<p class="hint">
			{held.reason} You can download {one ? "the model's image" : "the model's images"}{paid}. {one ? 'It stays' : 'They stay'} here until you discard
			{one ? 'it' : 'them'} or leave this page.
		</p>
	</div>
	<div class="row">
		{#each held.answers as a, i (a.url)}
			<a class="btn" href={a.url} download={fileName(a.held.images[0].bytes, i)}>{one ? "Download the model's image" : `Download image ${i + 1}`}</a>
		{/each}
		<button class="btn" type="button" disabled={busy} onclick={ondiscard}>Discard</button>
	</div>
</section>

<style>
	.waiting {
		background: var(--ticket);
	}
	.body {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--s-3);
		align-items: start;
	}
	.thumbs {
		display: flex;
		gap: var(--s-2);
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
