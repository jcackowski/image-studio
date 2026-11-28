<script lang="ts">
	import type { BackupProgress } from '#lib/data/api.ts';
	import { plural } from '#lib/client/format.ts';
	import { formatBytes } from '#lib/bytes.ts';

	/** How far a backup or restore has got, with Cancel. */
	interface Props {
		/** "Backing up" or "Restoring". */
		label: string;
		progress: BackupProgress;
		oncancel: () => void;
	}

	let { label, progress, oncancel }: Props = $props();

	const uid = $props.id();
	const counted = $derived(progress.totalFiles > 0);
	/** Read out only when it changes by a tenth, so a screen reader isn't flooded. */
	const announced = $derived(counted ? `${label}: ${Math.floor((progress.files / progress.totalFiles) * 10) * 10}%` : `${label}…`);
</script>

<div class="progress-row">
	<div class="what">
		<p id="{uid}-l">
			{#if counted}{label}: {progress.files.toLocaleString()} of {plural(progress.totalFiles, 'file')}, {formatBytes(progress.bytes)} of {formatBytes(progress.totalBytes)}
			{:else}{label}…{/if}
		</p>
		<progress aria-labelledby="{uid}-l" max={counted ? Math.max(1, progress.totalBytes) : undefined} value={counted ? progress.bytes : undefined}></progress>
	</div>
	<button class="btn" type="button" onclick={oncancel}>Cancel</button>
</div>
<div class="visually-hidden" role="status">{announced}</div>

<style>
	.progress-row {
		max-width: 60ch;
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: var(--s-2) var(--s-3);
	}
	.what {
		flex: 1 1 14rem;
		min-width: 0;
		display: grid;
		gap: var(--s-1);
	}
	p {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	progress {
		width: 100%;
		height: 0.5rem;
		accent-color: var(--accent);
	}
</style>
