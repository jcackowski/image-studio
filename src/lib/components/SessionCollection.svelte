<script lang="ts">
	import { formatUsd } from '../client/api';
	import { isDamaged, thumbUrl } from '../client/library-image';
	import { nearTracker } from '../client/near.svelte';
	import IconButton from './IconButton.svelte';
	import type { SessionCard } from '../types';

	/** A workspace's sessions as a grid of tiles or a list of rows; each opens its session. */
	interface Props {
		cards: SessionCard[];
		layout?: 'grid' | 'list';
		/** Sessions with a task running, and what it is ("generating"). */
		working?: Map<string, string>;
		/** Puts a session's current image on another session's board. */
		onuse?: (card: SessionCard) => void;
		/** Moves a session and its images to the trash, after asking. */
		ondelete?: (card: SessionCard) => void;
		busy?: boolean;
	}

	let { cards, layout = 'grid', working = new Map(), onuse, ondelete, busy = false }: Props = $props();

	const { near, whenNear } = nearTracker();

	function when(iso: string): string {
		return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	}
	const count = (n: number) => (n === 0 ? 'No images yet' : `${n} image${n === 1 ? '' : 's'}`);
</script>

<ul class={layout}>
	{#each cards as card (card.session.id)}
		{@const s = card.session}
		{@const cover = card.cover}
		{@const url = cover && near.has(s.id) ? thumbUrl(cover.files[0], cover.sha256?.[0]) : undefined}
		{@const title = s.title || 'Untitled session'}
		<li>
			<a class="item" href={`#session/${s.id}`} {@attach whenNear(s.id)}>
				<span class="thumb" aria-hidden="true">
					{#if url}<img src={url} alt="" />{:else if cover && isDamaged(cover.files[0])}<span class="damaged">Damaged</span>{/if}
				</span>
				<span class="info">
					<span class="title">{title}</span>
					<span class="row">
						<span>{count(card.images)}</span>
						{#if card.images}<span class="mono cost">{formatUsd(card.cost)}</span>{/if}
					</span>
					<span class="when">
						{#if working.has(s.id)}<span class="working">{working.get(s.id)}</span>{:else}Updated {when(s.updatedAt)}{/if}
					</span>
				</span>
			</a>
			{#if (onuse && cover) || ondelete}
				<div class="tile-actions">
					{#if onuse && cover}
						<button class="use" type="button" onclick={() => onuse(card)}>Use image in another session…<span class="visually-hidden"> ({title})</span></button>
					{/if}
					{#if ondelete}
						<IconButton icon="close" label="Delete session" detail={title} tone="danger" disabled={busy || working.has(s.id)} onclick={() => ondelete(card)} />
					{/if}
				</div>
			{/if}
		</li>
	{/each}
</ul>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: grid;
		gap: var(--s-1);
		align-content: start;
		min-width: 0;
	}
	.tile-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2);
		min-width: 0;
	}
	.use {
		min-height: 24px;
		padding: 0;
		font: inherit;
		font-size: var(--step--1);
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		background: none;
		border: 0;
		cursor: pointer;
	}
	.use:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.list li {
		background: var(--surface);
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		padding-right: var(--s-3);
	}
	.list .tile-actions {
		justify-content: flex-end;
	}
	.item {
		display: grid;
		gap: var(--s-2);
		align-content: start;
		min-width: 0;
		color: var(--text);
		text-decoration: none;
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.item:hover {
		border-color: var(--accent);
	}
	.item:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: var(--s-4);
	}
	.grid .item {
		padding: var(--s-2);
	}

	.list {
		display: grid;
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		overflow: hidden;
	}
	.list li + li {
		border-top: 1px solid var(--grid);
	}
	.list .item {
		grid-template-columns: 4rem minmax(0, 1fr);
		gap: var(--s-4);
		align-items: center;
		padding: var(--s-2) var(--s-3);
		border: 0;
		border-radius: 0;
	}
	.list .item:hover {
		background: var(--surface-2);
	}
	.list .item:focus-visible {
		outline-offset: -2px;
	}
	@media (min-width: 60.01rem) {
		.list .info {
			grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1.4fr);
			align-items: baseline;
			gap: var(--s-4);
		}
		.list .row {
			justify-content: flex-start;
		}
	}

	.thumb {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}
	.damaged {
		display: grid;
		place-items: center;
		height: 100%;
		font-size: var(--step--2);
		border: 1px dashed var(--danger);
		border-radius: var(--r-thumb);
	}
	.info {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.title {
		font-size: var(--step--1);
		font-weight: 600;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.row {
		display: flex;
		justify-content: space-between;
		gap: var(--s-3);
		font-size: var(--step--2);
		color: var(--text-2);
	}
	.cost {
		color: var(--text);
	}
	.when {
		font-size: var(--step--2);
		color: var(--text-2);
	}
	.working {
		color: var(--accent);
		font-weight: 600;
	}
</style>
