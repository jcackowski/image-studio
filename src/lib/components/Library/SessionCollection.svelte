<script lang="ts">
	import { formatDateTime, formatUsd, plural } from '#lib/client/format.ts';
	import { isDamaged, thumbUrl } from '#lib/client/library-image.ts';
	import { nearTracker } from '#lib/client/near.svelte.ts';
	import { routes } from '#lib/client/routes.ts';
	import type { SessionCard } from '#lib/types.ts';

	/** A workspace's sessions as a grid of tiles or a list of rows; each opens its session, or is ticked while selecting. */
	interface Props {
		cards: SessionCard[];
		layout?: 'grid' | 'list';
		/** Sessions with a task running, and what it is ("generating"). */
		working?: Map<string, string>;
		/** The ticked sessions' ids while selecting; null when the tiles open their sessions. */
		selected?: ReadonlySet<string> | null;
		onselect?: (id: string) => void;
		disabled?: boolean;
	}

	let { cards, layout = 'grid', working = new Map(), selected = null, onselect, disabled = false }: Props = $props();

	const { near, whenNear } = nearTracker();
	const count = (n: number) => (n === 0 ? 'No images yet' : plural(n, 'image'));
</script>

{#snippet body(card: SessionCard)}
	{@const s = card.session}
	{@const cover = card.cover}
	{@const url = cover && near.has(s.id) ? thumbUrl(cover.files[0], cover.sha256[0]) : undefined}
	<span class="thumb" aria-hidden="true">
		{#if url}<img src={url} alt="" />{:else if cover && isDamaged(cover.files[0])}<span class="damaged">Damaged</span>{/if}
	</span>
	<span class="info">
		<span class="title">{s.title || 'Untitled session'}</span>
		<span class="row">
			<span>{count(card.images)}</span>
			{#if card.images}<span class="mono cost">{formatUsd(card.cost)}</span>{/if}
		</span>
		<span class="when">
			{#if working.has(s.id)}<span class="working">{working.get(s.id)}</span>{:else}Updated {formatDateTime(s.updatedAt)}{/if}
		</span>
	</span>
{/snippet}

<ul class={layout}>
	{#each cards as card (card.session.id)}
		{@const id = card.session.id}
		<li>
			{#if selected}
				<label class={['item', 'pick', { picked: selected.has(id) }]} {@attach whenNear(id)}>
					<span class="tick"><input type="checkbox" checked={selected.has(id)} {disabled} onchange={() => onselect?.(id)} /></span>
					{@render body(card)}
				</label>
			{:else}
				<a class="item" href={routes.session(id)} data-track="open_session" {@attach whenNear(id)}>{@render body(card)}</a>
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
		min-width: 0;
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

	/* Selecting: the whole tile is its checkbox's label. */
	.pick {
		position: relative;
		cursor: pointer;
	}
	.pick.picked {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.pick:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.pick input:focus-visible {
		outline: none;
	}
	.pick:has(input:disabled) {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.tick {
		display: grid;
		place-items: center;
		width: var(--target-min);
		height: var(--target-min);
	}
	.tick input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--accent);
		cursor: inherit;
	}
	/* Over the picture's corner, on a plate of its own so it shows on any image. */
	.grid .tick {
		position: absolute;
		top: var(--s-3);
		left: var(--s-3);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-thumb);
	}
	.list .pick {
		grid-template-columns: var(--target-min) 4rem minmax(0, 1fr);
	}
	.list .pick:has(input:focus-visible) {
		outline-offset: -2px;
	}
	.list .picked:hover {
		background: var(--accent-soft);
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
