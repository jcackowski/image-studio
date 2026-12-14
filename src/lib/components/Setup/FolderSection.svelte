<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';

	/** The library folder step: the chosen folder, what it holds, and the button to choose one. */
	interface Props {
		/** The id of the step's heading. */
		titleId: string;
		chosen: FileSystemDirectoryHandle | null;
		/** What the chosen folder holds, or null when it can't be read without asking. */
		contents: 'library' | 'empty' | 'other' | null;
		busy: boolean;
		/** The folder is the open library (Settings), not one chosen to open. */
		inUse?: boolean;
		onchoose: () => void;
	}

	let { titleId, chosen, contents, busy, inUse = false, onchoose }: Props = $props();
</script>

{#if chosen}
	<p class="chosen" aria-labelledby={titleId}>
		<Icon name="folder" size={18} />
		<span class="mono name">{chosen.name}</span>
	</p>
	<p class="hint" aria-live="polite">
		{#if inUse}Your library is in this folder. Choosing another opens the library in it, or starts a new one if it's empty.
		{:else if contents === 'library'}This folder already holds a library. Your past results will open.
		{:else if contents === 'empty'}An empty folder. New results will be saved here.
		{:else if contents === 'other'}This folder has other files in it. The app adds its own folders next to them.
		{:else}The browser will ask to let this site edit files in it.{/if}
	</p>
{:else}
	<p class="hint">Pick an empty folder, or the library folder you already use to keep your past results.</p>
{/if}
<div>
	<button class="btn" type="button" data-track="choose_folder" disabled={busy} onclick={onchoose}>{chosen ? 'Choose a different folder' : 'Choose folder'}</button>
</div>

<style>
	.hint {
		margin: 0;
		line-height: var(--leading);
		max-width: 60ch;
	}

	.chosen {
		margin: 0;
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-width: 0;
		padding: var(--s-2) var(--s-3);
		background: var(--surface-2);
		border-radius: var(--r-control);
		color: var(--text);
	}

	/* Wider than a phone, the box hugs the folder name instead of stretching across the view. */
	@media (min-width: 50.01rem) {
		.chosen {
			width: fit-content;
			max-width: 100%;
		}
	}

	.name {
		font-size: var(--step-0);
		overflow-wrap: anywhere;
	}
</style>
