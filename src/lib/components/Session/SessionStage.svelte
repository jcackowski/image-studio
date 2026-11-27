<script lang="ts">
	import type { Snippet } from 'svelte';
	import { costLabel, settingsLabel, shortModel } from '#lib/client/format.ts';
	import { RESULT_DRAG_TYPE } from '#lib/client/drag.ts';
	import { isDamaged, libUrl, thumbUrl } from '#lib/client/library-image.ts';
	import { stripReferenceLines } from '#lib/prompt.ts';
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import { shotGroups } from '#lib/series.ts';
	import type { SessionItem } from '#lib/types.ts';
	import WorkOnButton from './WorkOnButton.svelte';

	/**
	 * A session's current image, large; then its refinement history as numbered frames, newest first, grouped by
	 * shot once there is more than one (the working image's shot first); then `children` (the references board). The image the next message works on has the accent edge and its
	 * Work on this button pressed.
	 */
	interface Props {
		items: SessionItem[];
		current: SessionItem | null;
		busy: boolean;
		/** Makes an image the one the next message works on. */
		onworkon: (item: SessionItem) => void;
		/** Puts an image on a references board: this session's, another's or a new one's. */
		onuseelsewhere: (item: SessionItem) => void;
		/** Moves an image to the trash, after asking. */
		ondelete: (item: SessionItem) => void;
		/** Opens an image full size in a dialog. */
		onopen: (item: SessionItem) => void;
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

	let { items, current, busy, onworkon, onuseelsewhere, ondelete, onopen, marked, onmark, part = 'all', children }: Props = $props();

	const history = new Collapsible('history-collapsed');
	const uid = $props.id();

	/** Newest first within each shot, so the latest image is leftmost. */
	const shots = $derived(shotGroups(items, current?.uid ?? null));

	function dragStart(e: DragEvent, item: SessionItem) {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData(RESULT_DRAG_TYPE, item.uid);
		e.dataTransfer.effectAllowed = 'copy';
	}
</script>

{#if part !== 'history'}
<section class={['panel', 'stage', { fill: part === 'image' }]} aria-labelledby="{uid}-stage-h">
	<h2 id="{uid}-stage-h" class="visually-hidden">Current image</h2>
	{#if current}
		{@const url = libUrl(current.files[0], current.sha256[0])}
		<div class="big-wrap">
			{#if isDamaged(current.files[0])}
				<div class="big damaged" role="img" aria-label="Current image: damaged or incomplete"><p aria-hidden="true">This image is damaged or incomplete</p></div>
			{:else}
				<button class="big" type="button" onclick={() => onopen(current)}>
					{#if url}<img src={url} alt={stripReferenceLines(current.prompt)} />{:else}<span class="loading" role="img" aria-label={stripReferenceLines(current.prompt)}></span>{/if}
					<span class="visually-hidden">(opens full size)</span>
				</button>
				{#if part === 'image'}{@render markButton('on-image')}{/if}
			{/if}
		</div>
		<div class="caption-row">
			<p class="caption">
				<strong>#{current.seq}{#if current.parentSeq}<span class="from">, from #{current.parentSeq}</span>{/if}</strong>
				<span class="mono">{shortModel(current.model)}</span>
				<span class="mono">{settingsLabel(current.settings)}</span>
				<span class="mono">{costLabel(current.costUsd)}</span>
			</p>
			{#if part !== 'image' && !isDamaged(current.files[0])}{@render markButton('')}{/if}
		</div>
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
			<span class="hint">Newest first{shots.length > 1 ? ', by shot' : ''}. The next message works on the image marked Current; press Work on this to choose another. Drag an image to References below to add it.</span>
			{@render historyList()}
		</div>
	</section>
{/if}

{#if part === 'history'}
	<div class="history-body">
		<span class="hint">Newest first{shots.length > 1 ? ', by shot' : ''}. Work on this picks the image the next message changes; the arrow adds one to a references board.</span>
		{@render historyList()}
	</div>
{/if}

{#snippet markButton(place: string)}
	<button class={['btn', 'small', 'mark', place]} type="button" disabled={busy} onclick={onmark}>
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
			{@const url = thumbUrl(item.files[0], item.sha256[0])}
			{@const damaged = isDamaged(item.files[0])}
			<li class={["frame", { selected: isCurrent }]} draggable={!damaged} ondragstart={(e) => dragStart(e, item)}>
				<button class="thumb" id={`frame-${item.uid}`} type="button" draggable="false" onclick={() => onopen(item)}>
					{#if url}<img src={url} alt="" draggable="false" />{:else}<span class="loading"></span>{/if}
					<span class="visually-hidden">Image #{item.seq}{isCurrent ? ', current' : ''}, opens full size</span>
				</button>
				<p class="label">
					<span class="mono">#{item.seq}</span>{#if item.parentSeq}<span class="hint">from #{item.parentSeq}</span>{/if}{#if isCurrent}<span class="tag">Current</span>{/if}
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
	/* Phones: on the image's top right corner, so the docked message box never covers it. */
	.mark.on-image {
		position: absolute;
		top: var(--s-2);
		right: var(--s-2);
		background: var(--surface);
		box-shadow: 0 2px 8px rgb(5 10 20 / 0.25);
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
	button.big {
		cursor: zoom-in;
	}
	button.big:focus-visible,
	.thumb:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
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
	/* The caption, with Mark changes at its end; narrow, the button drops under it. */
	.caption-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-3);
	}
	.mark {
		gap: var(--s-1);
	}
	.caption {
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
	.thumb {
		display: block;
		width: 100%;
		padding: 0;
		background: var(--surface-2);
		border: 0;
		border-radius: var(--r-thumb);
		cursor: zoom-in;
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
