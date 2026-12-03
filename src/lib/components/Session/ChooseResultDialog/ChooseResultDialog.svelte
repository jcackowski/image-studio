<script lang="ts">
	import { costLabel, shortModel } from '#lib/client/format.ts';
	import type { Choice } from '#lib/client/composer.svelte.ts';
	import Modal from '#lib/components/Modal.svelte';

	/**
	 * A marked change whose image from the model didn't line up with the image marked: shows its areas pasted after
	 * fitting, and its whole image, to save one or discard both. Closing it decides nothing (onclose); the session
	 * then shows a Not saved yet panel.
	 */
	interface Props {
		choice: Choice;
		busy: boolean;
		onuse: (which: 'pasted' | 'whole') => void;
		ondiscard: () => void;
		onclose: () => void;
	}

	let { choice, busy, onuse, ondiscard, onclose }: Props = $props();

	const uid = $props.id();
	/** Focused on open, so Enter pastes the areas. */
	let pasteButton = $state<HTMLButtonElement>();
	const meta = $derived(choice.pasted.meta);
	const paid = $derived(meta.costUsd === null ? 'It is already paid for.' : `It is already paid for (${costLabel(meta.costUsd)}).`);
</script>

<Modal --modal-width="60rem" describedby="{uid}-d" initialFocus={() => pasteButton} {onclose}>
	{#snippet children({ headingId, close })}
		<div class="choose">
			<h2 id={headingId}>The image didn't line up with #{choice.from}</h2>
			<p id="{uid}-d">
				{shortModel(meta.model)} drew the picture a little larger, smaller or moved, so its marked areas can't be pasted exactly. Choose how to use it. {paid}
			</p>

			<div class="ways">
				<figure>
					<a href={choice.urls.pasted} target="_blank" rel="noopener" title="Open full size in a new tab">
						<img src={choice.urls.pasted} alt="#{choice.from} with the marked areas pasted from the model's image" />
					</a>
					<figcaption>
						<strong>Areas pasted into #{choice.from}</strong>
						<span class="hint">The model's image is fitted over #{choice.from} and only the marked areas are taken. The rest stays as it was.</span>
					</figcaption>
				</figure>
				<figure>
					<a href={choice.urls.whole} target="_blank" rel="noopener" title="Open full size in a new tab">
						<img src={choice.urls.whole} alt="Everything the model drew" />
					</a>
					<figcaption>
						<strong>The model's whole image</strong>
						<span class="hint">Everything the model drew, so the whole picture is redrawn.</span>
					</figcaption>
				</figure>
			</div>

			<div class="actions">
				<button class="btn primary" type="button" bind:this={pasteButton} disabled={busy} onclick={() => onuse('pasted')}>Paste the areas</button>
				<button class="btn" type="button" disabled={busy} onclick={() => onuse('whole')}>Use the whole image</button>
				<button class="btn" type="button" disabled={busy} onclick={ondiscard}>Discard</button>
				<button class="btn" type="button" onclick={close}>Decide later</button>
			</div>
		</div>
	{/snippet}
</Modal>

<style>
	.choose {
		display: grid;
		gap: var(--s-4);
	}
	h2 {
		font-size: var(--step-2);
	}
	p {
		margin: 0;
		line-height: var(--leading);
	}
	.ways {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
		gap: var(--s-4);
	}
	figure {
		margin: 0;
		display: grid;
		gap: var(--s-2);
		align-content: start;
		min-width: 0;
	}
	figure a {
		display: block;
		border-radius: var(--r-thumb);
	}
	img {
		display: block;
		width: 100%;
		max-height: 45vh;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	figcaption {
		display: grid;
		gap: var(--s-1);
	}
	.hint {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
	/* Phones: shorter previews and the buttons two by two, so they are on screen with the previews. */
	@media (width < 40rem) {
		.choose {
			gap: var(--s-3);
		}
		img {
			max-height: 18vh;
		}
		.actions {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		/* Half the width is too narrow for "Use the whole image" on one line at 320 px: let labels wrap. */
		.actions .btn {
			white-space: normal;
			padding: var(--s-1) var(--s-2);
		}
	}
</style>
