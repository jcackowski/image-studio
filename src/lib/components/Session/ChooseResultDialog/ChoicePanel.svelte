<script lang="ts">
	import { costLabel, shortModel } from '#lib/client/format.ts';
	import type { Choice } from '#lib/client/composer.svelte.ts';

	/** A marked change's image waiting for your choice while its dialog is closed: reopen it, or discard the image. */
	interface Props {
		choice: Choice;
		busy: boolean;
		onchoose: () => void;
		ondiscard: () => void;
	}

	let { choice, busy, onchoose, ondiscard }: Props = $props();

	const uid = $props.id();
	const cost = $derived(choice.pasted.meta.costUsd);
</script>

<section class="panel waiting" aria-labelledby="{uid}-h">
	<h2 id="{uid}-h" class="panel-title">Not saved yet</h2>
	<div class="body">
		<img src={choice.urls.pasted} alt="#{choice.from} with the marked areas pasted from the model's image" />
		<p class="hint">
			The image from {shortModel(choice.pasted.meta.model)} didn't line up with #{choice.from}. Choose how to use it{cost !== null ? ` (${costLabel(cost)}, already paid)` : ''}. It stays here until you choose or leave this page.
		</p>
	</div>
	<div class="row">
		<button class="btn primary" type="button" disabled={busy} onclick={onchoose}>Choose…</button>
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
