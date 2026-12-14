<script lang="ts">
	import { tick } from 'svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import Toasts from '#lib/components/Toasts.svelte';
	import { Toasts as Notices } from '#lib/client/toasts.svelte.ts';
	import { Zoom } from '#lib/client/zoom.svelte.ts';
	import { emptyHistory, record, redo, stepLabel, undo, type MarkHistory, type MarkStep } from '#lib/mark-history.ts';
	import { addMark, badgeAt, extend, isTap, MAX_MARKS, MARK_COLOURS, moveMark, position, removeMark, setNote, setOutline, tapCircle, unfinishedNotes, type Mark, type Point } from '#lib/marks.ts';

	/**
	 * Mark changes, filling the window (the whole screen on phones): the working image as large as it fits, where
	 * drawing around an area (or tapping one) adds it with the next number and colour, and a note box per area. An
	 * area's number on the image is its handle: dragging it (or the arrow keys while it has focus) moves the area, and
	 * Escape during a drag puts it back. Redraw replaces an area's outline with the next one drawn, keeping its note.
	 * Undo and Redo under the image step back and forward through adding, deleting, moving and redrawing areas while it
	 * is open; drawing once every area is used says so in a toast. The image zooms: two fingers pinch and pan,
	 * Ctrl+wheel, or Zoom in and Zoom out under it (wide screens); one finger or the mouse draws, and a mouse moves a
	 * zoomed image by dragging with Space held or with the middle button. Wide screens list every area beside the image;
	 * phones have a row of area numbers under it and show the chosen area's note. Closing it, by Done or otherwise,
	 * keeps the areas.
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
	/** The area whose outline the next drawing replaces, or null to add a new area. */
	let redraw = $state<number | null>(null);
	/** The area whose note shows on phones. */
	let selected = $state(0);
	/** Undo and Redo for the areas, while the dialog is open. */
	let history = $state.raw<MarkHistory>(emptyHistory());
	/** Toasts shown inside the dialog: the app's own stack sits under it, where they can't be seen or dismissed. */
	const notices = new Notices();

	// A second finger turns a stroke into a pinch, so the outline it started is dropped.
	const zoom = new Zoom({ onpinch: () => (drawing = null), pan: 'space' });

	/** The area being dragged by its number: the pointer, where it started, the image's size and the marks before. */
	let grabbed: { i: number; id: number; x: number; y: number; w: number; h: number; from: Mark[]; moved: boolean } | null = null;
	/** Set when a drag ends, so the click its pointer lifts with doesn't also go to the note. */
	let dragged = false;

	const full = $derived(marks.length >= MAX_MARKS);
	/** Areas whose note looks cut off (see unfinishedNotes). */
	const unfinished = $derived(unfinishedNotes(marks));
	const colour = (i: number) => `var(--mark-${i + 1})`;
	const pointsAttr = (pts: readonly Point[]) => pts.map(([x, y]) => `${x},${y}`).join(' ');

	function measure(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		zoom.aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
	}

	function at(e: PointerEvent): Point {
		const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
	}

	function down(e: PointerEvent) {
		if (e.button !== 0 || !e.isPrimary || zoom.pinching || zoom.spaceHeld) return;
		if (full && redraw === null) {
			notices.set('full', 'status', `${MAX_MARKS} of ${MAX_MARKS} areas: delete one to mark another.`);
			return;
		}
		(e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
		drawing = [at(e)];
	}

	function move(e: PointerEvent) {
		if (drawing && e.isPrimary) drawing = extend(drawing, at(e));
	}

	async function up(e: PointerEvent) {
		if (!drawing || !e.isPrimary) return;
		const points = isTap(drawing) ? tapCircle(drawing[0], zoom.aspect) : drawing;
		drawing = null;
		const i = redraw ?? marks.length;
		history = record(history, redraw === null ? { kind: 'add', i, mark: { points, note: '' } } : { kind: 'redraw', i, from: marks[i].points, to: points });
		marks = redraw === null ? addMark(marks, points) : setOutline(marks, redraw, points);
		redraw = null;
		await focusNote(i);
	}

	/** Chooses an area (its note shows on phones) and puts the cursor in its note. */
	async function focusNote(i: number) {
		selected = i;
		await tick();
		document.getElementById(`${uid}-note-${i}`)?.focus();
	}

	function remove(i: number) {
		history = record(history, { kind: 'remove', i, mark: marks[i] });
		marks = removeMark(marks, i);
		redraw = null;
		selected = Math.max(0, Math.min(selected > i ? selected - 1 : selected, marks.length - 1));
	}

	const undoStep = $derived(history.done.at(-1));
	const redoStep = $derived(history.undone.at(-1));

	/** Steps back or forward through the areas' history; the area it changed becomes the chosen one. */
	function stepHistory(by: typeof undo, step: MarkStep | undefined) {
		const r = by(history, marks);
		if (!r || !step) return;
		history = r.history;
		marks = r.marks;
		redraw = null;
		selected = Math.max(0, Math.min(step.i, marks.length - 1));
	}

	function grab(e: PointerEvent, i: number) {
		if (e.button !== 0 || !e.isPrimary || zoom.pinching || zoom.spaceHeld) return;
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
		else if (grabbed.moved) history = record(history, { kind: 'move', i: grabbed.i, from: grabbed.from[grabbed.i].points, to: marks[grabbed.i].points });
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
		const from = marks[i].points;
		marks = moveMark(marks, i, step[0], step[1]);
		history = record(history, { kind: 'move', i, from, to: marks[i].points }, true);
	}
</script>

<Modal fill describedby="{uid}-how"
	onclose={() => {
		onsave(marks);
		onclose();
	}}
>
	{#snippet children({ headingId, close: done })}
		<div class="editor">
			<div class="bar">
				<h2 id={headingId}>Mark changes on #{seq}</h2>
				<button class="btn primary small done" type="button" data-track="marks_done" onclick={done}>Done</button>
			</div>
			<p class="hint how" id="{uid}-how">
				Draw around each area to change, or tap it for a small circle, then say what to change in it. Only the marked areas change; everything else stays as
				it is. Drag an area's number to move it. Up to {MAX_MARKS} areas. Zoomed in, hold Space and drag (or drag with the middle button) to move
				around.
			</p>
			<span id="{uid}-move-how" hidden>Drag it, or press the arrow keys, to move the area.</span>
			<div class="layout">
				<div class="work">
					<div class={['view', { zoomed: zoom.zoomed, panning: zoom.zoomed && zoom.spaceHeld, grabbing: zoom.grabbing }]} {@attach zoom.viewport}>
						<div class="frame" style:width="{zoom.width}px" style:height="{zoom.height}px">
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
								<!-- Kept inside the image, so a number on its edge doesn't make the image scroll. -->
								<button
									class="handle"
									type="button"
									style:left="clamp(20px, {bx * 100}%, calc(100% - 20px))"
									style:top="clamp(20px, {by * 100}%, calc(100% - 20px))"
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
					<div class="tools">
						{#if marks.length}
							<div class="chips" role="group" aria-label="Areas">
								{#each marks as _, i (i)}
									<button class="chip" type="button" aria-pressed={selected === i} onclick={() => focusNote(i)}>
										<span class="badge" aria-hidden="true" style:background={colour(i)}>{i + 1}</span><span class="visually-hidden">Area {i + 1}</span>
									</button>
								{/each}
							</div>
						{/if}
						<span class="tool-group history-tools">
							<Tip text={undoStep ? `Undo ${stepLabel(undoStep)}` : 'Undo'}><button class="btn small tool" type="button" disabled={!undoStep} onclick={() => stepHistory(undo, undoStep)}><Icon name="undo" size={16} /><span class="visually-hidden">{undoStep ? `Undo ${stepLabel(undoStep)}` : 'Undo'}</span></button></Tip>
							<Tip text={redoStep ? `Redo ${stepLabel(redoStep)}` : 'Redo'}><button class="btn small tool" type="button" disabled={!redoStep} onclick={() => stepHistory(redo, redoStep)}><Icon name="redo" size={16} /><span class="visually-hidden">{redoStep ? `Redo ${stepLabel(redoStep)}` : 'Redo'}</span></button></Tip>
						</span>
						<span class="tool-group zoom-tools">
							<Tip text="Zoom out"><button class="btn small tool" type="button" disabled={!zoom.zoomed} onclick={() => zoom.zoomOut()}><Icon name="zoom-out" size={16} /><span class="visually-hidden">Zoom out</span></button></Tip>
							<Tip text="Zoom in"><button class="btn small tool" type="button" disabled={!zoom.canZoomIn} onclick={() => zoom.zoomIn()}><Icon name="zoom-in" size={16} /><span class="visually-hidden">Zoom in</span></button></Tip>
						</span>
					</div>
				</div>
				<div class="side">
					<h3 class="side-h">Areas</h3>
					{#if redraw !== null}
						<p class="hint" role="status">Draw area {redraw + 1} again on the image, or tap for a circle. Its note stays.</p>
					{/if}
					{#if marks.length === 0}
						<p class="hint">No areas yet. Draw around something on the image, or tap it for a circle.</p>
					{:else}
						<ol class="areas">
							{#each marks as m, i (i)}
								<li class={['area', { selected: selected === i }]}>
									<div class="area-head">
										<span class="badge" aria-hidden="true" style:background={colour(i)}>{i + 1}</span>
										<label class="area-label" for="{uid}-note-{i}">Area {i + 1} <span class="hint">({MARK_COLOURS[i]}, {position(m.points)})</span></label>
										<button class="btn small" type="button" data-track="redraw_area" aria-pressed={redraw === i} onclick={() => (redraw = redraw === i ? null : i)}>Redraw<span class="visually-hidden"> area {i + 1}</span></button>
										<IconButton icon="close" label="Delete" detail={`area ${i + 1}`} tone="danger" onclick={() => remove(i)} />
									</div>
									<textarea
										id="{uid}-note-{i}"
										rows="2"
										placeholder="What should change here? e.g. make the sign read NOODLES, same sign"
										value={m.note}
										aria-describedby={unfinished.includes(i + 1) ? `${uid}-unfinished-${i}` : undefined}
										onfocus={() => (selected = i)}
										oninput={(e) => (marks = setNote(marks, i, e.currentTarget.value))}
									></textarea>
									{#if unfinished.includes(i + 1)}<p class="hint unfinished" id="{uid}-unfinished-{i}">Looks unfinished: check how this note ends.</p>{/if}
								</li>
							{/each}
						</ol>
					{/if}
				</div>
			</div>
		</div>
		<Toasts toasts={notices} />
	{/snippet}
</Modal>

<style>
	/* The window's full height: the bar and hint, then the image and the list sharing what is left. */
	.editor {
		display: flex;
		flex-direction: column;
		height: 100%;
	}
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
	.done {
		min-height: var(--target-main);
		padding: 0 var(--s-4);
	}
	.hint {
		margin: var(--s-2) 0 var(--s-3);
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 22rem;
		gap: var(--s-4);
		flex: 1;
		min-height: 0;
	}
	.work {
		display: grid;
		/* A zero minimum: the image's box is sized from this column, so it must never widen the column itself. */
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr) auto;
		gap: var(--s-2);
		min-width: 0;
		min-height: 0;
	}
	/* The image's box scrolls once it is zoomed in (only then: at fit there is nothing to scroll, and no scrollbar
	   takes room); auto margins centre it while it is smaller. */
	.view {
		display: grid;
		min-height: 0;
		overflow: hidden;
		overscroll-behavior: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	.view.zoomed {
		overflow: auto;
	}
	/* Space held over a zoomed image: a drag moves it instead of drawing. */
	.view.panning,
	.view.panning .surface {
		cursor: grab;
	}
	.view.grabbing,
	.view.grabbing .surface {
		cursor: grabbing;
	}
	/* Sized by Zoom, so the drawing surface and the numbers line up with the image at any scale. */
	.frame {
		position: relative;
		margin: auto;
	}
	.frame img {
		display: block;
		width: 100%;
		height: 100%;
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
	.tools {
		display: flex;
		align-items: center;
		gap: var(--s-2);
	}
	/* The area numbers under the image are for phones, where only the chosen area's note shows. */
	.chips {
		display: none;
		gap: var(--s-1);
	}
	.chip {
		display: grid;
		place-items: center;
		width: var(--target-main);
		height: var(--target-main);
		padding: 0;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.chip[aria-pressed='true'] {
		border-color: var(--text);
		box-shadow: inset 0 0 0 1px var(--text);
	}
	.chip:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.tool-group {
		display: flex;
		flex: none;
		gap: var(--s-1);
	}
	.history-tools {
		margin-left: auto;
	}
	.tool {
		min-width: var(--target-main);
		min-height: var(--target-main);
		padding: 0;
	}
	.side {
		display: flex;
		flex-direction: column;
		gap: var(--s-2);
		min-width: 0;
		min-height: 0;
		overflow: auto;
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
	.unfinished {
		font-weight: 600;
	}
	.area-label .hint {
		margin: 0;
		font-weight: 400;
	}
	textarea {
		resize: vertical;
	}
	/*
	 * Phones: the image takes the screen above a short panel; the numbers under the image pick which area's note
	 * shows, and the long hint gives way to the one in the panel while nothing is marked.
	 */
	@media (max-width: 50rem) {
		.how {
			display: none;
		}
		.bar {
			margin-bottom: var(--s-2);
		}
		.layout {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: minmax(0, 1fr) auto;
			gap: var(--s-2);
		}
		/* The numbers give up a little width before the row runs out at 320px; they keep the full height. */
		.chips {
			display: flex;
			min-width: 0;
		}
		.chip {
			flex: 0 1 var(--target-main);
			min-width: var(--s-6);
		}
		/* Phones pinch to zoom; the row keeps Undo and Redo. */
		.zoom-tools,
		.side-h {
			display: none;
		}
		.side {
			max-height: 40dvh;
		}
		.area:not(.selected) {
			display: none;
		}
		textarea {
			resize: none;
		}
	}
</style>
