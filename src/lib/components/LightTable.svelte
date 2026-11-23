<script lang="ts">
	import type { ClientRef, DraftReference, RefRole } from '../types';

	interface Props {
		refs: ClientRef[];
		roles: Map<string, DraftReference>;
		maxRefs: number;
		sourceFiles: string[];
		busy: boolean;
		onfiles: (files: File[]) => void;
		onsource: (name: string) => void;
		onmove: (index: number, by: -1 | 1) => void;
		onremove: (index: number) => void;
		onopensource: () => void;
	}

	let { refs, roles, maxRefs, sourceFiles, busy, onfiles, onsource, onmove, onremove, onopensource }: Props = $props();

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
	class="lighttable"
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
	<div class="head">
		<h2 id="refs-h">References</h2>
		<span class="hint">{refs.length} added{refs.length > maxRefs ? `; this model uses ${maxRefs}` : ''}</span>
	</div>

	{#if refs.length === 0}
		<p class="empty">Add images the model should work from: a subject, a style to borrow, or a photo to edit. You can also paste or drop them here.</p>
	{:else}
		<ul class="slides">
			{#each refs as ref, i (ref.id)}
				{@const role = roles.get(ref.id)}
				<li class="slide">
					<img class="window" src={ref.preview} alt={role?.note || ref.label} />
					<span class="role">{role ? ROLE_NAME[role.role] : `Image ${i + 1}`}</span>
					{#if role?.note}<span class="note">{role.note}</span>{/if}
					<div class="slide-actions">
						<button class="mini" type="button" disabled={busy || i === 0} onclick={() => onmove(i, -1)} aria-label={`Move image ${i + 1} earlier`}>◀</button>
						<button class="mini" type="button" disabled={busy || i === refs.length - 1} onclick={() => onmove(i, 1)} aria-label={`Move image ${i + 1} later`}>▶</button>
						<button class="mini" type="button" disabled={busy} onclick={() => onremove(i)} aria-label={`Remove image ${i + 1}`}>Remove</button>
					</div>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="add-row">
		<button class="btn" type="button" disabled={busy} onclick={() => fileInput.click()}>Add images</button>
		<button class="btn" type="button" disabled={busy} aria-expanded={sourceOpen} aria-controls="source-panel" onclick={toggleSource}>
			From source folder
		</button>
		<input bind:this={fileInput} class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple tabindex="-1" aria-hidden="true" onchange={pick} />
	</div>

	{#if sourceOpen}
		<div id="source-panel" class="source">
			{#if sourceFiles.length === 0}
				<p class="hint">The source folder is empty. Put artwork in <code>library/source/</code> and it will be listed here.</p>
			{:else}
				<ul class="source-list">
					{#each sourceFiles as name (name)}
						<li>
							<button class="pick" type="button" disabled={busy} onclick={() => onsource(name)}>
								<img src={`/library/source/${encodeURIComponent(name)}`} alt="" loading="lazy" />
								<span>Add {name}</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
</section>

<style>
	.lighttable {
		background: radial-gradient(ellipse at 50% 40%, var(--table-glow), var(--table) 75%);
		border: 1px solid var(--line);
		border-radius: var(--r-control);
		padding: var(--s-5);
		display: grid;
		gap: var(--s-4);
	}
	.dragging {
		outline: 3px dashed var(--focus);
		outline-offset: -6px;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--s-3);
		flex-wrap: wrap;
	}
	h2 {
		font-size: var(--step-1);
		font-weight: 600;
	}
	.empty {
		color: var(--ink-soft);
		max-width: var(--measure);
	}
	.slides {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
		gap: var(--s-4);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.slide {
		background: var(--mount);
		border-radius: var(--r-mount);
		box-shadow: var(--shadow-mount);
		padding: var(--s-3) var(--s-3) var(--s-2);
		display: grid;
		gap: var(--s-2);
		align-content: start;
		min-width: 0;
	}
	.window {
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		background: var(--table);
		border-radius: var(--r-frame);
	}
	.role {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.note {
		font-size: var(--step--1);
		color: var(--ink-soft);
		line-height: 1.35;
	}
	.slide-actions,
	.add-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
	.slide-actions {
		gap: var(--s-1);
	}
	.source-list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
		gap: var(--s-3);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.pick {
		width: 100%;
		display: grid;
		gap: var(--s-1);
		padding: var(--s-2);
		font: inherit;
		font-size: var(--step--1);
		color: var(--ink);
		text-align: left;
		background: var(--mount);
		border: 1px solid var(--line);
		border-radius: var(--r-mount);
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.pick img {
		aspect-ratio: 1;
		width: 100%;
		object-fit: cover;
	}
</style>
