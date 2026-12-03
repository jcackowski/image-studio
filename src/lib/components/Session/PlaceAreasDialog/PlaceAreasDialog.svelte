<script lang="ts">
	import { costLabel, shortModel } from '#lib/client/format.ts';
	import type { Placing } from '#lib/client/composer.svelte.ts';
	import type { Offset, Placer } from '#lib/client/paste-back.ts';
	import { MARK_COLOURS } from '#lib/marks.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';

	/**
	 * A marked change whose image from the model didn't line up with the image marked: each marked area shown close
	 * up, pasted where the model's image was fitted, to move into place by pixels (arrow keys or the arrow buttons)
	 * and check against the image as it was (Show original, while held). Saving pastes every area at its offset.
	 * Closing it decides nothing (onclose); the session then shows a Not saved yet panel.
	 */
	interface Props {
		placing: Placing & { placer: Placer };
		busy: boolean;
		onnudge: (by: Offset | 'reset') => void;
		onarea: (area: number) => void;
		onsave: () => void;
		ondiscard: () => void;
		onclose: () => void;
	}

	let { placing, busy, onnudge, onarea, onsave, ondiscard, onclose }: Props = $props();

	/** The largest the view enlarges an area: past this a pixel is big enough to judge and the area loses its context. */
	const MAX_ZOOM = 8;
	/** Below this enlargement the view is drawn smooth; above it, as square pixels, so a one-pixel move shows. */
	const SHARP_ZOOM = 2;

	const uid = $props.id();
	/** Focused on open, so Enter saves the areas as fitted. */
	let saveButton = $state<HTMLButtonElement>();
	/** The image as it was is showing, while Show original is held. */
	let original = $state(false);
	let shownWidth = $state(0);

	const meta = $derived(placing.held.meta);
	const paid = $derived(meta.costUsd === null ? 'It is already paid for.' : `It is already paid for (${costLabel(meta.costUsd)}).`);
	const n = $derived(placing.from);
	const count = $derived(placing.placer.count);
	const area = $derived(placing.area);
	const offset = $derived(placing.offsets[area] ?? ([0, 0] as const));
	const box = $derived(placing.placer.viewBox(area));
	const zoom = $derived(shownWidth / box.w);

	/** Where the area is, in words, for the line under the view and screen readers. */
	const moved = $derived.by(() => {
		const [x, y] = offset;
		const parts = [x && `${Math.abs(x)} px ${x > 0 ? 'right' : 'left'}`, y && `${Math.abs(y)} px ${y > 0 ? 'down' : 'up'}`].filter(Boolean);
		return parts.length ? `Moved ${parts.join(', ')} from where it was fitted.` : 'Where it was fitted.';
	});

	/** Draws the area as pasted at its offset, or the image as it was while Show original is held. */
	function draw(canvas: HTMLCanvasElement) {
		const img = original ? placing.placer.original(area) : placing.placer.view(area, offset);
		canvas.width = img.width;
		canvas.height = img.height;
		canvas.getContext('2d')?.putImageData(img, 0, 0);
	}

	const ARROWS: Record<string, Offset> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

	/** Arrow keys move the area (Shift: ten pixels); [ and ] step through the areas. */
	function onkeydown(e: KeyboardEvent) {
		if (e.altKey || e.ctrlKey || e.metaKey || busy) return;
		const step = ARROWS[e.key];
		if (step) {
			e.preventDefault();
			const by = e.shiftKey ? 10 : 1;
			onnudge([step[0] * by, step[1] * by]);
		} else if ((e.key === '[' || e.key === ']') && !e.repeat) {
			e.preventDefault();
			onarea((area + (e.key === ']' ? 1 : count - 1)) % count);
		}
	}

	/** Show original works while held: by pointer, or by Space or Enter on the button. */
	function holdKey(e: KeyboardEvent, down: boolean) {
		if (e.key !== ' ' && e.key !== 'Enter') return;
		e.preventDefault();
		original = down;
	}
</script>

<svelte:window {onkeydown} />

<Modal --modal-width="48rem" describedby="{uid}-d" initialFocus={() => saveButton} {onclose}>
	{#snippet children({ headingId, close })}
		<div class="place">
			<h2 id={headingId}>Line up the change on #{n}</h2>
			<p id="{uid}-d">
				{shortModel(meta.model)} drew the picture a little larger, smaller or moved. Its marked {count === 1 ? 'area is' : 'areas are'} fitted into place: check
				{count === 1 ? 'it' : 'each one'} and move it if it's off. {paid}
			</p>

			<div class="work">
			<div class="view">
				{#if count > 1}
					<div class="areas">
						<button class="btn" type="button" disabled={busy} onclick={() => onarea((area + count - 1) % count)}>Previous</button>
						<span class="which" aria-live="polite">
							<span class="badge" aria-hidden="true" style:background="var(--mark-{area + 1})">{area + 1}</span>
							Area {area + 1} of {count}<span class="visually-hidden">, {MARK_COLOURS[area]}</span>
						</span>
						<button class="btn" type="button" disabled={busy} onclick={() => onarea((area + 1) % count)}>Next</button>
					</div>
				{/if}
				<div
					class="frame"
					style:--w={box.w}
					style:--h={box.h}
					style:--most="{box.w * MAX_ZOOM}px"
					role="img"
					aria-label={original ? `Area ${area + 1} of #${n} as it was` : `Area ${area + 1} pasted from the model's image`}
				>
					<canvas class={{ sharp: zoom >= SHARP_ZOOM }} bind:clientWidth={shownWidth} {@attach draw}></canvas>
				</div>
				<p class="hint" aria-live="polite">{original ? `#${n} as it was.` : moved}</p>
			</div>

			<div class="controls">
				<div class="pad" role="group" aria-label="Move the area">
					<button class="btn up" type="button" disabled={busy} onclick={() => onnudge([0, -1])}><Icon name="up" size={16} /><span class="visually-hidden">Move up 1 pixel</span></button>
					<button class="btn left" type="button" disabled={busy} onclick={() => onnudge([-1, 0])}><Icon name="left" size={16} /><span class="visually-hidden">Move left 1 pixel</span></button>
					<button class="btn right" type="button" disabled={busy} onclick={() => onnudge([1, 0])}><Icon name="right" size={16} /><span class="visually-hidden">Move right 1 pixel</span></button>
					<button class="btn down" type="button" disabled={busy} onclick={() => onnudge([0, 1])}><Icon name="down" size={16} /><span class="visually-hidden">Move down 1 pixel</span></button>
				</div>
				<div class="checks">
					<button
						class="btn"
						type="button"
						aria-pressed={original}
						onpointerdown={(e) => {
							e.currentTarget.setPointerCapture(e.pointerId);
							original = true;
						}}
						onpointerup={() => (original = false)}
						onpointercancel={() => (original = false)}
						onkeydown={(e) => holdKey(e, true)}
						onkeyup={(e) => holdKey(e, false)}
						onblur={() => (original = false)}>Hold to show original</button
					>
					<button class="btn" type="button" disabled={busy || (offset[0] === 0 && offset[1] === 0)} onclick={() => onnudge('reset')}>Back to fitted</button>
				</div>
			</div>
			</div>
			<p class="hint keys">Arrow keys move the area (with Shift, 10 pixels){count > 1 ? '; [ and ] switch areas' : ''}.</p>

			<div class="actions">
				<button class="btn primary" type="button" bind:this={saveButton} disabled={busy} onclick={onsave}>Paste the areas</button>
				<button class="btn" type="button" disabled={busy} onclick={ondiscard}>Discard</button>
				<button class="btn" type="button" onclick={close}>Decide later</button>
			</div>
		</div>
	{/snippet}
</Modal>

<style>
	.place {
		display: grid;
		gap: var(--s-4);
		/* How tall the close-up may be. */
		--view-h: 55vh;
	}
	h2 {
		font-size: var(--step-2);
	}
	p {
		margin: 0;
		line-height: var(--leading);
	}
	/* The close-up, with the controls beside it on wide screens and under it on phones. */
	.work {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--s-4);
		align-items: center;
	}
	.view {
		display: grid;
		gap: var(--s-2);
		justify-items: center;
		min-width: 0;
	}
	.areas {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2);
		width: 100%;
	}
	.which {
		display: inline-flex;
		align-items: center;
		gap: var(--s-2);
		font: 600 var(--step--1) / 1.2 var(--font-ui);
	}
	.badge {
		display: inline-grid;
		place-items: center;
		width: 20px;
		height: 20px;
		font: 700 var(--step--2) / 1 var(--font-ui);
		color: var(--mark-text);
		border-radius: 999px;
	}
	/* As large as fits the width and --view-h, keeping the area's shape, up to MAX_ZOOM times its size. */
	.frame {
		width: min(100%, var(--most), calc(var(--view-h) * var(--w) / var(--h)));
		aspect-ratio: var(--w) / var(--h);
	}
	canvas {
		display: block;
		width: 100%;
		height: 100%;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	canvas.sharp {
		image-rendering: pixelated;
	}
	.hint {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.controls {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--s-4);
	}
	/* Four arrows in a cross. */
	.pad {
		display: grid;
		grid-template-columns: repeat(3, var(--target-main));
		grid-template-rows: repeat(3, var(--target-main));
		gap: var(--s-1);
	}
	.pad .btn {
		display: grid;
		place-items: center;
		padding: 0;
	}
	.up {
		grid-area: 1 / 2;
	}
	.left {
		grid-area: 2 / 1;
	}
	.right {
		grid-area: 2 / 3;
	}
	.down {
		grid-area: 3 / 2;
	}
	.checks {
		display: grid;
		gap: var(--s-2);
	}
	.checks [aria-pressed='true'] {
		background: var(--surface-2);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
	/* Touch screens have no keys to hand. */
	@media (pointer: coarse) {
		.keys {
			display: none;
		}
	}
	/* Phones: a shorter close-up and the buttons in a row of three, so all are on screen together. */
	@media (width < 40rem) {
		.place {
			gap: var(--s-3);
			--view-h: 34vh;
		}
		.work {
			grid-template-columns: minmax(0, 1fr);
		}
		/* The arrows in one row (left, up, down, right) and the two checks side by side, to keep the dialog short. */
		.controls {
			display: grid;
			justify-items: center;
			gap: var(--s-2);
		}
		.pad {
			grid-template-columns: repeat(4, var(--target-main));
			grid-template-rows: var(--target-main);
			gap: var(--s-2);
		}
		.left {
			grid-area: 1 / 1;
		}
		.up {
			grid-area: 1 / 2;
		}
		.down {
			grid-area: 1 / 3;
		}
		.right {
			grid-area: 1 / 4;
		}
		.checks {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			width: 100%;
		}
		.checks .btn {
			white-space: normal;
			padding: var(--s-1) var(--s-2);
		}
		.actions {
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
		.actions .btn {
			white-space: normal;
			padding: var(--s-1) var(--s-2);
		}
	}
</style>
