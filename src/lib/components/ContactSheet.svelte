<script lang="ts">
	import { formatUsd } from '../client/api';
	import type { LibraryItem } from '../types';

	interface Props {
		items: LibraryItem[];
		busy: boolean;
		onreuse: (item: LibraryItem) => void;
	}

	let { items, busy, onreuse }: Props = $props();

	function caption(item: LibraryItem): string {
		const parts = [item.model.split('/').pop() ?? item.model];
		if (item.settings.resolution) parts.push(item.settings.resolution);
		if (item.settings.aspect_ratio) parts.push(item.settings.aspect_ratio);
		parts.push(item.costUsd === null ? 'cost not reported' : formatUsd(item.costUsd));
		return parts.join(', ');
	}

	function when(iso: string): string {
		return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	}
</script>

<section class="sheet" aria-labelledby="sheet-h">
	<h2 id="sheet-h">Contact sheet</h2>
	{#if items.length === 0}
		<p class="empty">Images you make appear here, newest first, with the settings and cost of each.</p>
	{:else}
		<ul class="frames">
			{#each items as item, i (item.createdAt + item.files[0])}
				{#each item.files as file, f (file)}
					<li class="frame">
						<a class="img-link" href={`/library/${file}`} target="_blank" rel="noopener">
							<img src={`/library/${file}`} alt={item.prompt} loading="lazy" />
							<span class="visually-hidden">(opens full size in a new tab)</span>
						</a>
						<span class="edge">{items.length - i}{item.files.length > 1 ? String.fromCharCode(65 + f) : 'A'}</span>
						<span class="cap">{caption(item)}</span>
						<span class="cap soft">{when(item.createdAt)}</span>
						{#if f === 0}
							<button class="reuse" type="button" disabled={busy} onclick={() => onreuse(item)}>
								Reuse<span class="visually-hidden"> the idea, references and settings from frame {items.length - i}</span>
							</button>
						{/if}
					</li>
				{/each}
			{/each}
		</ul>
	{/if}
</section>

<style>
	.sheet {
		background: var(--film);
		color: var(--film-ink);
		padding: var(--s-5);
		border-radius: var(--r-frame);
		display: grid;
		gap: var(--s-4);
	}
	.sheet :global(:focus-visible) {
		outline-color: var(--focus-film);
	}
	h2 {
		font-size: var(--step-3);
		font-weight: 700;
	}
	.empty {
		max-width: var(--measure);
	}
	.frames {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
		gap: var(--s-5) var(--s-4);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.frame {
		display: grid;
		gap: var(--s-1);
		align-content: start;
		min-width: 0;
	}
	.img-link {
		display: block;
		border-radius: var(--r-frame);
	}
	.img-link img {
		width: 100%;
		aspect-ratio: 3 / 2;
		object-fit: contain;
		background: #000;
	}
	.edge {
		color: var(--film-edge);
		font-weight: 700;
		font-size: var(--step--1);
		font-variant-numeric: tabular-nums;
	}
	.cap {
		font-size: var(--step--1);
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.soft {
		opacity: 0.85;
	}
	.reuse {
		justify-self: start;
		min-height: var(--target-min);
		padding: 0 var(--s-3);
		font: 600 var(--step--1) / 1 var(--font-ui);
		color: var(--film-ink);
		background: transparent;
		border: 1px solid var(--film-ink);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.reuse:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
