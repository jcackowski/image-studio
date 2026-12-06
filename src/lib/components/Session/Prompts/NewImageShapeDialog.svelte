<script lang="ts">
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { formatUsd } from '#lib/client/format.ts';
	import Modal from '#lib/components/Modal.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { changeNewImage } from '#lib/components/Session/session-actions.ts';
	import ShapeFields from './ShapeFields.svelte';

	/**
	 * Asked at Send for a new image (a session's first, or the first after New shot): its aspect and resolution,
	 * filled in with the session's choice, so Enter sends at the shape shown. A change is kept as the session's
	 * choice straight away, so the estimate follows it; Cancel sends nothing.
	 */
	interface Props {
		c: Composer;
		onsend: () => void;
		onclose: () => void;
	}

	let { c, onsend, onclose }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();
	let sendButton = $state<HTMLButtonElement>();

	const offers = $derived(studio.offers(c.session.target));
	const estimate = $derived(c.preview?.estimate ?? null);
</script>

<Modal --modal-width="28rem" describedby="{uid}-hint" initialFocus={() => sendButton} {onclose}>
	{#snippet children({ headingId, close })}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				close();
				onsend();
			}}
		>
			<h2 id={headingId}>Shape of the new image</h2>
			<ShapeFields value={c.session.newImage} aspects={offers.aspect} resolutions={offers.resolution} disabled={studio.isBusy} empty={null} onchange={(shape) => changeNewImage(studio, c, shape)} />
			<p class="hint" id="{uid}-hint">Later changes in this shot keep this shape. Your choice is remembered for the next session.</p>
			{#if estimate}<p class="hint">Estimated cost <span class="mono">~{formatUsd(estimate.usd)}</span></p>{/if}
			<div class="row">
				<button class="btn primary" type="submit" bind:this={sendButton} disabled={studio.isBusy}>Send</button>
				<button class="btn" type="button" onclick={close}>Cancel</button>
			</div>
		</form>
	{/snippet}
</Modal>

<style>
	form {
		display: grid;
		gap: var(--s-3);
	}
	h2 {
		font-size: var(--step-1);
	}
	p {
		margin: 0;
	}
	.hint {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
		margin-top: var(--s-1);
	}
</style>
