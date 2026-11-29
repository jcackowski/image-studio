<script lang="ts">
	import { costLabel, formatDateTime, settingsLabel, shortModel } from '#lib/client/format.ts';
	import { isDamaged, knownUrl, openImage, thumbUrl } from '#lib/client/library-image.ts';
	import { nearTracker } from '#lib/client/near.svelte.ts';
	import { resultAlt } from '#lib/prompt.ts';
	import type { OutputSidecar } from '#lib/types.ts';

	/**
	 * Results as a grid of tiles or a list of rows, for the Trash and All trash: each passes only the actions it offers.
	 */
	interface Props {
		items: OutputSidecar[];
		busy: boolean;
		layout?: 'grid' | 'list';
		/** Wider tiles. */
		large?: boolean;
		onrestore?: (item: OutputSidecar) => void;
		ondeleteforever?: (item: OutputSidecar) => void;
		/** In All trash: workspace names by id, to show which workspace each result belongs to. */
		workspaceNames?: Map<string, string>;
	}

	let {
		items,
		busy,
		layout = 'grid',
		large = false,
		onrestore,
		ondeleteforever,
		workspaceNames
	}: Props = $props();

	const { near, whenNear } = nearTracker();

	/** Left, middle and modified clicks all open the full image, read only now. */
	function open(e: MouseEvent, item: OutputSidecar) {
		if (e.type === 'auxclick' && e.button !== 1) return;
		e.preventDefault();
		openImage(item.files[0], item.sha256[0]).catch(() => {});
	}
</script>

{#snippet actions(item: OutputSidecar, name: string)}
	<div class="actions">
		{#if onrestore}
			<button class="btn small accent" type="button" disabled={busy} onclick={() => onrestore(item)} aria-label={`Restore ${name} to the Library`}>Restore</button>
		{/if}
		{#if ondeleteforever}
			<button class="btn small danger end" type="button" disabled={busy} onclick={() => ondeleteforever(item)} aria-label={`Delete ${name} forever`}>Delete forever</button>
		{/if}
	</div>
{/snippet}

{#snippet thumb(item: OutputSidecar)}
	{@const url = near.has(item.id) ? thumbUrl(item.files[0], item.sha256[0]) : undefined}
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
				<img src={url} alt={resultAlt(item)} />
			{:else}
				<span class="placeholder" role="img" aria-label={resultAlt(item)}></span>
			{/if}
			<span class="visually-hidden">(opens full size in a new tab)</span>
		</a>
	{/if}
{/snippet}

<ul class={[layout, { large }]}>
	{#each items as item (item.id)}
		{@const name = item.title ? `"${item.title}"` : `the result from ${formatDateTime(item.createdAt)}`}
		{@const dateLine = item.trashedAt ? `Deleted ${formatDateTime(item.trashedAt)}` : formatDateTime(item.createdAt)}
		<li class="item">
			{@render thumb(item)}
			<div class="info">
				{#if item.title}<p class="title">{item.title}</p>{/if}
				{#if workspaceNames && item.workspace}<p class="ws-name">In {workspaceNames.get(item.workspace) ?? 'Default'}</p>{/if}
				{#if item.imported}
					<p class="model mono" title={item.imported.name}>Imported</p>
				{:else}
					<p class="model mono">{shortModel(item.model)}</p>
					<p class="row">
						<span class="mono">{settingsLabel(item.settings)}</span>
						<span class="mono cost">{costLabel(item.costUsd)}</span>
					</p>
				{/if}
				<p class="when">
					{dateLine}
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
