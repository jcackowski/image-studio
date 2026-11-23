<script lang="ts">
	import { formatUsd } from '../client/api';
	import type { LibraryItem } from '../types';

	interface Props {
		items: LibraryItem[];
		busy: boolean;
		onreuse: (item: LibraryItem) => void;
		/** Wider tiles in the Library view. */
		large?: boolean;
	}

	let { items, busy, onreuse, large = false }: Props = $props();

	function when(iso: string): string {
		return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	}
</script>

<ul class="grid" class:large>
	{#each items as item (item.createdAt + item.files[0])}
		{#each item.files as file, f (file)}
			<li class="tile">
				<a class="img-link" href={`/library/${file}`} target="_blank" rel="noopener">
					<img src={`/library/${file}`} alt={item.prompt} loading="lazy" />
					<span class="visually-hidden">(opens full size in a new tab)</span>
				</a>
				<dl class="meta">
					<dt class="visually-hidden">Model</dt>
					<dd class="model mono">{item.model.split('/').pop()}</dd>
					<dt class="visually-hidden">Settings and cost</dt>
					<dd class="row">
						<span class="mono">{[item.settings.aspect_ratio, item.settings.resolution].filter(Boolean).join(', ') || 'defaults'}</span>
						<span class="mono cost">{item.costUsd === null ? 'n/a' : formatUsd(item.costUsd)}</span>
					</dd>
					<dt class="visually-hidden">Made</dt>
					<dd class="when">{when(item.createdAt)}</dd>
				</dl>
				{#if f === 0}
					<button class="btn small" type="button" disabled={busy} onclick={() => onreuse(item)}>
						Reuse<span class="visually-hidden"> the idea, references and settings from {when(item.createdAt)}</span>
					</button>
				{/if}
			</li>
		{/each}
	{/each}
</ul>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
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
		justify-items: start;
		padding: var(--s-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		min-width: 0;
	}
	.img-link {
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
	.meta {
		display: grid;
		gap: 2px;
		margin: 0;
		width: 100%;
		min-width: 0;
	}
	.meta dd {
		margin: 0;
		min-width: 0;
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
</style>
