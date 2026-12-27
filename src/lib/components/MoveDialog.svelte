<script lang="ts">
	import { MAX_NAME_LENGTH } from '#lib/data/workspaces.ts';
	import type { Workspace } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import NameDialog from '#lib/components/NameDialog.svelte';

	/** Picks the workspace sessions move to: a new one, named in a dialog over this one, or one of `workspaces`. */
	interface Props {
		/** What is moving, for the heading: a quoted title, or "3 sessions". */
		what: string;
		/** The workspaces to choose from: every one but where the sessions are now. */
		workspaces: Workspace[];
		/** Makes a workspace; a thrown error is shown under its name. */
		oncreate: (name: string) => Promise<Workspace>;
		/** Moves to the chosen workspace; a thrown error stays in the dialog. */
		onmove: (to: Workspace) => Promise<void>;
		onclose: () => void;
	}

	let { what, workspaces, oncreate, onmove, onclose }: Props = $props();

	const uid = $props.id();
	let error = $state('');
	let working = $state(false);
	let naming = $state(false);
	/** Set once the sessions have moved, so closing the name dialog closes this one too. */
	let moved = false;

	async function move(to: Workspace) {
		working = true;
		error = '';
		try {
			await onmove(to);
			moved = true;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			working = false;
		}
	}

	async function pick(to: Workspace, close: () => void) {
		await move(to);
		if (moved) close();
	}
</script>

<Modal --modal-max-height="min(36rem, calc(100dvh - 2rem))" describedby="{uid}-hint" {onclose}>
	{#snippet children({ headingId, close })}
		<div class="layout">
			<h2 id={headingId}>Move {what} to…</h2>
			<p class="hint" id="{uid}-hint">Images and chat go too. New images then follow the rules of the workspace you choose.</p>
			<ul>
				<li>
					<button class="choice new" type="button" disabled={working} onclick={() => (naming = true)}><Icon name="plus" size={16} /><span>New workspace…</span></button>
				</li>
				{#each workspaces as w (w.id)}
					<li>
						<button class="choice" type="button" disabled={working} onclick={() => pick(w, close)}><Icon name="folder" size={16} /><span>{w.name}</span></button>
					</li>
				{/each}
			</ul>
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			<div class="row">
				<button class="btn" type="button" onclick={close}>Cancel</button>
			</div>
		</div>

		{#if naming}
			<!-- A move that fails goes back to the list, which then has the new workspace, with the reason shown there. -->
			<NameDialog
				heading="New workspace"
				hint={`Up to ${MAX_NAME_LENGTH} characters.`}
				maxLength={MAX_NAME_LENGTH}
				saveLabel="Create and move"
				onsave={async (name) => move(await oncreate(name))}
				onclose={() => {
					naming = false;
					if (moved) close();
				}}
			/>
		{/if}
	{/snippet}
</Modal>

<style>
	/* The list scrolls between a fixed heading and Cancel; the height is the dialog's, less its padding and border. */
	.layout {
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr);
		gap: var(--s-3);
		max-height: calc(min(36rem, 100dvh - 2rem) - 2 * var(--s-5) - 2px);
	}
	h2 {
		font-size: var(--step-1);
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--s-1);
		overflow-y: auto;
	}
	.choice {
		display: flex;
		align-items: center;
		gap: var(--s-3);
		width: 100%;
		min-height: 44px;
		padding: var(--s-1) var(--s-3);
		font: inherit;
		color: var(--text);
		text-align: left;
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.choice :global(svg) {
		flex: none;
	}
	.choice span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.choice:hover:not(:disabled) {
		border-color: var(--accent);
	}
	/* Inside the edge, since the scrolling list would cut off a ring outside it. */
	.choice:focus-visible {
		outline: var(--focus-ring);
		outline-offset: -2px;
	}
	.choice:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.new {
		color: var(--accent);
		font-weight: 600;
	}
	.error {
		color: var(--danger);
	}
	.row {
		display: flex;
		justify-content: flex-end;
	}
</style>
