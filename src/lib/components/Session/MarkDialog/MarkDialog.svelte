<script lang="ts">
	import { tick } from 'svelte';
	import Modal from '#lib/components/Modal.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import { addMark, badgeAt, extend, isTap, MAX_MARKS, MARK_COLOURS, position, removeMark, setNote, tapCircle, type Mark, type Point } from '#lib/touch-up.ts';

	/**
	 * Touch up's marking: the working image large, where drawing around an area (or tapping one) adds it with the
	 * next number and colour, and a list with a note box per area. Closing it, by Done or otherwise, keeps the areas.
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
		if (full || e.button !== 0) return;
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
		marks = addMark(marks, points);
		await tick();
		document.getElementById(`${uid}-note-${marks.length - 1}`)?.focus();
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
			<h2 id={headingId}>Mark areas on #{seq}</h2>
			<button class="btn primary small" type="button" onclick={done}>Done</button>
		</div>
		<p class="hint" id="{uid}-how">
			Draw around each area to change, or tap it for a small circle, then say what to change in it. Only the marked areas change; everything else stays as
			it is. Up to {MAX_MARKS} areas.
		</p>
		<div class="layout">
			<div class="stage">
				<div class="frame">
					<img src={url} {alt} draggable="false" onload={measure} />
					<svg
						class={['surface', { full }]}
						viewBox="0 0 1 1"
						preserveAspectRatio="none"
						aria-hidden="true"
						onpointerdown={down}
						onpointermove={move}
						onpointerup={up}
						onpointercancel={() => (drawing = null)}
					>
						{#each marks as m, i (i)}
							<polygon points={pointsAttr(m.points)} style:stroke={colour(i)} />
						{/each}
						{#if drawing}<polyline class="live" points={pointsAttr(drawing)} style:stroke={colour(marks.length)} />{/if}
					</svg>
					{#each marks as m, i (i)}
						{@const [bx, by] = badgeAt(m.points)}
						<span class="badge on-image" aria-hidden="true" style:background={colour(i)} style:left="{bx * 100}%" style:top="{by * 100}%">{i + 1}</span>
					{/each}
				</div>
			</div>
			<div class="side">
				<div class="side-head">
					<h3 class="side-h">Areas <span class="mono hint">{marks.length}/{MAX_MARKS}</span></h3>
					<button class="btn small" type="button" disabled={marks.length === 0} onclick={() => (marks = marks.slice(0, -1))}>Undo last area</button>
				</div>
				{#if full}<p class="hint" role="status">{MAX_MARKS} of {MAX_MARKS} areas: delete one to mark another.</p>{/if}
				{#if marks.length === 0}
					<p class="hint">No areas yet. Draw around something on the image.</p>
				{:else}
					<ol class="areas">
						{#each marks as m, i (i)}
							<li class="area">
								<div class="area-head">
									<span class="badge" aria-hidden="true" style:background={colour(i)}>{i + 1}</span>
									<label class="area-label" for="{uid}-note-{i}">Area {i + 1} <span class="hint">({MARK_COLOURS[i]}, {position(m.points)})</span></label>
									<IconButton icon="close" label="Delete" detail={`area ${i + 1}`} tone="danger" onclick={() => (marks = removeMark(marks, i))} />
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
	polyline.live {
		stroke-dasharray: 6 4;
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
		position: absolute;
		transform: translate(-50%, -50%);
		box-shadow: 0 0 0 2px var(--mark-text);
		pointer-events: none;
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
