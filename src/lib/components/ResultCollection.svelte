<script lang="ts">
	import { formatUsd } from '../client/api';
	import type { Attachment } from 'svelte/attachments';
	import { SvelteSet } from 'svelte/reactivity';
	import { isDamaged, knownUrl, openImage, thumbUrl } from '../client/library-image';
	import type { LibraryItem } from '../types';

	/**
	 * Results as a grid of tiles or a list of rows. Shared by Recent results, the Library and the Trash:
	 * each passes only the actions it offers.
	 */
	interface Props {
		items: LibraryItem[];
		busy: boolean;
		layout?: 'grid' | 'list';
		/** Wider tiles (Library and Trash). */
		large?: boolean;
		onrefine?: (item: LibraryItem) => void;
		onreuse?: (item: LibraryItem) => void;
		onhistory?: (item: LibraryItem) => void;
		ondelete?: (item: LibraryItem) => void;
		onrestore?: (item: LibraryItem) => void;
		ondeleteforever?: (item: LibraryItem) => void;
		/** In All trash: workspace names by id, to show which workspace each result belongs to. */
		workspaceNames?: Map<string, string>;
	}

	let {
		items,
		busy,
		layout = 'grid',
		large = false,
		onrefine,
		onreuse,
		onhistory,
		ondelete,
		onrestore,
		ondeleteforever,
		workspaceNames
	}: Props = $props();

	function when(iso: string): string {
		return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	}

	/** Items whose tile has come near the visible area; nothing is read for the others. */
	const near = new SvelteSet<string>();

	/** The element this tile scrolls in, when that isn't the page; it lets loading start a screen ahead. */
	function scroller(node: Element): Element | null {
		for (let el = node.parentElement; el; el = el.parentElement) {
			if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.clientHeight > 0) return el;
		}
		return null;
	}

	const observers = new Map<Element | null, IntersectionObserver>();

	function observer(root: Element | null): IntersectionObserver {
		let io = observers.get(root);
		if (!io) {
			io = new IntersectionObserver(
				(entries) => {
					for (const e of entries) {
						if (!e.isIntersecting) continue;
						near.add((e.target as HTMLElement).dataset.nearId!);
						io!.unobserve(e.target);
					}
				},
				{ root, rootMargin: '100% 0px' }
			);
			observers.set(root, io);
		}
		return io;
	}

	/**
	 * Marks the tile as near once it comes within a screen of view. The page itself is always watched
	 * as well, so tiles still load when the layout changes (for example, narrowing to phone width).
	 */
	function whenNear(id: string): Attachment<HTMLElement> {
		return (node) => {
			if (near.has(id)) return;
			node.dataset.nearId = id;
			const watching = [...new Set([observer(null), observer(scroller(node))])];
			for (const io of watching) io.observe(node);
			return () => watching.forEach((io) => io.unobserve(node));
		};
	}

	/** Left, middle and modified clicks all open the full image, read only now. */
	function open(e: MouseEvent, item: LibraryItem) {
		if (e.type === 'auxclick' && e.button !== 1) return;
		e.preventDefault();
		openImage(item.files[0], item.sha256?.[0]).catch(() => {});
	}

	const settings = (item: LibraryItem) => [item.settings.aspect_ratio, item.settings.resolution].filter(Boolean).join(', ') || 'defaults';
</script>

{#snippet actions(item: LibraryItem, name: string)}
	{@const damaged = isDamaged(item.files[0])}
	<div class="actions">
		{#if onrefine}
			<button class="btn small accent" type="button" disabled={busy || damaged} onclick={() => onrefine(item)} aria-label={`Refine ${name}`}>Refine</button>
		{/if}
		{#if onreuse}
			<button class="btn small" type="button" disabled={busy || damaged} onclick={() => onreuse(item)} aria-label={`Reuse the idea, references and settings of ${name}`}>Reuse</button>
		{/if}
		{#if onhistory && item.seriesSize > 1}
			<button class="btn small" type="button" onclick={() => onhistory(item)} aria-label={`Version history of ${name}`}>History</button>
		{/if}
		{#if onrestore}
			<button class="btn small accent" type="button" disabled={busy} onclick={() => onrestore(item)} aria-label={`Restore ${name} to the Library`}>Restore</button>
		{/if}
		{#if ondelete}
			<button class="btn small danger end" type="button" disabled={busy} onclick={() => ondelete(item)} aria-label={`Delete ${name}`}>Delete</button>
		{/if}
		{#if ondeleteforever}
			<button class="btn small danger end" type="button" disabled={busy} onclick={() => ondeleteforever(item)} aria-label={`Delete ${name} forever`}>Delete forever</button>
		{/if}
	</div>
{/snippet}

{#snippet thumb(item: LibraryItem)}
	{@const url = near.has(item.id) ? thumbUrl(item.files[0], item.sha256?.[0]) : undefined}
	{#if isDamaged(item.files[0])}
		<div class="img-link damaged" role="img" aria-label={`${item.title ? `"${item.title}"` : 'This result'}: image damaged or incomplete`}>
			<p aria-hidden="true">{layout === 'list' ? 'Damaged' : 'This image is damaged or incomplete'}</p>
		</div>
	{:else}
		<a
			class="img-link"
			href={knownUrl(item.files[0]) ?? url ?? '#'}
			target="_blank"
			rel="noopener"
			onclick={(e) => open(e, item)}
			onauxclick={(e) => open(e, item)}
			{@attach whenNear(item.id)}
		>
			{#if url}
				<img src={url} alt={item.prompt} />
			{:else}
				<span class="placeholder" role="img" aria-label={item.prompt}></span>
			{/if}
			<span class="visually-hidden">(opens full size in a new tab)</span>
			{#if item.seriesSize > 1 && layout === 'grid'}
				<span class="badge mono" aria-hidden="true">#{item.seq} of {item.seriesSize}</span>
			{/if}
		</a>
	{/if}
{/snippet}

<ul class={layout} class:large>
	{#each items as item (item.id)}
		{@const label = item.title ? `"${item.title}"` : `the result from ${when(item.createdAt)}`}
		{@const name = item.seriesSize > 1 ? `${label}, version ${item.seq} of ${item.seriesSize}` : label}
		{@const dateLine = item.trashedAt ? `Deleted ${when(item.trashedAt)}` : when(item.createdAt)}
		<li class="item">
			{@render thumb(item)}
			<div class="info">
				{#if item.title}<p class="title">{item.title}</p>{/if}
				{#if workspaceNames && item.workspace}<p class="ws-name">In {workspaceNames.get(item.workspace) ?? 'Default'}</p>{/if}
				<p class="model mono">{item.model.split('/').pop()}</p>
				<p class="row">
					<span class="mono">{settings(item)}</span>
					<span class="mono cost">{item.costUsd === null ? 'n/a' : formatUsd(item.costUsd)}</span>
				</p>
				<p class="when">
					{dateLine}{#if item.parentSeq}<span>, refined from #{item.parentSeq}</span>{/if}{#if layout === 'list' && item.seriesSize > 1}<span>, #{item.seq} of {item.seriesSize}</span>{/if}
				</p>
			</div>
			{@render actions(item, name)}
		</li>
	{/each}
</ul>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	p {
		margin: 0;
	}

	/* Grid: tiles */
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
		gap: var(--s-3);
	}
	.grid.large {
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: var(--s-4);
	}
	.grid .item {
		display: grid;
		gap: var(--s-2);
		align-content: start;
		padding: var(--s-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		min-width: 0;
	}

	/* List: rows */
	.list {
		display: grid;
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		overflow: hidden;
	}
	.list .item {
		display: grid;
		grid-template-columns: 4rem minmax(0, 1fr) auto;
		gap: var(--s-4);
		align-items: center;
		padding: var(--s-2) var(--s-3);
		background: var(--surface);
		min-width: 0;
	}
	.list .item + .item {
		border-top: 1px solid var(--grid);
	}
	/* Columns: title over model | settings and cost | date */
	.list .info {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1.4fr);
		gap: 2px var(--s-4);
		align-items: baseline;
	}
	.list .title {
		grid-area: 1 / 1;
	}
	.list .model {
		grid-area: 2 / 1;
	}
	.list .info:not(:has(.title)) .model {
		grid-area: 1 / 1;
	}
	.list .row {
		grid-area: 1 / 2;
		justify-content: flex-start;
		gap: var(--s-3);
	}
	.list .when {
		grid-area: 1 / 3;
	}
	@media (max-width: 60rem) {
		.list .item {
			grid-template-columns: 3.5rem minmax(0, 1fr);
		}
		.list .info {
			grid-template-columns: minmax(0, 1fr);
		}
		.list .info > * {
			grid-area: auto !important;
		}
		.list .actions {
			grid-column: 2;
		}
	}

	/* Shared pieces */
	.img-link {
		position: relative;
		display: block;
		width: 100%;
		border-radius: var(--r-thumb);
	}
	.img-link img,
	.placeholder {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	.damaged {
		display: grid;
		place-items: center;
		aspect-ratio: 1;
		padding: var(--s-2);
		background: var(--surface-2);
		border: 1px dashed var(--danger);
		text-align: center;
	}
	.damaged p {
		font-size: var(--step--2);
		color: var(--text);
	}
	.list .damaged {
		padding: 0;
	}
	.list .damaged p {
		font-size: 0.625rem;
		overflow-wrap: anywhere;
	}
	.badge {
		position: absolute;
		top: var(--s-2);
		left: var(--s-2);
		padding: 2px 6px;
		font-size: var(--step--2);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 4px;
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
	}
	.ws-name {
		font-size: var(--step--2);
		color: var(--text-2);
	}
	.model {
		font-size: var(--step--1);
		color: var(--text-2);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.info:not(:has(.title)) .model {
		color: var(--text);
		font-weight: 500;
	}
	.row {
		display: flex;
		justify-content: space-between;
		gap: var(--s-2);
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
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	.accent {
		color: var(--accent);
		border-color: var(--accent);
	}
	.grid .end {
		margin-left: auto;
	}
</style>
