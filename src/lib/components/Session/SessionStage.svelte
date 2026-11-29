<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { DropdownMenu } from 'bits-ui';
	import { costLabel, settingsLabel, shortModel } from '#lib/client/format.ts';
	import { RESULT_DRAG_TYPE } from '#lib/client/drag.ts';
	import { isDamaged, libUrl, openImage, thumbUrl } from '#lib/client/library-image.ts';
	import { resultAlt } from '#lib/prompt.ts';
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import { shotGroups } from '#lib/series.ts';
	import { Zoom } from '#lib/client/zoom.svelte.ts';
	import { extend, isTap, MAX_MARKS, type Point } from '#lib/marks.ts';
	import type { Spend } from '#lib/client/session-spend.svelte.ts';
	import type { SessionItem } from '#lib/types.ts';
	import WorkOnButton from './WorkOnButton.svelte';

	/**
	 * A session's shown image, large; then its refinement history as numbered frames, newest first, grouped by shot
	 * once there is more than one (the working image's shot first); then `children` (the references board).
	 *
	 * The stage shows the working image (the one the next message changes: accent edge, and Working on in its bar)
	 * unless another is being viewed, whose bar has Work on this instead. Its buttons are in a bar above the image on
	 * wide screens, with the caption and Previous and Next under it; on phones (`part` 'image') one bar under the image
	 * holds Previous and Next, the number and the buttons, with Open in new tab and Download in a menu. Previous and
	 * Next, and the left and right arrow keys while focus is on the stage, step through the history's order without
	 * changing the working image, looping from the last image back to the first and the other way. Clicking anywhere on the stage focuses it, so the arrow keys step from there.
	 * The image zooms: pinch, double-tap, Ctrl+wheel, or Zoom in and Zoom out (in the phone menu); once zoomed in, a
	 * drag moves it. On phones another image has Work on this on its top left corner, and the working image a blue check
	 * there instead, so the bar fits one row with the menu always first. Previous and Next follow the
	 * position, at the end of the caption line on wide screens and of the bar on phones.
	 * Drawing around something on the working image (at fit, not zoomed in) marks it for a change: the outline goes to
	 * `ondraw`, which opens Mark changes. A tap or double-tap still zooms, and a zoomed image still pans.
	 */
	interface Props {
		items: SessionItem[];
		/** The image the next message works on. */
		current: SessionItem | null;
		/** The image on the stage: the one being viewed, else `current`. */
		shown: SessionItem | null;
		busy: boolean;
		/** Makes an image the one the next message works on. */
		onworkon: (item: SessionItem) => void;
		/** Puts an image on a references board: this session's, another's or a new one's. */
		onuseelsewhere: (item: SessionItem) => void;
		/** Moves an image to the trash, after asking. */
		ondelete: (item: SessionItem) => void;
		/** Shows an image on the stage; null goes back to the working image. */
		onview: (item: SessionItem | null) => void;
		/** How many areas are marked on the current image for the next message. */
		marked: number;
		/** Opens Mark changes for the current image. */
		onmark: () => void;
		/** An outline drawn on the working image (0 to 1 across and down), to mark as a new area. */
		ondraw: (points: Point[]) => void;
		/** Image files picked or dropped on the empty stage, to start from as the session's next image. */
		onimport: (files: File[]) => void;
		/** What the session has cost (see spendOf), shown with the history; undefined until read. */
		spent?: Spend;
		/**
		 * What to show: everything (the image, the history, then `children`), the image alone filling its space (phones),
		 * or the history alone, without its heading (a phone sheet).
		 */
		part?: 'all' | 'image' | 'history';
		children?: Snippet;
	}

	let { items, current, shown, busy, onworkon, onuseelsewhere, ondelete, onview, marked, onmark, ondraw, onimport, spent, part = 'all', children }: Props = $props();

	const history = new Collapsible('history-collapsed');
	const uid = $props.id();

	/** Newest first within each shot, so the latest image is leftmost. */
	const shots = $derived(shotGroups(items, current?.uid ?? null));
	/** Every image in the history's order, for stepping. */
	const order = $derived(shots.flatMap((s) => s.items));
	const index = $derived(shown ? order.findIndex((x) => x.uid === shown.uid) : -1);
	const stepping = $derived(order.length > 1 && index >= 0);
	/** The stage shows the working image (rather than one only being viewed). */
	const working = $derived(shown !== null && shown.uid === current?.uid);

	function dragStart(e: DragEvent, item: SessionItem) {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData(RESULT_DRAG_TYPE, item.uid);
		e.dataTransfer.effectAllowed = 'copy';
	}

	/** The image `by` steps from the shown one, looping from the last back to the first and the other way. */
	function neighbour(by: -1 | 1): SessionItem | null {
		return index < 0 || order.length < 2 ? null : order[(index + by + order.length) % order.length];
	}

	function step(by: -1 | 1) {
		const to = neighbour(by);
		if (to) onview(to);
	}

	/** What the session has cost, in words: "at least" when some calls reported no cost. */
	const spentText = $derived(spent ? `${spent.unpriced ? 'at least ' : ''}${costLabel(spent.usd)} spent` : '');
	const SPENT_TIP = 'Every image made in this session, deleted ones too, and the calls made for it behind the scenes (Clean up, Plan, naming)';

	/** The last image the stage finished loading, shown while the next one is still being read, so paging never blanks. */
	let held = $state<string | undefined>();

	/** The last loaded image's measured width over height; not state, only read when the next image's zoom starts. */
	let lastAspect: number | undefined;

	/**
	 * The shape to start an image at before it loads: the one it was made at (its settings' "16:9"), or the last
	 * image's measured shape when that is within a few percent of it, since models round sizes (16:9 comes back as
	 * 1376 by 768), so stepping between images of one shape doesn't move the page by a pixel or two.
	 */
	function startAspect(item: SessionItem): number | undefined {
		const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(item.settings.aspect_ratio ?? '');
		const made = m ? Number(m[1]) / Number(m[2]) : undefined;
		if (made === undefined) return lastAspect;
		return lastAspect !== undefined && Math.abs(lastAspect / made - 1) < 0.03 ? lastAspect : made;
	}

	let fileInput = $state<HTMLInputElement>();
	let dropZone = $state<HTMLElement>();
	/** Image files are being dragged over the empty stage. */
	let dragging = $state(false);

	const hasFiles = (e: DragEvent) => !busy && (e.dataTransfer?.types ?? []).includes('Files');

	function dragOver(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
		dragging = true;
	}

	function dropFiles(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		dragging = false;
		const files = [...(e.dataTransfer?.files ?? [])];
		if (files.length) onimport(files);
	}

	function pickFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		if (input.files?.length) onimport([...input.files]);
		input.value = '';
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		step(e.key === 'ArrowLeft' ? -1 : 1);
	}

	/** On phones the stage is the image alone, with one bar under it. */
	/** The outline being drawn on the working image, or null. */
	let drawing = $state.raw<Point[] | null>(null);

	/**
	 * Zoom for the shown image; another image starts again at fit, in the shape it was made at. A second finger turns a
	 * stroke into a pinch.
	 */
	const zoom = $derived(new Zoom({ doubleTap: true, pan: 'drag', aspect: shown ? startAspect(shown) : undefined, onpinch: () => (drawing = null) }));
	/** Drawing marks areas only on the working image, at fit, while nothing is being sent and there is room for one. */
	const canDraw = $derived(working && !zoom.zoomed && !busy && marked < MAX_MARKS);

	function at(e: PointerEvent): Point {
		const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
	}

	function drawStart(e: PointerEvent) {
		if (e.button !== 0 || !e.isPrimary || zoom.pinching) return;
		(e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
		drawing = [at(e)];
	}

	function drawMove(e: PointerEvent) {
		if (drawing && e.isPrimary) drawing = extend(drawing, at(e));
	}

	/** A drawn outline becomes an area; a tap is left to the zoom (double-tap zooms). */
	function drawEnd(e: PointerEvent) {
		if (!drawing || !e.isPrimary) return;
		const points = drawing;
		drawing = null;
		if (!isTap(points)) ondraw(points);
	}
	const phone = $derived(part === 'image');

	function measure(e: Event, z: Zoom) {
		const img = e.currentTarget as HTMLImageElement;
		held = img.src;
		lastAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
		z.aspect = lastAspect;
	}

	/** Work on this on a phone's image corner: the button goes once pressed, so focus moves to the stage. */
	async function workOnFromCorner(item: SessionItem) {
		onworkon(item);
		await tick();
		document.getElementById(`${uid}-stage`)?.focus();
	}

	function open(item: SessionItem) {
		openImage(item.files[0], item.sha256[0]).catch(() => {});
	}

	/** Saves the image, from the phone bar's menu (where a download link can't be the item itself). */
	function download(url: string, name: string) {
		const a = document.createElement('a');
		a.href = url;
		a.download = name;
		a.click();
	}
</script>

{#if part !== 'history'}
<!-- The arrow keys step while focus is anywhere on the stage. It takes focus from a click (tabindex -1) but isn't a
     tab stop: keyboard users reach it through its buttons. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class={['panel', 'stage', { fill: phone }]} id="{uid}-stage" aria-labelledby="{uid}-stage-h" tabindex="-1" data-stage aria-keyshortcuts={stepping ? 'ArrowLeft ArrowRight' : undefined} {onkeydown}>
	<h2 id="{uid}-stage-h" class="visually-hidden">{working || !shown ? 'Current image' : `Viewing image #${shown.seq}`}</h2>
	{#if shown}
		{@const url = libUrl(shown.files[0], shown.sha256[0])}
		{@const src = url ?? held}
		{@const damaged = isDamaged(shown.files[0])}
		<!-- The images either side start loading now, so stepping to them shows them straight away. -->
		{#each [neighbour(-1), neighbour(1)] as near, i (i)}{#if near}{void libUrl(near.files[0], near.sha256[0])}{/if}{/each}
		{@const fileName = shown.files[0].split('/').pop() ?? 'image.png'}
		{#if !phone}
			<div class="stage-bar">
				{@render workOn(damaged)}
				<div class="bar-actions">
					{#if working && !damaged}{@render markButton()}{/if}
					{#if !damaged}
						<button class="btn small bar-btn" type="button" title="Open in new tab" onclick={() => open(shown)}><Icon name="external" size={16} /><span class="bar-label">Open in new tab</span></button>
						{#if url}
							<a class="btn small bar-btn" href={url} download={fileName} title="Download"><Icon name="download" size={16} /><span class="bar-label">Download</span></a>
						{/if}
						{#if url}
							<span class="zoom-tools">
								<button class="btn small bar-btn" type="button" title="Zoom out" disabled={!zoom.zoomed} onclick={() => zoom.zoomOut()}><Icon name="zoom-out" size={16} /><span class="visually-hidden">Zoom out</span></button>
								<button class="btn small bar-btn" type="button" title="Zoom in" disabled={!zoom.canZoomIn} onclick={() => zoom.zoomIn()}><Icon name="zoom-in" size={16} /><span class="visually-hidden">Zoom in</span></button>
							</span>
						{/if}
					{/if}
				</div>
			</div>
		{/if}
		<div class={['big-wrap', { working }]}>
			{#if damaged}
				<div class="big damaged" role="img" aria-label="Image #{shown.seq}: damaged or incomplete"><p aria-hidden="true">This image is damaged or incomplete</p></div>
			{:else}
				{#if src}
					<div class={['big', 'zoom', { zoomed: zoom.zoomed, grabbing: zoom.grabbing }]} style:aspect-ratio={phone ? undefined : zoom.aspect} {@attach zoom.viewport}>
						<div class="zoom-box" style:width="{zoom.width}px" style:height="{zoom.height}px">
							<img
								{src}
								alt={resultAlt(shown)}
								draggable="false"
								onload={(e) => measure(e, zoom)}
							/>
							{#if canDraw}
								<!-- Pointer drawing only; keyboard users mark areas with Mark changes. -->
								<svg
									class="draw"
									viewBox="0 0 1 1"
									preserveAspectRatio="none"
									aria-hidden="true"
									onpointerdown={drawStart}
									onpointermove={drawMove}
									onpointerup={drawEnd}
									onpointercancel={() => (drawing = null)}
								>
									{#if drawing}<polyline points={drawing.map(([x, y]) => `${x},${y}`).join(' ')} />{/if}
								</svg>
							{/if}
						</div>
					</div>
				{:else}
					<div class="big"><span class="loading" role="img" aria-label={resultAlt(shown)}></span></div>
				{/if}
				<span class="visually-hidden">Image #{shown.seq}{working ? ', working on' : ''}</span>
				{#if phone && !working}
					<div class="stage-corner">
						<WorkOnButton seq={shown.seq} current={false} disabled={busy} onclick={() => workOnFromCorner(shown)} />
					</div>
				{:else if phone}
					<span class="stage-check" title="Working on"><Icon name="check-circle" size={22} /><span class="visually-hidden">Working on #{shown.seq}</span></span>
				{/if}
			{/if}
		</div>
		{#if phone}
			<div class="stage-bar">
				<div class="bar-actions">
					{#if !damaged}
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<button {...props} class="btn small bar-btn" type="button" title="More"><Icon name="more" size={16} /><span class="visually-hidden">More for image #{shown.seq}</span></button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Portal>
								<DropdownMenu.Content class="menu-content" align="start" sideOffset={4} collisionPadding={8}>
									<DropdownMenu.Item class="menu-item" onSelect={() => open(shown)}><Icon name="external" size={16} /><span class="menu-name">Open in new tab</span></DropdownMenu.Item>
									{#if url}
										<DropdownMenu.Item class="menu-item" onSelect={() => download(url, fileName)}><Icon name="download" size={16} /><span class="menu-name">Download</span></DropdownMenu.Item>
										<DropdownMenu.Item class="menu-item" disabled={!zoom.canZoomIn} onSelect={() => zoom.zoomIn()}><Icon name="zoom-in" size={16} /><span class="menu-name">Zoom in</span></DropdownMenu.Item>
										<DropdownMenu.Item class="menu-item" disabled={!zoom.zoomed} onSelect={() => zoom.zoomOut()}><Icon name="zoom-out" size={16} /><span class="menu-name">Zoom out</span></DropdownMenu.Item>
									{/if}
								</DropdownMenu.Content>
							</DropdownMenu.Portal>
						</DropdownMenu.Root>
					{/if}
					<!-- After the menu, so the menu keeps its place whether or not this image has Mark changes. -->
					{#if working && !damaged}{@render markButton()}{/if}
				</div>
				<div class="nav">
					<p class="nav-pos"><strong>#{shown.seq}</strong>{#if stepping}<span class="pos" aria-live="polite"><span class="visually-hidden">Image #{shown.seq}, </span>{index + 1} of {order.length}</span>{/if}</p>
					{#if stepping}<span class="arrows">{@render stepButton(-1)}{@render stepButton(1)}</span>{/if}
				</div>
			</div>
		{:else}
			<div class="caption-row">
				<p class="caption">
					<strong>#{shown.seq}{#if shown.parentSeq}<span class="from">, from #{shown.parentSeq}</span>{/if}</strong>
					{#if shown.imported}
						<span class="mono" title={shown.imported.name}>Imported</span>
					{:else}
						<span class="mono">{shortModel(shown.model)}</span>
						<span class="mono">{settingsLabel(shown.settings)}</span>
						<span class="mono">{costLabel(shown.costUsd)}</span>
					{/if}
				</p>
				{#if stepping}
					<div class="pager">
						<span class="pos" aria-live="polite"><span class="visually-hidden">Image #{shown.seq}, </span>{index + 1} of {order.length}</span>
						<span class="arrows">{@render stepButton(-1)}{@render stepButton(1)}</span>
					</div>
				{/if}
			</div>
		{/if}
	{:else}
		<!-- A drop target for image files; the button inside is the way in for keyboards and phones. -->
		<div
			class={['big', 'empty', { dragging }]}
			role="group"
			aria-label="Start the image"
			bind:this={dropZone}
			ondragenter={dragOver}
			ondragover={dragOver}
			ondragleave={(e) => {
				if (!dropZone?.contains(e.relatedTarget as Node)) dragging = false;
			}}
			ondrop={dropFiles}
		>
			{#if items.length}
				<p>New shot: the next image starts afresh. Describe it in the chat, pick an image from the history, or start from an image of your own: drop it here or choose one.</p>
			{:else}
				<p>Your first image appears here. Describe it in the chat, or start from an image of your own: drop it here or choose one.</p>
			{/if}
			<button class="btn" type="button" disabled={busy} onclick={() => fileInput?.click()}>Start from an image…</button>
			<input bind:this={fileInput} class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" tabindex="-1" aria-hidden="true" onchange={pickFile} />
		</div>
	{/if}
</section>

{/if}

{#if part === 'all' && items.length}
	<section class="panel" aria-labelledby="{uid}-history-h">
		<div class="panel-head">
			<h2 id="{uid}-history-h" class="panel-title titled"><Icon name="history" size={16} />Refinement history <span class="hint mono">{items.length}</span>{#if spentText}<span class="hint spent" title={SPENT_TIP}><span aria-hidden="true">·</span> {spentText}</span>{/if}</h2>
			<IconButton icon={history.hidden ? 'down' : 'up'} label={history.hidden ? 'Show Refinement history' : 'Hide Refinement history'} expanded={!history.hidden} controls="{uid}-history-body" onclick={() => history.toggle()} />
		</div>
		<div class="collapsible history-body" id="{uid}-history-body" hidden={history.hidden}>
			<span class="hint">Newest first{shots.length > 1 ? ', by shot' : ''}. Click an image to view it above. The next message works on the image marked Working on; press Work on this to choose another. Drag an image to References below to add it.</span>
			{@render historyList()}
		</div>
	</section>
{/if}

{#if part === 'history'}
	<div class="history-body">
		{#if spentText}<p class="spent-line"><strong>{spentText}</strong> on this session, including deleted images and the calls made for it behind the scenes.</p>{/if}
		<span class="hint">Newest first{shots.length > 1 ? ', by shot' : ''}. Tap an image to view it. Work on this picks the image the next message changes; the arrow adds one to a references board.</span>
		{@render historyList()}
	</div>
{/if}

<!-- After the position: at the end of the caption line on wide screens, and of the bar under the image on phones. -->
{#snippet stepButton(by: -1 | 1)}
	<button
		class="btn small step"
		type="button"
		data-step={by}
		aria-keyshortcuts={by < 0 ? 'ArrowLeft' : 'ArrowRight'}
		title={by < 0 ? 'Previous image (←)' : 'Next image (→)'}
		onclick={() => step(by)}
	>
		<Icon name={by < 0 ? 'left' : 'right'} size={18} /><span class="visually-hidden">{by < 0 ? 'Previous image' : 'Next image'}</span>
	</button>
{/snippet}

{#snippet workOn(damaged: boolean)}
	{#if shown}
		<WorkOnButton seq={shown.seq} current={working} disabled={!working && (busy || damaged)} onclick={() => working || onworkon(shown)} />
	{/if}
{/snippet}

{#snippet markButton()}
	{@const label = marked ? `Edit marks (${marked})` : 'Mark changes'}
	<button class="btn small bar-btn" type="button" title={label} disabled={busy} onclick={onmark}>
		<Icon name="edit" size={16} /><span class="bar-label">{label}</span>{#if marked}<span class="bar-count mono" aria-hidden="true">{marked}</span>{/if}
	</button>
{/snippet}

{#snippet historyList()}
	{#if shots.length > 1}
		{#each shots as shot (shot.shot)}
			<section class="shot" aria-labelledby="{uid}-{shot.shot}">
				<h3 class="shot-h" id="{uid}-{shot.shot}">Shot {shot.number} <span class="hint">{shot.items.length} {shot.items.length === 1 ? 'image' : 'images'}{shot.current ? ', working on' : ''}</span></h3>
				{@render frames(shot.items)}
			</section>
		{/each}
	{:else}
		{@render frames(shots[0]?.items ?? [])}
	{/if}
{/snippet}

{#snippet frames(list: SessionItem[])}
	<ol class="frames">
		{#each list as item (item.id)}
			{@const isCurrent = current !== null && item.uid === current.uid}
			{@const isViewed = !working && shown !== null && item.uid === shown.uid}
			{@const url = thumbUrl(item.files[0], item.sha256[0])}
			{@const damaged = isDamaged(item.files[0])}
			<li class={['frame', { selected: isCurrent, viewed: isViewed }]} draggable={!damaged} ondragstart={(e) => dragStart(e, item)}>
				<button class="thumb" id={`frame-${item.uid}`} type="button" draggable="false" aria-current={isViewed || (working && isCurrent) ? 'true' : undefined} onclick={() => onview(item)}>
					{#if url}<img src={url} alt="" draggable="false" />{:else}<span class="loading"></span>{/if}
					<span class="visually-hidden">Image #{item.seq}{isCurrent ? ', working on' : ''}{isViewed ? ', viewing' : ''}, show it large</span>
				</button>
				<p class="label">
					<span class="mono">#{item.seq}</span>{#if item.parentSeq}<span class="hint">from #{item.parentSeq}</span>{/if}{#if isViewed}<span class="tag">Viewing</span>{/if}
				</p>
				<div class="work">
					<WorkOnButton seq={item.seq} current={isCurrent} disabled={busy || damaged} onclick={() => isCurrent || onworkon(item)} />
				</div>
				<div class="actions">
					<IconButton icon="arrow" label="Use as reference in…" detail={`(#${item.seq})`} disabled={busy || damaged} onclick={() => onuseelsewhere(item)} />
					<IconButton icon="close" label="Delete" detail={`image #${item.seq}`} tone="danger" disabled={busy} onclick={() => ondelete(item)} />
				</div>
			</li>
		{/each}
	</ol>
{/snippet}

{#if part === 'all'}{@render children?.()}{/if}

<style>
	.stage {
		gap: var(--s-3);
	}
	/* Phones: the image takes the room between the session bar and the dock, at any shape. */
	.stage.fill {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	/* The session's spend after the image count: secondary, and set in the body text's weight, not the heading's. */
	.spent {
		font-weight: 400;
		white-space: nowrap;
	}
	.spent-line {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.spent-line strong {
		color: var(--text);
		font-weight: 600;
	}
	.big-wrap {
		/* A grid item: without this a zoomed image's full size sets its least width, and it pushes past the stage. */
		min-width: 0;
		position: relative;
	}
	/* The box takes only the room left over (a zero base), and the image fits inside it at any shape. */
	.stage.fill .big-wrap {
		display: flex;
		flex: 1 1 0;
		min-height: 10rem;
	}
	.stage.fill .big {
		flex: 1;
		min-height: 0;
		max-height: none;
	}
	.big {
		display: grid;
		place-items: center;
		width: 100%;
		min-height: 16rem;
		max-height: min(70vh, 48rem);
		padding: 0;
		background: var(--surface-2);
		border: 0;
		border-radius: var(--r-control);
		overflow: hidden;
	}
	/* The working image has the accent edge, as its history card does. */
	.big-wrap.working .big {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.thumb:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	/* Shown when focus comes to the stage from the keyboard (choosing an image), not from a click on it. */
	.stage:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.big img {
		display: block;
		max-width: 100%;
		max-height: min(70vh, 48rem);
		object-fit: contain;
	}
	/*
	 * The image zooms inside its box, which scrolls once it is zoomed in. Its box is sized by Zoom and centred while
	 * it is the smaller (auto margins, so a larger one can still scroll to its top and left). One finger scrolls;
	 * two pinch, which Zoom handles, so the browser doesn't zoom the page.
	 */
	.big.zoom {
		place-items: normal;
		touch-action: pan-x pan-y;
	}
	/*
	 * On wide screens the wheel goes on to the page at fit, and past a zoomed image's end. Phones keep it on the image,
	 * where the page doesn't scroll and a pan past its top would pull to refresh.
	 */
	.stage.fill .big.zoom {
		overscroll-behavior: contain;
	}
	.big.zoom.zoomed {
		overflow: auto;
		cursor: grab;
	}
	.big.zoom.grabbing {
		cursor: grabbing;
	}
	/* Phones: Work on this (or Working on) on the image's top left corner, lifted off it. */
	.stage-corner {
		position: absolute;
		top: var(--s-2);
		left: var(--s-2);
		display: flex;
	}
	.stage-corner :global(.work-on) {
		min-height: var(--target-main);
		box-shadow: 0 2px 8px rgb(5 10 20 / 0.25);
	}
	.stage-corner :global(.work-on.current) {
		box-shadow:
			inset 0 0 0 1px var(--accent),
			0 2px 8px rgb(5 10 20 / 0.25);
	}
	.zoom-box {
		position: relative;
		margin: auto;
	}
	/* Over the working image at fit: drawing marks an area. It takes one-finger drags, so they draw rather than scroll. */
	.draw {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		touch-action: none;
		cursor: crosshair;
	}
	.draw polyline {
		fill: none;
		stroke: var(--mark-1);
		stroke-width: 3px;
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}
	.zoom-box img {
		width: 100%;
		height: 100%;
		max-height: none;
		user-select: none;
	}
	.zoom-tools {
		display: flex;
		gap: var(--s-1);
		margin-left: var(--s-2);
	}
	.big .loading {
		display: block;
		width: 100%;
		aspect-ratio: 1;
	}
	.empty {
		aspect-ratio: 16 / 9;
		min-height: 12rem;
		padding: var(--s-5);
		border: 1px dashed var(--control);
		background: transparent;
	}
	.empty {
		place-content: center;
		gap: var(--s-4);
	}
	.empty.dragging {
		border: 2px solid var(--accent);
		background: var(--accent-soft);
	}
	.empty p {
		max-width: 36ch;
		margin: 0;
		color: var(--text-2);
		text-align: center;
	}
	.damaged {
		border: 1px dashed var(--danger);
	}
	/* The stage's width sets whether the bar's buttons have room for their labels. */
	.stage {
		container: stage / inline-size;
	}
	/*
	 * The image's buttons, off the image so they never cover it: Work on this (or Working on) and the rest. On phones
	 * the bar also holds Previous and Next and the image's number, wrapping onto a second row when it has to.
	 */
	.stage-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2);
	}
	.bar-actions,
	.nav {
		display: flex;
		align-items: center;
		gap: var(--s-1);
	}
	/* Wide screens: the buttons at the bar's end. Phones: the buttons first, then the position and arrows at the end. */
	.bar-actions {
		margin-left: auto;
	}
	.stage.fill .bar-actions {
		margin-left: 0;
	}
	.nav {
		margin-left: auto;
	}
	.arrows {
		display: flex;
		gap: var(--s-2);
	}
	/*
	 * Phones: the working image's sign on its top left corner, where Work on this is on other images; a status rather
	 * than a button. A disc behind it keeps it clear on any image.
	 */
	.stage-check {
		position: absolute;
		top: var(--s-2);
		left: var(--s-2);
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		color: var(--accent);
		background: var(--surface);
		border-radius: 50%;
		box-shadow: 0 2px 8px rgb(5 10 20 / 0.25);
		pointer-events: none;
	}
	/* Phones: the number of marked areas is a badge on Mark changes' corner, so the button keeps its size. */
	.stage.fill .bar-btn {
		position: relative;
	}
	.stage.fill .bar-count {
		position: absolute;
		top: -6px;
		right: -6px;
		display: grid;
		place-items: center;
		min-width: 18px;
		height: 18px;
		padding: 0 4px;
		font-size: var(--step--2);
		font-weight: 700;
		color: var(--accent-text);
		background: var(--accent);
		border-radius: 999px;
	}
	.stage-bar :global(.work-on) {
		min-height: var(--target-main);
	}
	.bar-btn {
		gap: var(--s-1);
		min-width: var(--target-main);
		min-height: var(--target-main);
		padding: 0 var(--s-2);
	}
	.bar-label {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	/* Wide screens with room: every button labelled, at the height of Work on this. */
	@container stage (min-width: 36rem) {
		.stage:not(.fill) .bar-btn,
		.stage:not(.fill) .stage-bar :global(.work-on) {
			min-width: 0;
			min-height: 32px;
		}
		.stage:not(.fill) .bar-label {
			position: static;
			width: auto;
			height: auto;
			overflow: visible;
			clip-path: none;
		}
		.stage:not(.fill) .bar-count {
			display: none;
		}
		.stage:not(.fill) .step {
			width: 32px;
			height: 32px;
		}
	}
	.nav-pos {
		display: flex;
		align-items: baseline;
		gap: var(--s-2);
		margin: 0;
		padding: 0 var(--s-1);
		font-size: var(--step--1);
		color: var(--text-2);
		white-space: nowrap;
	}
	.nav-pos strong {
		color: var(--text);
	}
	/* Previous and Next: tool buttons like the bar's, so they are easy to spot. */
	.step {
		flex: none;
		width: var(--target-main);
		height: var(--target-main);
		padding: 0;
	}
	.step:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.pager {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		margin-left: auto;
	}
	.caption-row {
		display: flex;
		align-items: center;
		gap: var(--s-2);
	}
	.caption {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1) var(--s-3);
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.caption strong {
		color: var(--text);
	}
	.caption .from {
		font-weight: 400;
		color: var(--text-2);
	}
	.pos {
		font-size: var(--step--1);
		color: var(--text-2);
		white-space: nowrap;
	}
	.history-body {
		display: grid;
		gap: var(--s-3);
	}
	.titled .hint {
		font-weight: 400;
	}
	.shot {
		display: grid;
		gap: var(--s-2);
	}
	.shot-h {
		margin: 0;
		font-size: var(--step--1);
		font-weight: 600;
	}
	.shot-h .hint {
		font-weight: 400;
	}
	.frames {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
		gap: var(--s-3);
	}
	.frame {
		display: grid;
		gap: var(--s-2);
		align-content: start;
		padding: var(--s-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		min-width: 0;
	}
	.frame[draggable='true'] {
		cursor: grab;
	}
	.frame.selected {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	/* The image on the stage while it is only being viewed: a plain edge, unlike the working image's accent. */
	.frame.viewed {
		border-color: var(--text);
		box-shadow: inset 0 0 0 1px var(--text);
	}
	.thumb {
		display: block;
		width: 100%;
		padding: 0;
		background: var(--surface-2);
		border: 0;
		border-radius: var(--r-thumb);
		cursor: pointer;
	}
	.thumb img,
	.thumb .loading {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		border-radius: var(--r-thumb);
	}
	.label {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--s-2);
		/* The height of the from #N hint's line, so cards with and without it keep their buttons level. */
		min-height: 1.5em;
		margin: 0;
		font-size: var(--step--1);
	}
	.tag {
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text);
	}
	/* Its own row, the full width of the card, so every card's buttons line up the same way. */
	.work {
		display: grid;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
</style>
