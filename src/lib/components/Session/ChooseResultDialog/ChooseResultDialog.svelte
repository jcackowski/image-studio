<script lang="ts">
	import { RadioGroup } from 'bits-ui';
	import { costLabel, shortModel } from '#lib/client/format.ts';
	import { libUrl } from '#lib/client/library-image.ts';
	import type { Choice } from '#lib/client/composer.svelte.ts';
	import Modal from '#lib/components/Modal.svelte';

	/**
	 * A marked change whose image from the model didn't line up with the image marked: one view that switches between
	 * that image as it was, its areas pasted after fitting, the model's whole image (lined up with it), and where they
	 * differ, to save one way or discard both. Closing it decides nothing (onclose); the session then shows a Not
	 * saved yet panel.
	 */
	interface Props {
		choice: Choice;
		busy: boolean;
		onuse: (which: 'pasted' | 'whole') => void;
		ondiscard: () => void;
		onclose: () => void;
	}

	let { choice, busy, onuse, ondiscard, onclose }: Props = $props();

	type View = 'before' | 'pasted' | 'whole' | 'differences';

	const uid = $props.id();
	/** Focused on open, so Enter pastes the areas. */
	let pasteButton = $state<HTMLButtonElement>();
	let view = $state<View>('pasted');
	const meta = $derived(choice.pasted.meta);
	const paid = $derived(meta.costUsd === null ? 'It is already paid for.' : `It is already paid for (${costLabel(meta.costUsd)}).`);
	const n = $derived(choice.from);

	/** The views in the switch's order; the image as it was only while it is still in the session. */
	const views = $derived(
		(
			[
				{
					id: 'before',
					label: `#${n} as it was`,
					src: choice.before ? libUrl(choice.before.path, choice.before.sha256) : undefined,
					alt: `#${n} before this change`,
					caption: `#${n} before this change.`
				},
				{
					id: 'pasted',
					label: 'Areas pasted',
					src: choice.urls.pasted,
					alt: `#${n} with the marked areas pasted from the model's image`,
					caption: `What Paste the areas saves: the model's image fitted over #${n}, and only the marked areas taken from it. The rest stays as it was.`
				},
				{
					id: 'whole',
					label: 'Whole image',
					src: choice.urls.whole,
					alt: `Everything the model drew, lined up with #${n}`,
					caption: `Everything the model drew, lined up with #${n} to compare. Use the whole image saves it as the model made it, so the whole picture is redrawn.`
				},
				{
					id: 'differences',
					label: 'Differences',
					src: choice.urls.differences,
					alt: `#${n} dimmed, with the places the model's whole image changes tinted and the marked areas outlined`,
					caption: `Tinted: where the model's whole image differs from #${n}. Outlined: your marked areas, where Paste the areas takes the model's changes.`
				}
			] as const
		).filter((v) => v.id !== 'before' || choice.before)
	);
	const shown = $derived(views.find((v) => v.id === view) ?? views[0]);

	/** Keys 1 to 4 pick a view, so you can flip between them while looking at the image. */
	function onkeydown(e: KeyboardEvent) {
		if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
		const v = views[Number(e.key) - 1];
		if (!v) return;
		e.preventDefault();
		view = v.id;
	}
</script>

<svelte:window {onkeydown} />

<Modal --modal-width="60rem" describedby="{uid}-d" initialFocus={() => pasteButton} {onclose}>
	{#snippet children({ headingId, close })}
		<div class="choose">
			<h2 id={headingId}>The image didn't line up with #{n}</h2>
			<p id="{uid}-d">
				{shortModel(meta.model)} drew the picture a little larger, smaller or moved, so its marked areas can't be pasted exactly. Choose how to use it. {paid}
			</p>

			<div class="compare">
				<RadioGroup.Root class="segments" orientation="horizontal" value={view} onValueChange={(v) => (view = v as View)} aria-label="Show">
					{#each views as v (v.id)}
						<RadioGroup.Item class="segment" value={v.id}>{v.label}</RadioGroup.Item>
					{/each}
				</RadioGroup.Root>
				<figure>
					<a href={shown.src} target="_blank" rel="noopener" title="Open full size in a new tab">
						<img src={shown.src} alt={shown.alt} />
					</a>
					<figcaption class="hint">{shown.caption}</figcaption>
				</figure>
				<p class="hint keys">Keys 1 to {views.length} switch the view.</p>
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
	.compare {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	figure {
		margin: 0;
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	figure a {
		display: block;
		border-radius: var(--r-thumb);
	}
	img {
		display: block;
		width: 100%;
		height: 55vh;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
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
	/* Touch screens have no number keys to hand. */
	@media (pointer: coarse) {
		.keys {
			display: none;
		}
	}
	/* Phones: the switch two by two, a shorter view and the buttons two by two, so all are on screen together. */
	@media (width < 40rem) {
		.choose {
			gap: var(--s-3);
		}
		.compare :global(.segments) {
			grid-auto-flow: row;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		/* The picture's own height, so a wide picture leaves no empty band above and below it. */
		img {
			height: auto;
			max-height: 40vh;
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
