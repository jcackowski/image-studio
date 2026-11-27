<script lang="ts">
	import type { Snippet } from 'svelte';
	import { costLabel, settingsLabel, shortModel } from '#lib/client/format.ts';
	import { RESULT_DRAG_TYPE } from '#lib/client/drag.ts';
	import { isDamaged, libUrl, openImage, thumbUrl } from '#lib/client/library-image.ts';
	import { stripReferenceLines } from '#lib/prompt.ts';
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import { shotGroups } from '#lib/series.ts';
	import type { SessionItem } from '#lib/types.ts';
	import WorkOnButton from './WorkOnButton.svelte';

	/**
	 * A session's shown image, large; then its refinement history as numbered frames, newest first, grouped by shot
	 * once there is more than one (the working image's shot first); then `children` (the references board).
	 *
	 * The stage shows the working image (the one the next message changes: accent edge and a Working on tag) unless
	 * another is being viewed. Previous and Next, the left and right arrow keys while focus is on the stage, and a
	 * sideways swipe step through the history's order without changing the working image; Work on makes the viewed
	 * image the working one. Clicking the image opens it full size in a new tab.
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
		/**
		 * What to show: everything (the image, the history, then `children`), the image alone filling its space (phones),
		 * or the history alone, without its heading (a phone sheet).
		 */
		part?: 'all' | 'image' | 'history';
		children?: Snippet;
	}

	let { items, current, shown, busy, onworkon, onuseelsewhere, ondelete, onview, marked, onmark, part = 'all', children }: Props = $props();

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

	function step(by: -1 | 1) {
		const to = index + by;
		if (index < 0 || to < 0 || to >= order.length) return;
		// The button for this direction is disabled at the end, so focus moves to its partner rather than being lost.
		const pressed = document.activeElement;
		if ((to === 0 || to === order.length - 1) && pressed instanceof HTMLElement && pressed.dataset.step === String(by)) {
			pressed.parentElement?.querySelector<HTMLElement>(`[data-step="${-by}"]`)?.focus();
		}
		onview(order[to]);
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		step(e.key === 'ArrowLeft' ? -1 : 1);
	}

	/** Set by a swipe so the click its finger lifts with doesn't also open the image. */
	let swiped = false;

	/** A sideways swipe on the image with a finger or pen steps: towards the left for the next image, as in the strip. */
	function swipe(el: HTMLElement) {
		let start: { id: number; x: number; y: number } | null = null;
		const down = (e: PointerEvent) => {
			swiped = false;
			if (e.pointerType !== 'mouse' && e.isPrimary) start = { id: e.pointerId, x: e.clientX, y: e.clientY };
		};
		const up = (e: PointerEvent) => {
			if (!start || e.pointerId !== start.id) return;
			const dx = e.clientX - start.x;
			const dy = e.clientY - start.y;
			start = null;
			if (Math.abs(dx) >= 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
				swiped = true;
				step(dx < 0 ? 1 : -1);
			}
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

	function open(item: SessionItem) {
		if (swiped) {
			swiped = false;
			return;
		}
		openImage(item.files[0], item.sha256[0]).catch(() => {});
	}
</script>

{#if part !== 'history'}
<!-- The arrow keys step while focus is anywhere on the stage (its buttons); the stage itself is not a control. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class={['panel', 'stage', { fill: part === 'image' }]} aria-labelledby="{uid}-stage-h" {onkeydown}>
	<h2 id="{uid}-stage-h" class="visually-hidden">{working || !shown ? 'Current image' : `Viewing image #${shown.seq}`}</h2>
	{#if shown}
		{@const url = libUrl(shown.files[0], shown.sha256[0])}
		{@const damaged = isDamaged(shown.files[0])}
		<div class={['big-wrap', { working }]} {@attach swipe}>
			{#if damaged}
				<div class="big damaged" role="img" aria-label="Image #{shown.seq}: damaged or incomplete"><p aria-hidden="true">This image is damaged or incomplete</p></div>
			{:else}
				<button class="big" type="button" data-stage-image aria-keyshortcuts={stepping ? 'ArrowLeft ArrowRight' : undefined} onclick={() => open(shown)}>
					{#if url}<img src={url} alt={stripReferenceLines(shown.prompt)} />{:else}<span class="loading" role="img" aria-label={stripReferenceLines(shown.prompt)}></span>{/if}
					<span class="visually-hidden">Image #{shown.seq}{working ? ', working on' : ''} (opens full size in a new tab)</span>
				</button>
			{/if}
			<span class={['stage-tag', { on: working }]} aria-hidden="true">{working ? 'Working on' : `#${shown.seq}`}</span>
			<div class="over-actions">
				{#if working && !damaged}{@render markButton()}{/if}
				{#if !damaged}
					<button class="btn small tool-btn" type="button" title="Open in new tab" onclick={() => open(shown)}><Icon name="external" size={16} /><span class="tool-text">Open in new tab</span></button>
					{#if url}
						<a class="btn small tool-btn" href={url} download={shown.files[0].split('/').pop() ?? 'image.png'} title="Download"><Icon name="download" size={16} /><span class="tool-text">Download</span></a>
					{/if}
				{/if}
			</div>
			{#if stepping}
				{@render stepButton('over', -1)}
				{@render stepButton('over', 1)}
			{/if}
		</div>
		<div class="caption-row">
			{#if stepping}{@render stepButton('inline', -1)}{/if}
			<p class="caption">
				<strong>#{shown.seq}{#if shown.parentSeq}<span class="from">, from #{shown.parentSeq}</span>{/if}</strong>
				<span class="mono detail">{shortModel(shown.model)}</span>
				<span class="mono detail">{settingsLabel(shown.settings)}</span>
				<span class="mono detail">{costLabel(shown.costUsd)}</span>
				{#if stepping}<span class="pos" aria-live="polite"><span class="visually-hidden">Image #{shown.seq}, </span>{index + 1} of {order.length}</span>{/if}
			</p>
			{#if stepping}{@render stepButton('inline', 1)}{/if}
		</div>
		{#if !working}
			<div class="viewing">
				<p class="viewing-text">{current ? `The next message changes #${current.seq}.` : 'The next message starts a new shot.'}</p>
				<div class="viewing-actions">
					<button class="btn small" type="button" onclick={() => onview(null)}>{current ? `Back to #${current.seq}` : 'Back to new shot'}</button>
					<button class="btn small primary" type="button" disabled={busy || damaged} onclick={() => onworkon(shown)}>
						Work on #{shown.seq}{#if marked}<span class="clears">&nbsp;(clears {marked} {marked === 1 ? 'mark' : 'marks'})</span>{/if}
					</button>
				</div>
			</div>
		{/if}
	{:else}
		<div class="big empty">
			{#if items.length}
				<p>New shot: the next image starts afresh, without an earlier one attached. Describe it in the chat, or pick an image to work on from the history.</p>
			{:else}
				<p>Your first image appears here. Describe it in the chat; tick any references you want it to use.</p>
			{/if}
		</div>
	{/if}
</section>

{/if}

{#if part === 'all' && items.length}
	<section class="panel" aria-labelledby="{uid}-history-h">
		<div class="panel-head">
			<h2 id="{uid}-history-h" class="panel-title titled"><Icon name="history" size={16} />Refinement history <span class="hint mono">{items.length}</span></h2>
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
		<span class="hint">Newest first{shots.length > 1 ? ', by shot' : ''}. Tap an image to view it. Work on this picks the image the next message changes; the arrow adds one to a references board.</span>
		{@render historyList()}
	</div>
{/if}

<!-- On the image's edges on wider screens, or beside the caption on phones; CSS shows one pair. -->
{#snippet stepButton(where: 'over' | 'inline', by: -1 | 1)}
	<button
		class={['step', where, by < 0 ? 'prev' : 'next']}
		type="button"
		data-step={by}
		aria-keyshortcuts={by < 0 ? 'ArrowLeft' : 'ArrowRight'}
		title={by < 0 ? 'Previous image (←)' : 'Next image (→)'}
		disabled={by < 0 ? index === 0 : index === order.length - 1}
		onclick={() => step(by)}
	>
		<Icon name={by < 0 ? 'left' : 'right'} size={where === 'over' ? 20 : 18} /><span class="visually-hidden">{by < 0 ? 'Previous image' : 'Next image'}</span>
	</button>
{/snippet}

{#snippet markButton()}
	<button class="btn small mark" type="button" disabled={busy} onclick={onmark}>
		<Icon name="edit" size={14} />{marked ? `Edit marks (${marked})` : 'Mark changes'}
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
					<span class="mono">#{item.seq}</span>{#if item.parentSeq}<span class="hint">from #{item.parentSeq}</span>{/if}{#if isCurrent}<span class="tag">Working on</span>{:else if isViewed}<span class="tag viewing-tag">Viewing</span>{/if}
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
	.big-wrap {
		position: relative;
		/* Sideways drags are swipes between images; the browser keeps vertical scrolling and pinch zoom. */
		touch-action: pan-y pinch-zoom;
	}
	/* The box takes only the room left over (a zero base), and the image fits inside it at any shape. */
	.stage.fill .big-wrap {
		display: flex;
		flex: 1 1 0;
		min-height: 10rem;
	}
	.stage.fill .big {
		position: relative;
		flex: 1;
		min-height: 0;
		max-height: none;
	}
	.stage.fill .big img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		max-height: none;
		object-fit: contain;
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
	button.big {
		cursor: pointer;
	}
	button.big:focus-visible,
	.thumb:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	/* Clear of the working image's accent edge, so the two never read as one. */
	button.big:focus-visible {
		outline-offset: 5px;
	}
	.big img {
		display: block;
		max-width: 100%;
		max-height: min(70vh, 48rem);
		object-fit: contain;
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
	.empty p {
		max-width: 32ch;
		margin: 0;
		color: var(--text-2);
		text-align: center;
	}
	.damaged {
		border: 1px dashed var(--danger);
	}
	/* Says on the image whether it is the one worked on, so the accent edge isn't the only sign. */
	.stage-tag {
		position: absolute;
		top: var(--s-2);
		left: var(--s-2);
		padding: 2px var(--s-2);
		font: 600 var(--step--1) / 1.4 var(--font-ui);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
		pointer-events: none;
	}
	.stage-tag.on {
		color: var(--accent-text);
		background: var(--accent);
		border-color: var(--accent);
	}
	/* Mark changes, Open in new tab and Download, on the image's top right corner. */
	.over-actions {
		position: absolute;
		top: var(--s-2);
		right: var(--s-2);
		display: flex;
		gap: var(--s-1);
	}
	.over-actions .btn {
		gap: var(--s-1);
		background: var(--surface);
		box-shadow: 0 2px 8px rgb(5 10 20 / 0.25);
	}
	.over-actions .btn:hover:not(:disabled) {
		background: var(--surface-2);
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
		margin-left: auto;
	}
	/* While another image is viewed: what the next message changes, and the two ways out. */
	.viewing {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-3);
		padding: var(--s-2) var(--s-3);
		background: var(--surface-2);
		border-radius: var(--r-control);
	}
	.viewing-text {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text);
	}
	.viewing-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
	.clears {
		font-weight: 400;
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
		margin: 0;
		font-size: var(--step--1);
	}
	.tag {
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--accent);
	}
	.tag.viewing-tag {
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
	/*
	 * Phones: the arrows sit either side of the caption instead of over the image, the caption keeps only the number
	 * and position, and Open and Download are icons. Swiping the image steps too.
	 */
	@media (max-width: 50rem) {
		.step.over,
		.detail {
			display: none;
		}
		.step.inline {
			display: grid;
		}
		.stage.fill .caption-row {
			justify-content: space-between;
		}
		.stage.fill .caption {
			flex: 1;
			justify-content: center;
			flex-wrap: nowrap;
			gap: var(--s-2);
		}
		.stage.fill .pos {
			margin-left: 0;
		}
		.tool-btn {
			width: var(--target-main);
			min-height: var(--target-main);
			padding: 0;
		}
		.tool-text {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
		.over-actions .mark,
		.viewing .btn {
			min-height: var(--target-main);
		}
	}
</style>
