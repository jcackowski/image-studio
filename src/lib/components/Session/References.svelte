<script lang="ts">
	import { tick } from 'svelte';
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import { RESULT_DRAG_TYPE } from '#lib/client/drag.ts';
	import { libUrl, thumbUrl } from '#lib/client/library-image.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import type { ClientRef, RefRole } from '#lib/types.ts';
	import RolePicker from './RolePicker.svelte';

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
		onrename: (index: number) => void;
		onremove: (index: number) => void;
		onrole: (index: number, role: RefRole) => void;
		/** Each reference the next message sends, by id, with its "Image N" number in the request. */
		badges: Record<string, number>;
		/** Ids of references the next message leaves out because they are past the model's limit. */
		dropped: string[];
		/** Ids of references switched off: the session keeps them, but messages don't send them. */
		off: string[];
		/** Switches a reference on or off for the messages that follow. */
		ontoggle: (id: string) => void;
		/** In a sheet (phones): no panel of its own, no heading and no Hide, since the sheet has them. */
		inSheet?: boolean;
	}

	let { refs, maxRefs, sourceFiles, sourceDir, folderName, busy, onfiles, onsource, onresult, onrename, onremove, onrole, badges, dropped, off, ontoggle, inSheet = false }: Props = $props();

	const sourcePath = $derived(`${folderName}/${sourceDir}`);

	const section = new Collapsible('references-collapsed');
	const uid = $props.id();

	/** Shows the board: opens it if it is hidden, scrolls to it and moves focus to its heading (the message box's shortcut). */
	export async function reveal() {
		if (section.hidden) section.toggle();
		await tick();
		const heading = document.getElementById(`${uid}-h`);
		heading?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
		heading?.focus({ preventScroll: true });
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
</script>


<section class={['refs', { panel: !inSheet }]} aria-labelledby={inSheet ? undefined : `${uid}-h`} aria-label={inSheet ? 'References' : undefined}>
	<input bind:this={fileInput} class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple tabindex="-1" aria-hidden="true" onchange={pick} />
	{#if !inSheet}
		<div class="panel-head">
			<h2 id="{uid}-h" class="panel-title titled" tabindex="-1"><Icon name="studio" size={16} />References <span class="hint mono">{refs.length}/{maxRefs}</span></h2>
			<IconButton icon={section.hidden ? 'down' : 'up'} label={section.hidden ? 'Show References' : 'Hide References'} expanded={!section.hidden} controls="{uid}-body" onclick={() => section.toggle()} />
		</div>
	{/if}

	<div class="collapsible refs-body" id="{uid}-body" hidden={!inSheet && section.hidden}>
		{#if refs.length > maxRefs}
			<p class="hint">This model takes {maxRefs}; references past that are left out.</p>
		{/if}

		<ul class="grid">
			{#each refs as ref, i (ref.id)}
				{@const sent = !off.includes(ref.id)}
				<li class={['tile', { unsent: !sent }]}>
					<div class="pic">
						<img class="thumb" src={ref.preview || thumbUrl(ref.path, ref.id)} alt={ref.label} />
						{#if !sent}
							<span class="badge off">Not sent</span>
						{:else if badges[ref.id]}
							<span class="badge">Image {badges[ref.id]}</span>
						{:else if dropped.includes(ref.id)}
							<span class="badge off">Not sent: over the limit</span>
						{/if}
						<label class="send">
							<input type="checkbox" checked={sent} disabled={busy} onchange={() => ontoggle(ref.id)} />Send<span class="visually-hidden"> {ref.label} with messages</span>
						</label>
					</div>
					<div class="meta">
						<span class="role">{ref.label}</span>
						<RolePicker role={ref.role} label={ref.label} disabled={busy} onchange={(role) => onrole(i, role)} />
						<span class="tools">
							<IconButton icon="edit" label="Rename" detail={ref.label} disabled={busy} onclick={() => onrename(i)} />
							<IconButton icon="close" label="Remove" detail={ref.label} tone="danger" disabled={busy} onclick={() => onremove(i)} />
						</span>
					</div>
				</li>
			{/each}
			<li class="drop">
				<button
					type="button"
					class={['drop-btn', { dragging }]}
					data-drop-zone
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
	/* The label above its buttons; the buttons sit at the tile's foot so they line up across tiles. */
	.pic {
		position: relative;
		min-width: 0;
	}
	/* The reference's number in the next request, over the thumbnail's corner. */
	/* Send sits on the image's top right, across from its number. */
	.send {
		position: absolute;
		top: var(--s-1);
		right: var(--s-1);
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		min-height: var(--target-min);
		padding: 0 var(--s-2);
		font: 500 var(--step--2) / 1 var(--font-ui);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 999px;
		cursor: pointer;
	}
	.send:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.send input {
		margin: 0;
	}
	/* Switched off: the picture dims, the card stays in full so it can be switched back on. */
	.unsent .thumb {
		opacity: 0.45;
	}
	.panel-title:focus {
		outline: none;
	}
	.badge {
		position: absolute;
		top: var(--s-1);
		left: var(--s-1);
		padding: 2px var(--s-1);
		font: 600 var(--step--2) / 1.2 var(--font-mono);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
	.badge.off {
		font-family: var(--font-ui);
		font-weight: 500;
	}
	.meta {
		display: grid;
		grid-template-rows: 1fr auto;
		gap: var(--s-2);
		min-width: 0;
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	.role {
		min-width: 0;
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
