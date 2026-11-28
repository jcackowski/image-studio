<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { SETTINGS_LABEL } from '#lib/labels.ts';

	/** The library step where the library lives in browser storage: where it is, what deletes it, and whether the browser keeps it. */
	interface Props {
		/** The id of the step's heading. */
		titleId: string;
		/** Whether the browser has agreed to keep the site's storage; null until known. */
		persisted: boolean | null;
		/** The library is open (Settings), not about to be opened. */
		inUse?: boolean;
	}

	let { titleId, persisted, inUse = false }: Props = $props();
</script>

<p class="chosen" aria-labelledby={titleId}>
	<Icon name="folder" size={18} />
	<span>Kept in this browser</span>
</p>
<p class="hint">
	This browser can't save to a folder you pick, so the library is kept in its own storage for this site. Clearing this site's data deletes it, so back it up
	{inUse ? 'below' : `from ${SETTINGS_LABEL} once you've made something`}: a backup is its only copy outside this browser.
</p>
{#if persisted !== null}
	<p class="hint">
		{#if persisted}The browser has agreed not to clear it when the device runs low on space.
		{:else if inUse}The browser may clear it if the device runs low on space.
		{:else}The browser may clear it if the device runs low on space. Open library asks it to keep the library; some browsers ask you first.{/if}
	</p>
{/if}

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

	@media (min-width: 50.01rem) {
		.chosen {
			width: fit-content;
			max-width: 100%;
		}
	}
</style>
