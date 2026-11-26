<script lang="ts">
	import { tick } from 'svelte';
	import { libUrl } from '#lib/client/library-image.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import RolePicker from '#lib/components/Session/RolePicker.svelte';
	import type { Ref } from '#lib/types.ts';

	/**
	 * A recipe's references, in the order they are sent: each with its label (Rename), role, a short note, Move up and
	 * Move down, and Remove. Files are added from the drop box (click, drop) or by paste anywhere in the editor;
	 * Pick from this workspace… adds history or source images.
	 */
	interface Props {
		refs: Ref[];
		/** Small previews of references added in this visit, by id. */
		previews: Record<string, string>;
		disabled: boolean;
		onfiles: (files: File[]) => void;
		/** Opens the picker for this workspace's history and source images. */
		onpick: () => void;
		/** Opens Rename for the reference at this place. */
		onrename: (index: number) => void;
	}

	let { refs = $bindable(), previews, disabled, onfiles, onpick, onrename }: Props = $props();

	const uid = $props.id();
	let fileInput = $state<HTMLInputElement>();
	let zone = $state<HTMLElement>();
	let dragging = $state(false);

	const takes = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;

	function over(e: DragEvent) {
		if (disabled || !takes(e)) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
		dragging = true;
	}

	function drop(e: DragEvent) {
		if (disabled || !takes(e)) return;
		e.preventDefault();
		dragging = false;
		const files = [...(e.dataTransfer?.files ?? [])];
		if (files.length) onfiles(files);
	}

	function pick(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		if (input.files?.length) onfiles([...input.files]);
		input.value = '';
	}

	/** Moves a reference one place; focus follows it, onto the same button or, at the end of the list, the other one. */
	async function move(i: number, by: -1 | 1) {
		const j = i + by;
		if (j < 0 || j >= refs.length) return;
		const id = refs[i].id;
		[refs[i], refs[j]] = [refs[j], refs[i]];
		await tick();
		const same = document.getElementById(`${uid}-${by < 0 ? 'up' : 'down'}-${id}`);
		const other = document.getElementById(`${uid}-${by < 0 ? 'down' : 'up'}-${id}`);
		const target = same?.querySelector('button:not(:disabled)') ?? other?.querySelector('button:not(:disabled)');
		(target as HTMLElement | null)?.focus();
	}

	async function remove(i: number) {
		refs.splice(i, 1);
		await tick();
		const next = refs[Math.min(i, refs.length - 1)];
		const target = next ? document.getElementById(`${uid}-note-${next.id}`) : zone;
		target?.focus();
	}
</script>

<div class="refs">
	{#if refs.length}
		<ol class="list">
			{#each refs as ref, i (ref.id)}
				<li class="item">
					<img class="thumb" src={previews[ref.id] || libUrl(ref.path)} alt={ref.label} />
					<div class="main">
						<div class="top">
							<p class="label"><span class="mono pos" aria-hidden="true">{i + 1}</span>{ref.label}</p>
							<span class="tools">
								<IconButton icon="edit" label="Rename" detail={ref.label} {disabled} onclick={() => onrename(i)} />
								<span id="{uid}-up-{ref.id}"><IconButton icon="up" label="Move up" detail={ref.label} disabled={disabled || i === 0} onclick={() => move(i, -1)} /></span>
								<span id="{uid}-down-{ref.id}"><IconButton icon="down" label="Move down" detail={ref.label} disabled={disabled || i === refs.length - 1} onclick={() => move(i, 1)} /></span>
								<IconButton icon="close" label="Remove" detail={ref.label} tone="danger" {disabled} onclick={() => remove(i)} />
							</span>
						</div>
						<div class="fields">
							<RolePicker role={ref.role} label={ref.label} {disabled} onchange={(role) => (refs[i].role = role)} />
							<label class="note">
								<span class="note-label">Note<span class="visually-hidden"> for {ref.label}</span></span>
								<input id="{uid}-note-{ref.id}" type="text" maxlength="80" bind:value={refs[i].note} {disabled} placeholder="What to take from it, in a few words" />
							</label>
						</div>
					</div>
				</li>
			{/each}
		</ol>
	{/if}

	<input bind:this={fileInput} class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple tabindex="-1" aria-hidden="true" onchange={pick} />
	<div class="add">
		<button
			type="button"
			class={['drop-btn', { dragging }]}
			data-drop-zone
			bind:this={zone}
			{disabled}
			onclick={() => fileInput?.click()}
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
		<button class="tile pick" type="button" {disabled} onclick={onpick}><Icon name="library" /><span>Pick from this workspace…</span></button>
	</div>
</div>

<style>
	/* Laid out by the space it gets (a side column, a phone), not by the window. */
	.refs {
		display: grid;
		gap: var(--s-3);
		container-type: inline-size;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--s-2);
	}
	.item {
		display: grid;
		grid-template-columns: 5rem minmax(0, 1fr);
		align-items: start;
		gap: var(--s-3);
		padding: var(--s-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.thumb {
		width: 5rem;
		aspect-ratio: 1;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	.main {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	/* The name, then its buttons in one row at the right. */
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-1) var(--s-2);
		min-width: 0;
	}
	.label {
		display: flex;
		align-items: baseline;
		gap: var(--s-2);
		min-width: 0;
		margin: 0;
		font-size: var(--step--1);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.pos {
		flex: none;
		font-size: var(--step--2);
		font-weight: 500;
		color: var(--text-2);
	}
	.tools {
		display: flex;
		gap: var(--s-1);
		margin-left: auto;
	}
	/* Role and Note share two columns, so both labels and both fields line up. */
	.fields {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: var(--s-2);
	}
	.fields :global(.role-picker),
	.note {
		display: contents;
	}
	.fields :global(.role-picker select) {
		width: 100%;
	}
	.note-label {
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text-2);
	}
	.note input {
		width: 100%;
		min-width: 0;
		min-height: 32px;
		padding: 0 var(--s-2);
		font: 400 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
	@container (max-width: 30rem) {
		.item {
			grid-template-columns: 4rem minmax(0, 1fr);
		}
		.thumb {
			width: 4rem;
		}
		.add {
			display: grid;
		}
		.add .drop-btn,
		.add .tile {
			width: 100%;
			min-height: 3rem;
		}
	}
	/* Two ways to add, as two tiles of the same height. */
	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: stretch;
		gap: var(--s-2);
	}
	.drop-btn,
	.tile {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		flex: 1 1 14rem;
		min-height: 4rem;
		padding: var(--s-3);
		font: 500 var(--step--1) / 1.4 var(--font-ui);
		color: var(--text-2);
		background: transparent;
		border: 1px dashed var(--control);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.tile {
		flex: 0 1 auto;
		border-style: solid;
		border-color: var(--grid);
		background: var(--surface);
	}
	.drop-btn:hover:not(:disabled),
	.tile:hover:not(:disabled),
	.drop-btn.dragging {
		color: var(--text);
		border-color: var(--accent);
	}
	.drop-btn.dragging {
		border-style: solid;
		border-width: 2px;
		background: var(--accent-soft);
	}
	.drop-btn:focus-visible,
	.tile:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.drop-btn:disabled,
	.tile:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}
</style>
