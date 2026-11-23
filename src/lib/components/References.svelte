<script lang="ts">
	import { libUrl } from '../client/library-image';
	import Icon from './Icon.svelte';
	import type { ClientRef, DraftReference, RefRole } from '../types';

	interface Props {
		refs: ClientRef[];
		roles: Map<string, DraftReference>;
		maxRefs: number;
		sourceFiles: { name: string; path: string }[];
		/** The workspace's source folder, library-relative. */
		sourceDir: string;
		busy: boolean;
		onfiles: (files: File[]) => void;
		onsource: (name: string) => void;
		onmove: (index: number, by: -1 | 1) => void;
		onremove: (index: number) => void;
		onopensource: () => void;
	}

	let { refs, roles, maxRefs, sourceFiles, sourceDir, busy, onfiles, onsource, onmove, onremove, onopensource }: Props = $props();

	const ROLE_NAME: Record<RefRole, string> = {
		'edit-target': 'Image to edit',
		subject: 'Subject',
		style: 'Style',
		composition: 'Composition',
		other: 'Reference'
	};

	let fileInput: HTMLInputElement;
	let dragging = $state(false);
	let sourceOpen = $state(false);

	function pick(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		if (input.files?.length) onfiles([...input.files]);
		input.value = '';
	}

	function drop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		const files = [...(e.dataTransfer?.files ?? [])];
		if (files.length) onfiles(files);
	}

	function toggleSource() {
		sourceOpen = !sourceOpen;
		if (sourceOpen) onopensource();
	}
</script>

<section
	class="panel refs"
	class:dragging
	aria-labelledby="refs-h"
	ondragover={(e) => {
		e.preventDefault();
		dragging = true;
	}}
	ondragleave={(e) => {
		if (e.currentTarget === e.target) dragging = false;
	}}
	ondrop={drop}
>
	<div class="panel-head">
		<h2 id="refs-h" class="panel-title">References <span class="hint mono">{refs.length}/{maxRefs}</span></h2>
		<div class="actions">
			<button class="btn small" type="button" disabled={busy} onclick={() => fileInput.click()}><Icon name="plus" size={14} />Add images</button>
			<button class="btn small" type="button" disabled={busy} aria-expanded={sourceOpen} aria-controls="source-panel" onclick={toggleSource}>
				<Icon name="folder" size={14} />Source folder
			</button>
			<input bind:this={fileInput} class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple tabindex="-1" aria-hidden="true" onchange={pick} />
		</div>
	</div>

	{#if refs.length > maxRefs}
		<p class="hint">This model uses the first {maxRefs} by role; the rest are left out.</p>
	{/if}

	<ul class="grid">
		{#each refs as ref, i (ref.id)}
			{@const role = roles.get(ref.id)}
			<li class="tile">
				<img class="thumb" src={ref.preview || libUrl(ref.path)} alt={role?.note || ref.label} />
				<div class="meta">
					<span class="role">{role ? ROLE_NAME[role.role] : `Image ${i + 1}`}</span>
					{#if role?.note}<span class="note">{role.note}</span>{/if}
				</div>
				<div class="tile-actions">
					<button class="btn small icon" type="button" disabled={busy || i === 0} onclick={() => onmove(i, -1)} aria-label={`Move image ${i + 1} earlier`}><Icon name="left" size={14} /></button>
					<button class="btn small icon" type="button" disabled={busy || i === refs.length - 1} onclick={() => onmove(i, 1)} aria-label={`Move image ${i + 1} later`}><Icon name="right" size={14} /></button>
					<button class="btn small icon" type="button" disabled={busy} onclick={() => onremove(i)} aria-label={`Remove image ${i + 1}`}><Icon name="close" size={14} /></button>
				</div>
			</li>
		{/each}
		<li class="drop">
			<button type="button" class="drop-btn" disabled={busy} onclick={() => fileInput.click()}>
				<Icon name="plus" />
				<span>Add, paste or drop images</span>
			</button>
		</li>
	</ul>

	{#if sourceOpen}
		<div id="source-panel" class="source">
			<h3 class="panel-title">Source folder</h3>
			{#if sourceFiles.length === 0}
				<p class="hint">Nothing here yet. Put artwork in the <code class="mono">{sourceDir}</code> folder inside your library folder and it will be listed.</p>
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
	{/if}
</section>

<style>
	.dragging {
		outline: 2px dashed var(--accent);
		outline-offset: -6px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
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
		grid-template-rows: auto 1fr auto;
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
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.role {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.note {
		font-size: var(--step--2);
		color: var(--text-2);
		line-height: 1.4;
	}
	.tile-actions {
		display: flex;
		gap: var(--s-1);
	}
	.icon {
		width: 28px;
		padding: 0;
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
	.drop-btn:hover:not(:disabled) {
		color: var(--text);
		border-color: var(--accent);
	}
	.source {
		display: grid;
		gap: var(--s-3);
		padding-top: var(--s-3);
		border-top: 1px solid var(--grid);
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
