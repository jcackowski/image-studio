<script lang="ts">
	import { clampWidth } from '#lib/client/panel-width.ts';

	interface Props {
		/** Accessible name, for example "Resize sidebar". */
		label: string;
		/** Id of the panel this handle resizes. */
		controls: string;
		/** The screen edge the panel is attached to: its width is measured from there. */
		edge: 'left' | 'right';
		/** Current width in pixels. */
		width: number;
		min: number;
		max: number;
		onresize: (px: number) => void;
		/** A drag or key press finished; the width can be saved. */
		oncommit: () => void;
	}

	let { label, controls, edge, width, min, max, onresize, oncommit }: Props = $props();

	let dragging = $state(false);

	function down(e: PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		dragging = true;
	}

	function move(e: PointerEvent) {
		if (!dragging) return;
		onresize(clampWidth(edge === 'left' ? e.clientX : window.innerWidth - e.clientX, min, max));
	}

	function up() {
		if (!dragging) return;
		dragging = false;
		oncommit();
	}

	/** Arrow keys move the edge 16px (64px with Shift); Home and End go to the minimum and maximum. */
	function key(e: KeyboardEvent) {
		const step = e.shiftKey ? 64 : 16;
		const grow = edge === 'left' ? 'ArrowRight' : 'ArrowLeft';
		const shrink = edge === 'left' ? 'ArrowLeft' : 'ArrowRight';
		let next: number;
		if (e.key === grow) next = width + step;
		else if (e.key === shrink) next = width - step;
		else if (e.key === 'Home') next = min;
		else if (e.key === 'End') next = max;
		else return;
		e.preventDefault();
		onresize(clampWidth(next, min, max));
		oncommit();
	}
</script>

<!-- A focusable separator with a value is a widget: it can be moved with the keyboard. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="handle {edge}"
	class:dragging
	role="separator"
	aria-orientation="vertical"
	aria-label={label}
	aria-controls={controls}
	aria-valuenow={width}
	aria-valuemin={min}
	aria-valuemax={max}
	aria-valuetext={`${width} pixels wide`}
	tabindex="0"
	title={label}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	onkeydown={key}
></div>

<style>
	.handle {
		display: none;
	}
	/* Only on wide screens, where the sidebar shows its labels. */
	@media (min-width: 75.01rem) {
		.handle {
			display: block;
			position: fixed;
			top: var(--banner-h, 0px);
			bottom: 0;
			z-index: 10;
			width: 9px;
			cursor: col-resize;
			touch-action: none;
		}
		.left {
			left: calc(var(--side-now) - 5px);
		}
		.right {
			right: calc(var(--rail-now) - 4px);
		}
		/* A line over the panel border that shows on hover, focus and while dragging. */
		.handle::after {
			content: '';
			position: absolute;
			top: 0;
			bottom: 0;
			left: 3px;
			width: 3px;
			background: transparent;
			transition: background-color 120ms;
		}
		.handle:hover::after,
		.handle:focus-visible::after,
		.dragging::after {
			background: var(--accent);
		}
		.handle:focus-visible {
			outline: var(--focus-ring);
			outline-offset: -2px;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.handle::after {
			transition: none;
		}
	}
</style>
