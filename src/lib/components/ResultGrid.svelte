<script lang="ts">
	import { formatUsd } from '../client/api';
	import type { LibraryItem } from '../types';

	interface Props {
		items: LibraryItem[];
		busy: boolean;
		onrefine: (item: LibraryItem) => void;
		onreuse: (item: LibraryItem) => void;
		onhistory: (item: LibraryItem) => void;
		/** Only the Library passes this; Delete is not offered elsewhere. */
		ondelete?: (item: LibraryItem) => void;
		/** Wider tiles in the Library view. */
		large?: boolean;
	}

	let { items, busy, onrefine, onreuse, onhistory, ondelete, large = false }: Props = $props();

	function when(iso: string): string {
		return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	}
</script>

<ul class="grid" class:large>
	{#each items as item (item.id)}
		{@const label = item.title ? `"${item.title}"` : `the result from ${when(item.createdAt)}`}
		{@const name = item.seriesSize > 1 ? `${label}, version ${item.seq} of ${item.seriesSize}` : label}
		<li class="tile">
			<a class="img-link" href={`/library/${item.files[0]}`} target="_blank" rel="noopener">
				<img src={`/library/${item.files[0]}`} alt={item.prompt} loading="lazy" />
				<span class="visually-hidden">(opens full size in a new tab)</span>
				{#if item.seriesSize > 1}
					<span class="badge mono" aria-hidden="true">#{item.seq} of {item.seriesSize}</span>
				{/if}
			</a>
			<dl class="meta">
				{#if item.title}
					<dt class="visually-hidden">Title</dt>
					<dd class="title">{item.title}</dd>
				{/if}
				<dt class="visually-hidden">Model</dt>
				<dd class="model mono">{item.model.split('/').pop()}</dd>
				<dt class="visually-hidden">Settings and cost</dt>
				<dd class="row">
					<span class="mono">{[item.settings.aspect_ratio, item.settings.resolution].filter(Boolean).join(', ') || 'defaults'}</span>
					<span class="mono cost">{item.costUsd === null ? 'n/a' : formatUsd(item.costUsd)}</span>
				</dd>
				<dt class="visually-hidden">Made</dt>
				<dd class="when">
					{when(item.createdAt)}{#if item.parentSeq}<span>, refined from #{item.parentSeq}</span>{/if}
				</dd>
			</dl>
			<div class="actions">
				<button class="btn small primary-ish" type="button" disabled={busy} onclick={() => onrefine(item)} aria-label={`Refine ${name}`}>
					Refine
				</button>
				<button class="btn small" type="button" disabled={busy} onclick={() => onreuse(item)} aria-label={`Reuse the idea, references and settings of ${name}`}>
					Reuse
				</button>
				{#if item.seriesSize > 1}
					<button class="btn small" type="button" onclick={() => onhistory(item)} aria-label={`Version history of ${name}`}>
						History
					</button>
				{/if}
				{#if ondelete}
					<button class="btn small danger" type="button" disabled={busy} onclick={() => ondelete(item)} aria-label={`Delete ${name}`}>
						Delete
					</button>
				{/if}
			</div>
		</li>
	{/each}
</ul>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
		gap: var(--s-3);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.large {
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: var(--s-4);
	}
	.tile {
		display: grid;
		gap: var(--s-2);
		align-content: start;
		padding: var(--s-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		min-width: 0;
	}
	.img-link {
		position: relative;
		display: block;
		width: 100%;
		border-radius: var(--r-thumb);
	}
	.img-link img {
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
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
	.meta {
		display: grid;
		gap: 2px;
		margin: 0;
		min-width: 0;
	}
	.meta dd {
		margin: 0;
		min-width: 0;
	}
	.title {
		font-size: var(--step--1);
		font-weight: 600;
		line-height: 1.35;
	}
	.title + dt + .model {
		font-weight: 400;
		color: var(--text-2);
	}
	.model {
		font-size: var(--step--1);
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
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
	.primary-ish {
		color: var(--accent);
		border-color: var(--accent);
	}
	.danger {
		margin-left: auto;
	}
</style>
