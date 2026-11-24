<script lang="ts">
	import { readCollapsed, writeCollapsed } from '../client/collapse';
	import { RESULT_DRAG_TYPE } from '../client/drag';
	import { libUrl } from '../client/library-image';
	import Icon from './Icon.svelte';
	import IconButton from './IconButton.svelte';
	import type { ClientRef } from '../types';

	interface Props {
		/** The session's board: only images the person added, in the order they were added. */
		refs: ClientRef[];
		maxRefs: number;
		sourceFiles: { name: string; path: string }[];
		/** The workspace's source folder, library-relative. */
		sourceDir: string;
		/** Name of the library folder, shown with the source folder's path. */
		folderName: string;
		busy: boolean;
		onfiles: (files: File[]) => void;
		onsource: (name: string) => void;
		/** A Refinement history image dropped on the drop area, by its uid. */
		onresult: (key: string) => void;
		onremove: (index: number) => void;
	}

	let { refs, maxRefs, sourceFiles, sourceDir, folderName, busy, onfiles, onsource, onresult, onremove }: Props = $props();

	const sourcePath = $derived(`${folderName}/${sourceDir}`);

	const REFS_KEY = 'references-collapsed';
	let refsHidden = $state(readCollapsed(REFS_KEY));
	function toggleRefs() {
		refsHidden = !refsHidden;
		writeCollapsed(REFS_KEY, refsHidden);
	}

	let fileInput: HTMLInputElement;
	let zone = $state<HTMLElement>();
	let dragging = $state(false);

	const takes = (e: DragEvent) => {
		const types = e.dataTransfer?.types ?? [];
		return types.includes('Files') || types.includes(RESULT_DRAG_TYPE);
	};

	function pick(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		if (input.files?.length) onfiles([...input.files]);
		input.value = '';
	}

	function over(e: DragEvent) {
		if (busy || !takes(e)) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
		dragging = true;
	}

	function drop(e: DragEvent) {
		if (busy || !takes(e)) return;
		e.preventDefault();
		dragging = false;
		const key = e.dataTransfer?.getData(RESULT_DRAG_TYPE);
		if (key) {
			onresult(key);
			return;
		}
		const files = [...(e.dataTransfer?.files ?? [])];
		if (files.length) onfiles(files);
	}

	/** A file dropped anywhere else on the page would replace the app with it; refuse it instead. */
	function guard(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files') || zone?.contains(e.target as Node)) return;
		e.preventDefault();
		if (e.type === 'dragover') e.dataTransfer.dropEffect = 'none';
	}
</script>

<svelte:window ondragover={guard} ondrop={guard} />

<section class="panel refs" aria-labelledby="refs-h">
	<div class="panel-head">
		<h2 id="refs-h" class="panel-title titled"><Icon name="studio" size={16} />References <span class="hint mono">{refs.length}/{maxRefs}</span></h2>
		<IconButton icon={refsHidden ? 'down' : 'up'} label={refsHidden ? 'Show References' : 'Hide References'} expanded={!refsHidden} controls="refs-body" onclick={toggleRefs} />
		<input bind:this={fileInput} class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple tabindex="-1" aria-hidden="true" onchange={pick} />
	</div>

	<div class="collapsible refs-body" id="refs-body" hidden={refsHidden}>
		{#if refs.length > maxRefs}
			<p class="hint">This model takes {maxRefs}; references past that are left out.</p>
		{/if}

		<ul class="grid">
			{#each refs as ref, i (ref.id)}
				<li class="tile">
					<img class="thumb" src={ref.preview || libUrl(ref.path)} alt={ref.label} />
					<div class="meta">
						<span class="role">{ref.label}</span>
						<IconButton icon="close" label="Remove" detail={ref.label} tone="danger" disabled={busy} onclick={() => onremove(i)} />
					</div>
				</li>
			{/each}
			<li class="drop">
				<button
					type="button"
					class="drop-btn"
					class:dragging
					bind:this={zone}
					disabled={busy}
					onclick={() => fileInput.click()}
					ondragenter={over}
					ondragover={over}
					ondragleave={(e) => {
						if (!zone?.contains(e.relatedTarget as Node)) dragging = false;
					}}
					ondrop={drop}
				>
					<Icon name="plus" />
					<span>Add, paste or drop images</span>
				</button>
			</li>
		</ul>

		<div class="source">
			<div class="source-head">
				<h3 class="panel-title">Source folder</h3>
				<p class="hint source-path"><Icon name="folder" size={14} /><code class="mono">{sourcePath}</code></p>
			</div>
			{#if sourceFiles.length === 0}
				<p class="hint">Nothing here yet. Put artwork in this folder and it will be listed here.</p>
			{:else}
				<ul class="grid">
					{#each sourceFiles as file (file.path)}
						<li>
							<button class="pick" type="button" disabled={busy} onclick={() => onsource(file.name)}>
								<img src={libUrl(file.path)} alt="" loading="lazy" />
								<span>Add {file.name}</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</div>
</section>

<style>
	.refs-body {
		display: grid;
		gap: var(--s-3);
	}
	.panel-title .hint {
		margin-left: var(--s-1);
		font-weight: 400;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
		gap: var(--s-3);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.tile {
		display: grid;
		grid-template-rows: auto 1fr;
		gap: var(--s-2);
		padding: var(--s-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		min-width: 0;
	}
	.thumb {
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	.meta {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--s-2);
		min-width: 0;
	}
	.role {
		min-width: 0;
		padding-top: var(--s-1);
		font-size: var(--step--1);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.drop {
		display: grid;
		min-height: 9.5rem;
	}
	.drop-btn {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: var(--s-2);
		padding: var(--s-3);
		font: 500 var(--step--1) / 1.4 var(--font-ui);
		color: var(--text-2);
		text-align: center;
		background: transparent;
		border: 1px dashed var(--control);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.drop-btn:hover:not(:disabled),
	.drop-btn.dragging {
		color: var(--text);
		border-color: var(--accent);
	}
	.drop-btn.dragging {
		border-style: solid;
		border-width: 2px;
		background: var(--accent-soft);
	}
	.drop-btn:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.source {
		display: grid;
		gap: var(--s-3);
		padding-top: var(--s-3);
		border-top: 1px solid var(--grid);
	}
	.source-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--s-1) var(--s-3);
		min-width: 0;
	}
	.source-path {
		display: flex;
		align-items: center;
		gap: var(--s-1);
		margin: 0;
		min-width: 0;
	}
	.source-path code {
		overflow-wrap: anywhere;
	}
	.source-path :global(svg) {
		flex: none;
	}
	.pick {
		width: 100%;
		display: grid;
		gap: var(--s-1);
		padding: var(--s-2);
		font: inherit;
		font-size: var(--step--2);
		color: var(--text);
		text-align: left;
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.pick:hover:not(:disabled) {
		border-color: var(--accent);
	}
	.pick img {
		aspect-ratio: 1;
		width: 100%;
		object-fit: cover;
		border-radius: var(--r-thumb);
	}
</style>
