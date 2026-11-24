<script lang="ts">
	import type { Snippet } from 'svelte';
	import { formatUsd } from '../client/api';
	import { RESULT_DRAG_TYPE } from '../client/drag';
	import { isDamaged, libUrl, thumbUrl } from '../client/library-image';
	import { stripReferenceLines } from '../prompt';
	import { resultKey } from '../series';
	import { readCollapsed, writeCollapsed } from '../client/collapse';
	import Icon from './Icon.svelte';
	import IconButton from './IconButton.svelte';
	import type { SessionItem } from '../types';

	/**
	 * A session's current image, large; then its refinement history as numbered frames, newest first;
	 * then `children` (the references board). Without a picked image the latest one is current and has a strong edge;
	 * a picked one has the accent edge and its eye button pressed.
	 */
	interface Props {
		items: SessionItem[];
		current: SessionItem | null;
		/** True when you picked the current image; false when it is simply the latest. */
		picked: boolean;
		busy: boolean;
		/** Makes an image the current one; the next message refines it. */
		oncontinue: (item: SessionItem) => void;
		/** Goes back to refining the latest image. */
		onlatest: () => void;
		/** Puts an image on a references board: this session's, another's or a new one's. */
		onuseelsewhere: (item: SessionItem) => void;
		/** Moves an image to the trash, after asking. */
		ondelete: (item: SessionItem) => void;
		/** Opens an image full size in a dialog. */
		onopen: (item: SessionItem) => void;
		children?: Snippet;
	}

	let { items, current, picked, busy, oncontinue, onlatest, onuseelsewhere, ondelete, onopen, children }: Props = $props();

	const HISTORY_KEY = 'history-collapsed';
	let historyHidden = $state(readCollapsed(HISTORY_KEY));
	function toggleHistory() {
		historyHidden = !historyHidden;
		writeCollapsed(HISTORY_KEY, historyHidden);
	}

	const latest = $derived(items.at(-1) ?? null);
	/** Newest first, so the latest image is leftmost. */
	const newestFirst = $derived([...items].reverse());
	const settings = (item: SessionItem) => [item.settings.aspect_ratio, item.settings.resolution].filter(Boolean).join(', ') || 'defaults';

	function dragStart(e: DragEvent, item: SessionItem) {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData(RESULT_DRAG_TYPE, resultKey(item));
		e.dataTransfer.effectAllowed = 'copy';
	}
</script>

<section class="panel stage" aria-labelledby="stage-h">
	<h2 id="stage-h" class="visually-hidden">Current image</h2>
	{#if current}
		{@const url = libUrl(current.files[0], current.sha256?.[0])}
		{#if isDamaged(current.files[0])}
			<div class="big damaged" role="img" aria-label="Current image: damaged or incomplete"><p aria-hidden="true">This image is damaged or incomplete</p></div>
		{:else}
			<button class="big" type="button" onclick={() => onopen(current)}>
				{#if url}<img src={url} alt={stripReferenceLines(current.prompt)} />{:else}<span class="loading" role="img" aria-label={stripReferenceLines(current.prompt)}></span>{/if}
				<span class="visually-hidden">(opens full size)</span>
			</button>
		{/if}
		<p class="caption">
			<strong>#{current.seq}{#if current.parentSeq}<span class="from">, from #{current.parentSeq}</span>{/if}</strong>
			{#if picked && current !== latest}<span>Picked to refine</span>{/if}
			<span class="mono">{current.model.split('/').pop()}</span>
			<span class="mono">{settings(current)}</span>
			<span class="mono">{current.costUsd === null ? 'cost n/a' : formatUsd(current.costUsd)}</span>
		</p>
	{:else}
		<div class="big empty">
			<p>Your first image appears here. Describe it in the chat; tick any references you want it to use.</p>
		</div>
	{/if}
</section>

{#if items.length}
	<section class="panel" aria-labelledby="history-h">
		<div class="panel-head">
			<h2 id="history-h" class="panel-title titled"><Icon name="history" size={16} />Refinement history <span class="hint mono">{items.length}</span></h2>
			<IconButton icon={historyHidden ? 'down' : 'up'} label={historyHidden ? 'Show Refinement history' : 'Hide Refinement history'} expanded={!historyHidden} controls="history-body" onclick={toggleHistory} />
		</div>
		<div class="collapsible history-body" id="history-body" hidden={historyHidden}>
			<span class="hint">Newest first. Each message refines the latest image, unless you press another image's eye. Drag an image to References below to add it.</span>
			<ol class="frames">
				{#each newestFirst as item (item.id)}
					{@const isCurrent = current !== null && resultKey(item) === resultKey(current)}
					{@const selected = picked && isCurrent}
					{@const isLatest = !picked && item === latest}
					{@const url = thumbUrl(item.files[0], item.sha256?.[0])}
					{@const damaged = isDamaged(item.files[0])}
					<li class="frame" class:selected class:latest={isLatest} draggable={!damaged} ondragstart={(e) => dragStart(e, item)}>
						<button class="thumb" id={`frame-${resultKey(item)}`} type="button" draggable="false" onclick={() => onopen(item)}>
							{#if url}<img src={url} alt="" draggable="false" />{:else}<span class="loading"></span>{/if}
							<span class="visually-hidden">Image #{item.seq}{isCurrent ? ', current' : ''}{isLatest ? ', latest' : ''}, opens full size</span>
						</button>
						<p class="label">
							<span class="mono">#{item.seq}</span>{#if item.parentSeq}<span class="hint">from #{item.parentSeq}</span>{/if}{#if isCurrent}<span class="tag">Current</span>{/if}
						</p>
						<div class="actions">
							<IconButton icon="eye" label="Continue from this" detail={`(#${item.seq})`} pressed={selected} disabled={busy || damaged} onclick={() => (selected ? onlatest() : oncontinue(item))} />
							<IconButton icon="arrow" label="Use as reference in…" detail={`(#${item.seq})`} disabled={busy || damaged} onclick={() => onuseelsewhere(item)} />
							<IconButton icon="close" label="Delete" detail={`image #${item.seq}`} tone="danger" disabled={busy} onclick={() => ondelete(item)} />
						</div>
					</li>
				{/each}
			</ol>
		</div>
	</section>
{/if}

{@render children?.()}

<style>
	.stage {
		gap: var(--s-3);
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
	.frame.latest {
		border-color: var(--latest);
		box-shadow: inset 0 0 0 1px var(--latest);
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
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
</style>
