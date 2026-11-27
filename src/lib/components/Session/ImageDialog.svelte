<script lang="ts">
	import { isDamaged, libUrl } from '#lib/client/library-image.ts';
	import { stripReferenceLines } from '#lib/prompt.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import type { SessionItem } from '#lib/types.ts';

	/**
	 * One session image at full size, with Download and Close, and Mark changes when it is the image worked on.
	 * Previous and Next (and the left and right arrow keys) step through `items` in the history's order, stopping at
	 * its ends. Escape or a click outside closes it.
	 */
	interface Props {
		item: SessionItem;
		/** The session's images in the order the history shows them. */
		items: SessionItem[];
		/** Shows another image of `items`. */
		onstep: (item: SessionItem) => void;
		/** The image the next message works on, which alone offers Mark changes. */
		currentUid: string | null;
		/** Closes the viewer and opens Mark changes for the image worked on. */
		onmark: () => void;
		onclose: () => void;
	}

	let { item, items, onstep, currentUid, onmark, onclose }: Props = $props();

	const path = $derived(item.files[0]);
	const url = $derived(libUrl(path, item.sha256[0]));
	const fileName = $derived(path.split('/').pop() ?? 'image.png');
	const alt = $derived(stripReferenceLines(item.prompt));
	const index = $derived(items.findIndex((x) => x.uid === item.uid));
	const stepping = $derived(items.length > 1 && index >= 0);

	function step(by: -1 | 1) {
		const to = index + by;
		if (index < 0 || to < 0 || to >= items.length) return;
		// The button for this direction is disabled at the end, so focus moves to its partner rather than being lost.
		const pressed = document.activeElement;
		if ((to === 0 || to === items.length - 1) && pressed instanceof HTMLElement && pressed.dataset.step === String(by)) {
			pressed.parentElement?.querySelector<HTMLElement>(`[data-step="${-by}"]`)?.focus();
		}
		onstep(items[to]);
	}

	/** A sideways swipe on the image with a finger or pen steps: towards the left for the next image, as in the strip. */
	function swipe(el: HTMLElement) {
		let start: { id: number; x: number; y: number } | null = null;
		const down = (e: PointerEvent) => {
			if (e.pointerType !== 'mouse' && e.isPrimary) start = { id: e.pointerId, x: e.clientX, y: e.clientY };
		};
		const up = (e: PointerEvent) => {
			if (!start || e.pointerId !== start.id) return;
			const dx = e.clientX - start.x;
			const dy = e.clientY - start.y;
			start = null;
			if (Math.abs(dx) >= 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
		};
		const cancel = () => (start = null);
		el.addEventListener('pointerdown', down);
		el.addEventListener('pointerup', up);
		el.addEventListener('pointercancel', cancel);
		return () => {
			el.removeEventListener('pointerdown', down);
			el.removeEventListener('pointerup', up);
			el.removeEventListener('pointercancel', cancel);
		};
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		step(e.key === 'ArrowLeft' ? -1 : 1);
	}
</script>

<svelte:window {onkeydown} />

<!-- On the image's edges on wider screens, or beside the position line on phones; CSS shows one pair. -->
{#snippet stepButton(where: 'over' | 'inline', by: -1 | 1)}
	<button
		class={['step', where, by < 0 ? 'prev' : 'next']}
		type="button"
		data-step={by}
		aria-keyshortcuts={by < 0 ? 'ArrowLeft' : 'ArrowRight'}
		title={by < 0 ? 'Previous image (←)' : 'Next image (→)'}
		disabled={by < 0 ? index === 0 : index === items.length - 1}
		onclick={() => step(by)}
	>
		<Icon name={by < 0 ? 'left' : 'right'} size={where === 'over' ? 20 : 16} /><span class="visually-hidden">{by < 0 ? 'Previous image' : 'Next image'}</span>
	</button>
{/snippet}

<Modal --modal-width="80rem" --modal-max-height="94vh" --modal-padding="var(--s-3)" --modal-backdrop="var(--backdrop-strong)" backdropClose {onclose}>
	{#snippet children({ headingId, close })}
		<div class="bar">
			<h2 id={headingId}>Image #{item.seq}{#if item.title}<span class="title">{`, ${item.title}`}</span>{/if}</h2>
			<div class="actions">
				{#if item.uid === currentUid && !isDamaged(path)}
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
		<div class="frame" {@attach swipe}>
			{#if isDamaged(path)}
				<p class="hint">This image is damaged or incomplete.</p>
			{:else if url}
				<img src={url} {alt} />
			{:else}
				<p class="hint" role="status">Loading the image…</p>
			{/if}
			{#if stepping}
				{@render stepButton('over', -1)}
				{@render stepButton('over', 1)}
			{/if}
		</div>
		{#if stepping}
			<div class="pos">
				{@render stepButton('inline', -1)}
				<p class="hint" aria-live="polite"><span class="visually-hidden">Image #{item.seq}, </span>{index + 1} of {items.length} in the history, newest first. <span class="keys">← and → step through them.</span></p>
				{@render stepButton('inline', 1)}
			</div>
		{/if}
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
		position: relative;
		/* Sideways drags are swipes between images; the browser keeps vertical scrolling and pinch zoom. */
		touch-action: pan-y pinch-zoom;
		display: grid;
		place-items: center;
		min-height: 12rem;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	img {
		display: block;
		max-width: 100%;
		max-height: calc(94vh - 8rem);
		object-fit: contain;
	}
	.hint {
		margin: var(--s-5);
	}
	.step {
		display: grid;
		place-items: center;
		padding: 0;
		color: var(--text);
		cursor: pointer;
	}
	.step:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.step:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}
	.step.over {
		position: absolute;
		top: 50%;
		width: var(--target-main);
		height: var(--target-main);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 50%;
		/* Lifts the button off whatever part of the image it sits on, light or dark. */
		box-shadow: 0 1px 6px var(--backdrop-strong);
		transform: translateY(-50%);
	}
	.step.over.prev {
		left: var(--s-2);
	}
	.step.over.next {
		right: var(--s-2);
	}
	.step.over:hover:not(:disabled) {
		border-color: var(--text);
	}
	.step.inline {
		display: none;
		flex: none;
		width: var(--target-main);
		height: var(--target-main);
		background: none;
		border: 0;
		border-radius: var(--r-control);
	}
	.pos {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--s-1);
		margin-top: var(--s-2);
	}
	.pos .hint {
		margin: 0;
		font-size: var(--step--1);
		text-align: center;
	}
	/* Phones: the arrows sit beside the position line instead of over the image, and there are no arrow keys to press. */
	@media (max-width: 50rem) {
		.step.over,
		.keys {
			display: none;
		}
		.step.inline {
			display: grid;
		}
	}
</style>
