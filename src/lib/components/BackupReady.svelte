<script lang="ts">
	import { libraryBackup as b } from '#lib/client/backup.svelte.ts';

	/** A finished backup's buttons: Share… where the browser can share files, Download, and Done. */
	interface Props {
		/** The smaller buttons of a banner. */
		small?: boolean;
		/** Done: the zip is no longer needed. */
		ondone: () => void;
	}

	let { small = false, ondone }: Props = $props();
</script>

<div class="row">
	{#if b.canShare}
		<button class={['btn', 'primary', small && 'small']} type="button" onclick={() => b.share()}>Share…</button>
	{/if}
	<!-- Without Share the zip has already downloaded once, so this downloads it again. -->
	<button class={['btn', !b.canShare && !b.notice && 'primary', small && 'small']} type="button" onclick={() => b.download()}>
		{b.canShare || !b.notice ? 'Download' : 'Download again'}
	</button>
	<button class={['btn', small && 'small']} type="button" onclick={ondone}>Done</button>
</div>
