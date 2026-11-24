<script lang="ts">
	import { formatUsd } from '../client/api';
	import { isDamaged, libUrl, openImage, thumbUrl } from '../client/library-image';
	import { stripReferenceLines } from '../prompt';
	import { resultKey } from '../series';
	import type { SessionItem, StartFrom } from '../types';

	/** A session's current image, large, and its refinement history as numbered frames. */
	interface Props {
		items: SessionItem[];
		current: SessionItem | null;
		busy: boolean;
		/** Makes an older image the current one. */
		oncontinue: (item: SessionItem) => void;
		/** Puts an image on the references board. */
		onaddref: (item: SessionItem) => void;
		/** Puts an image on another session's board. */
		onuseelsewhere: (item: SessionItem) => void;
		/** Starts a new session from an image. */
		onstartfrom: (item: SessionItem) => void;
		/** Set while the current image is the one the session was started from. */
		startFrom?: StartFrom | null;
	}

	let { items, current, busy, oncontinue, onaddref, onuseelsewhere, onstartfrom, startFrom = null }: Props = $props();

	function open(item: SessionItem) {
		openImage(item.files[0], item.sha256?.[0]).catch(() => {});
	}
	const settings = (item: SessionItem) => [item.settings.aspect_ratio, item.settings.resolution].filter(Boolean).join(', ') || 'defaults';
</script>

<section class="panel stage" aria-labelledby="stage-h">
	<h2 id="stage-h" class="visually-hidden">Current image</h2>
	{#if current}
		{@const url = libUrl(current.files[0], current.sha256?.[0])}
		{#if isDamaged(current.files[0])}
			<div class="big damaged" role="img" aria-label="Current image: damaged or incomplete"><p aria-hidden="true">This image is damaged or incomplete</p></div>
		{:else}
			<button class="big" type="button" onclick={() => open(current)}>
				{#if url}<img src={url} alt={stripReferenceLines(current.prompt)} />{:else}<span class="loading" role="img" aria-label={stripReferenceLines(current.prompt)}></span>{/if}
				<span class="visually-hidden">(opens full size in a new tab)</span>
			</button>
		{/if}
		<p class="caption">
			{#if startFrom}<strong>Starting image</strong><span>#{startFrom.seq} in {startFrom.title || 'another session'}</span>{:else}<strong>#{current.seq}{#if current.parentSeq}<span class="from">, from #{current.parentSeq}</span>{/if}</strong>{/if}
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
			<h2 id="history-h" class="panel-title">Refinement history</h2>
			<span class="hint">Each message refines the current image. Continue from an earlier one to go back to it.</span>
		</div>
		<ol class="frames">
			{#each items as item (item.id)}
				{@const isCurrent = current !== null && resultKey(item) === resultKey(current)}
				{@const url = thumbUrl(item.files[0], item.sha256?.[0])}
				<li class="frame" class:current={isCurrent}>
					<button class="thumb" id={`frame-${resultKey(item)}`} type="button" onclick={() => open(item)}>
						{#if url}<img src={url} alt="" />{:else}<span class="loading"></span>{/if}
						<span class="visually-hidden">Image #{item.seq}{isCurrent ? ', current' : ''}, opens full size in a new tab</span>
					</button>
					<p class="label">
						<span class="mono">#{item.seq}</span>{#if item.parentSeq}<span class="hint">from #{item.parentSeq}</span>{/if}{#if isCurrent}<span class="tag">Current</span>{/if}
					</p>
					<div class="actions">
						{#if !isCurrent}
							<button class="btn small accent" type="button" disabled={busy || isDamaged(item.files[0])} onclick={() => oncontinue(item)}>Continue from this<span class="visually-hidden"> (#{item.seq})</span></button>
						{/if}
						<button class="btn small" type="button" disabled={busy || isDamaged(item.files[0])} onclick={() => onaddref(item)}>Add to references<span class="visually-hidden"> (#{item.seq})</span></button>
						<details class="more">
							<summary>More<span class="visually-hidden"> for #{item.seq}</span></summary>
							<div class="more-body">
								<button class="link" type="button" disabled={busy || isDamaged(item.files[0])} onclick={() => onuseelsewhere(item)}>Use as reference in…<span class="visually-hidden"> (#{item.seq})</span></button>
								<button class="link" type="button" disabled={busy || isDamaged(item.files[0])} onclick={() => onstartfrom(item)}>Start new session from this<span class="visually-hidden"> (#{item.seq})</span></button>
							</div>
						</details>
					</div>
				</li>
			{/each}
		</ol>
	</section>
{/if}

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
	.frame.current {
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
		display: grid;
		gap: var(--s-1);
	}
	.actions .btn {
		justify-content: center;
	}
	.accent {
		color: var(--accent);
		border-color: var(--accent);
	}
	.more summary {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 28px;
		font-size: var(--step--1);
		color: var(--text-2);
		cursor: pointer;
		border-radius: var(--r-control);
	}
	.more summary:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.more-body {
		display: grid;
		gap: var(--s-2);
		padding: var(--s-1) 0;
	}
	.link {
		min-height: 24px;
		padding: 0;
		font: inherit;
		font-size: var(--step--1);
		color: var(--accent);
		text-align: left;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		background: none;
		border: 0;
		cursor: pointer;
	}
	.link:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.link:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
</style>
