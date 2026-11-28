<script lang="ts">
	import { tick } from 'svelte';
	import Modal from '#lib/components/Modal.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import { addMark, badgeAt, extend, isTap, MAX_MARKS, MARK_COLOURS, moveMark, position, removeMark, setNote, setOutline, tapCircle, type Mark, type Point } from '#lib/marks.ts';

	/**
	 * Mark changes: the working image large, where drawing around an area (or tapping one) adds it with the
	 * next number and colour, and a list with a note box per area. An area's number on the image is its handle:
	 * dragging it (or the arrow keys while it has focus) moves the area, and Escape during a drag puts it back.
	 * Redraw replaces an area's outline with the next one drawn, keeping its note. Closing the dialog, by Done or
	 * otherwise, keeps the areas.
	 */
	interface Props {
		/** The working image's number and address. */
		seq: number;
		url: string;
		alt: string;
		marks: Mark[];
		onsave: (marks: Mark[]) => void;
		onclose: () => void;
	}

	let { seq, url, alt, marks: initial, onsave, onclose }: Props = $props();

	const uid = $props.id();

	// The dialog edits its own copy, handed back when it closes.
	// svelte-ignore state_referenced_locally
	let marks = $state.raw<Mark[]>(initial);
	/** The outline being drawn, or null. */
	let drawing = $state.raw<Point[] | null>(null);
	/** The image's width over its height, once it has loaded. */
	let aspect = $state(1);
	/** The area whose outline the next drawing replaces, or null to add a new area. */
	let redraw = $state<number | null>(null);

	/** The area being dragged by its number: the pointer, where it started, the image's size and the marks before. */
	let grabbed: { i: number; id: number; x: number; y: number; w: number; h: number; from: Mark[]; moved: boolean } | null = null;
	/** Set when a drag ends, so the click its pointer lifts with doesn't also go to the note. */
	let dragged = false;

	const full = $derived(marks.length >= MAX_MARKS);
	const colour = (i: number) => `var(--mark-${i + 1})`;
	const pointsAttr = (pts: readonly Point[]) => pts.map(([x, y]) => `${x},${y}`).join(' ');

	function measure(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
	}

	function at(e: PointerEvent): Point {
		const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
	}

	function down(e: PointerEvent) {
		if ((full && redraw === null) || e.button !== 0) return;
		(e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
		drawing = [at(e)];
	}

	function move(e: PointerEvent) {
		if (drawing) drawing = extend(drawing, at(e));
	}

	async function up() {
		if (!drawing) return;
		const points = isTap(drawing) ? tapCircle(drawing[0], aspect) : drawing;
		drawing = null;
		const i = redraw ?? marks.length;
		marks = redraw === null ? addMark(marks, points) : setOutline(marks, redraw, points);
		redraw = null;
		await tick();
		focusNote(i);
	}

	function focusNote(i: number) {
		document.getElementById(`${uid}-note-${i}`)?.focus();
	}

	function remove(i: number) {
		marks = removeMark(marks, i);
		redraw = null;
	}

	function grab(e: PointerEvent, i: number) {
		if (e.button !== 0) return;
		const handle = e.currentTarget as HTMLElement;
		const frame = handle.parentElement!.getBoundingClientRect();
		handle.setPointerCapture(e.pointerId);
		grabbed = { i, id: e.pointerId, x: e.clientX, y: e.clientY, w: frame.width, h: frame.height, from: marks, moved: false };
		dragged = false;
	}

	function drag(e: PointerEvent) {
		if (!grabbed || e.pointerId !== grabbed.id) return;
		const dx = e.clientX - grabbed.x;
		const dy = e.clientY - grabbed.y;
		// A few pixels of wobble is still a click.
		if (!grabbed.moved && Math.hypot(dx, dy) < 4) return;
		grabbed.moved = true;
		marks = moveMark(grabbed.from, grabbed.i, dx / grabbed.w, dy / grabbed.h);
	}

	function drop(e: PointerEvent, cancelled = false) {
		if (!grabbed || e.pointerId !== grabbed.id) return;
		if (cancelled) marks = grabbed.from;
		dragged = grabbed.moved;
		grabbed = null;
	}

	/** Arrow keys move the area a little (more with Shift); Escape during a drag puts it back. */
	function handleKey(e: KeyboardEvent, i: number) {
		if (e.key === 'Escape' && grabbed) {
			// Stops the dialog closing as well.
			e.preventDefault();
			e.stopPropagation();
			marks = grabbed.from;
			(e.currentTarget as HTMLElement).releasePointerCapture(grabbed.id);
			dragged = true;
			grabbed = null;
			return;
		}
		const by = e.shiftKey ? 0.05 : 0.01;
		const steps: Record<string, [number, number]> = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] };
		const step = steps[e.key];
		if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
		e.preventDefault();
		marks = moveMark(marks, i, step[0], step[1]);
	}
</script>

<Modal --modal-width="76rem" --modal-max-height="96vh" --modal-padding="var(--s-4)" describedby="{uid}-how"
	onclose={() => {
		onsave(marks);
		onclose();
	}}
>
	{#snippet children({ headingId, close: done })}
		<div class="bar">
			<h2 id={headingId}>Mark changes on #{seq}</h2>
			<button class="btn primary small" type="button" onclick={done}>Done</button>
		</div>
		<p class="hint" id="{uid}-how">
			Draw around each area to change, or tap it for a small circle, then say what to change in it. Only the marked areas change; everything else stays as
			it is. Drag an area's number to move it. Up to {MAX_MARKS} areas.
		</p>
		<span id="{uid}-move-how" hidden>Drag it, or press the arrow keys, to move the area.</span>
		<div class="layout">
			<div class="stage">
				<div class="frame">
					<img src={url} {alt} draggable="false" onload={measure} />
					<svg
						class={['surface', { full: full && redraw === null }]}
						viewBox="0 0 1 1"
						preserveAspectRatio="none"
						aria-hidden="true"
						onpointerdown={down}
						onpointermove={move}
						onpointerup={up}
						onpointercancel={() => (drawing = null)}
					>
						{#each marks as m, i (i)}
							<polygon class={{ replacing: redraw === i }} points={pointsAttr(m.points)} style:stroke={colour(i)} />
						{/each}
						{#if drawing}<polyline class="live" points={pointsAttr(drawing)} style:stroke={colour(redraw ?? marks.length)} />{/if}
					</svg>
					{#each marks as m, i (i)}
						{@const [bx, by] = badgeAt(m.points)}
						<button
							class="handle"
							type="button"
							style:left="{bx * 100}%"
							style:top="{by * 100}%"
							aria-describedby="{uid}-move-how"
							aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
							title="Drag to move area {i + 1}"
							onpointerdown={(e) => grab(e, i)}
							onpointermove={drag}
							onpointerup={(e) => drop(e)}
							onpointercancel={(e) => drop(e, true)}
							onkeydown={(e) => handleKey(e, i)}
							onclick={() => (dragged ? (dragged = false) : focusNote(i))}
						>
							<span class="badge on-image" aria-hidden="true" style:background={colour(i)}>{i + 1}</span><span class="visually-hidden">Area {i + 1}</span>
						</button>
					{/each}
				</div>
			</div>
			<div class="side">
				<div class="side-head">
					<h3 class="side-h">Areas <span class="mono hint">{marks.length}/{MAX_MARKS}</span></h3>
					<button class="btn small" type="button" disabled={marks.length === 0} onclick={() => remove(marks.length - 1)}>Undo last area</button>
				</div>
				{#if redraw !== null}
					<p class="hint" role="status">Draw area {redraw + 1} again on the image, or tap for a circle. Its note stays.</p>
				{:else if full}<p class="hint" role="status">{MAX_MARKS} of {MAX_MARKS} areas: delete one to mark another.</p>{/if}
				{#if marks.length === 0}
					<p class="hint">No areas yet. Draw around something on the image.</p>
				{:else}
					<ol class="areas">
						{#each marks as m, i (i)}
							<li class="area">
								<div class="area-head">
									<span class="badge" aria-hidden="true" style:background={colour(i)}>{i + 1}</span>
									<label class="area-label" for="{uid}-note-{i}">Area {i + 1} <span class="hint">({MARK_COLOURS[i]}, {position(m.points)})</span></label>
									<button class="btn small" type="button" aria-pressed={redraw === i} onclick={() => (redraw = redraw === i ? null : i)}>Redraw<span class="visually-hidden"> area {i + 1}</span></button>
									<IconButton icon="close" label="Delete" detail={`area ${i + 1}`} tone="danger" onclick={() => remove(i)} />
								</div>
								<textarea
									id="{uid}-note-{i}"
									rows="2"
									placeholder="What should change here? e.g. make the sign read NOODLES, same sign"
									value={m.note}
									oninput={(e) => (marks = setNote(marks, i, e.currentTarget.value))}
								></textarea>
							</li>
						{/each}
					</ol>
				{/if}
			</div>
		</div>
	{/snippet}
</Modal>

<style>
	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-3);
	}
	h2 {
		margin: 0;
		font-size: var(--step-1);
	}
	.hint {
		margin: var(--s-2) 0 var(--s-3);
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(16rem, 1fr);
		gap: var(--s-4);
		align-items: start;
	}
	@media (max-width: 50rem) {
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.stage {
		display: grid;
		place-items: center;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		min-width: 0;
	}
	/* Hugs the image, so the drawing surface and the badges line up with it exactly. */
	.frame {
		position: relative;
		max-width: 100%;
	}
	.frame img {
		display: block;
		max-width: 100%;
		max-height: min(70vh, 52rem);
		user-select: none;
		-webkit-user-drag: none;
	}
	.surface {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		touch-action: none;
		cursor: crosshair;
	}
	.surface.full {
		cursor: not-allowed;
	}
	polygon,
	polyline {
		fill: none;
		stroke-width: 3;
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}
	polyline.live,
	polygon.replacing {
		stroke-dasharray: 6 4;
	}
	polygon.replacing {
		opacity: 0.6;
	}
	/* The number is the area's handle: a full-size target around the small badge. */
	.handle {
		position: absolute;
		display: grid;
		place-items: center;
		width: var(--target-main);
		height: var(--target-main);
		padding: 0;
		background: none;
		border: 0;
		border-radius: 50%;
		transform: translate(-50%, -50%);
		cursor: grab;
		touch-action: none;
	}
	.handle:active {
		cursor: grabbing;
	}
	.handle:focus-visible {
		outline: var(--focus-ring);
		outline-offset: -4px;
	}
	.btn[aria-pressed='true'] {
		color: var(--accent);
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.badge {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 24px;
		height: 24px;
		font: 700 var(--step--1) / 1 var(--font-ui);
		color: var(--mark-text);
		border-radius: 999px;
	}
	.badge.on-image {
		box-shadow: 0 0 0 2px var(--mark-text);
	}
	.side {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	.side-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2);
	}
	.side-h {
		margin: 0;
		font-size: var(--step-0);
	}
	.side .hint {
		margin: 0;
	}
	.areas {
		display: grid;
		gap: var(--s-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.area {
		display: grid;
		gap: var(--s-1);
	}
	.area-head {
		display: flex;
		align-items: center;
		gap: var(--s-2);
	}
	.area-label {
		flex: 1;
		min-width: 0;
		font-size: var(--step--1);
		font-weight: 600;
	}
	.area-label .hint {
		margin: 0;
		font-weight: 400;
	}
	textarea {
		resize: vertical;
	}
</style>
