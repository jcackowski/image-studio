<script lang="ts">
	import { formatUsd } from '../client/api';
	import { isDamaged, libUrl } from '../client/library-image';
	import type { LibraryItem } from '../types';

	interface Props {
		/** Every result in the series, any order. */
		series: LibraryItem[];
		/** The result the dialog was opened from. */
		current: string;
		busy: boolean;
		onrefine: (item: LibraryItem) => void;
		onclose: () => void;
	}

	let { series, current, busy, onrefine, onclose }: Props = $props();

	let dialog: HTMLDialogElement;
	const ordered = $derived([...series].sort((a, b) => a.seq - b.seq));

	$effect(() => {
		dialog.showModal();
	});

	function when(iso: string): string {
		return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	}
</script>

<dialog bind:this={dialog} aria-labelledby="hist-h" onclose={onclose}>
	<div class="head">
		<h2 id="hist-h">Version history</h2>
		<button class="btn small" type="button" onclick={() => dialog.close()}>Close</button>
	</div>
	<p class="hint">
		{ordered.length} versions, oldest first, <span class="mono">{formatUsd(ordered[0]?.seriesCost ?? 0)}</span> in total{#if ordered[0]?.seriesTokens}
			(<span class="mono">{ordered[0].seriesTokens.toLocaleString()}</span> tokens){/if}. Refine any of them to branch from that point.
	</p>
	<ol class="list">
		{#each ordered as item (item.id)}
			<li class="row" class:current={item.id === current} aria-current={item.id === current ? 'true' : undefined}>
				<a class="thumb" href={libUrl(item.files[0], item.sha256?.[0])} target="_blank" rel="noopener">
					<img src={libUrl(item.files[0], item.sha256?.[0])} alt={item.prompt} loading="lazy" />
					<span class="visually-hidden">(opens full size in a new tab)</span>
				</a>
				<div class="info">
					<p class="title">
						<span class="mono">#{item.seq}</span>
						{#if item.parentSeq}<span class="hint">refined from #{item.parentSeq}</span>{:else}<span class="hint">first version</span>{/if}
					</p>
					{#if item.title}<p class="item-title">{item.title}</p>{/if}
					<p class="prompt">{item.prompt}</p>
					<p class="hint mono">
						{item.model.split('/').pop()}, {[item.settings.aspect_ratio, item.settings.resolution].filter(Boolean).join(', ')}, {item.costUsd === null ? 'n/a' : formatUsd(item.costUsd)}, {when(item.createdAt)}
					</p>
				</div>
				<button class="btn small" type="button" disabled={busy || isDamaged(item.files[0])} onclick={() => { dialog.close(); onrefine(item); }} aria-label={`Refine version ${item.seq}`}>
					Refine
				</button>
			</li>
		{/each}
	</ol>
</dialog>

<style>
	dialog {
		width: min(44rem, calc(100vw - 2rem));
		max-height: calc(100vh - 2rem);
		padding: var(--s-5);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
	}
	dialog::backdrop {
		background: rgb(5 10 20 / 0.55);
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--s-3);
		margin-bottom: var(--s-2);
	}
	h2 {
		font-size: var(--step-1);
	}
	.list {
		list-style: none;
		margin: var(--s-4) 0 0;
		padding: 0;
		display: grid;
		gap: var(--s-2);
	}
	.row {
		display: grid;
		grid-template-columns: 5.5rem minmax(0, 1fr) auto;
		gap: var(--s-3);
		align-items: start;
		padding: var(--s-2);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.row.current {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.thumb img {
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	.info {
		display: grid;
		gap: var(--s-1);
		min-width: 0;
	}
	.title {
		display: flex;
		gap: var(--s-2);
		align-items: baseline;
		font-weight: 600;
	}
	.item-title {
		font-weight: 600;
	}
	.prompt {
		font-size: var(--step--1);
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	@media (max-width: 36rem) {
		.row {
			grid-template-columns: 4rem minmax(0, 1fr);
		}
		.row .btn {
			grid-column: 2;
			justify-self: start;
		}
	}
</style>
