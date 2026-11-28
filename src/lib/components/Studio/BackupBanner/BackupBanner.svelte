<script lang="ts">
	import { libraryBackup } from '#lib/client/backup.svelte.ts';
	import { reminderText } from '#lib/client/backup-reminder.ts';
	import Progress from '#lib/components/Setup/BackupProgress.svelte';

	/**
	 * For a library kept in browser storage: a reminder to back it up once it has changed and a week or 20 images have
	 * passed since the last backup, with Back up now and Later. It stays while that backup runs and until it is saved.
	 */
	const b = libraryBackup;

	/** Opened from this banner: stays up through its backup until the zip is saved, shared or dismissed. */
	let started = $state(false);
	const shown = $derived(b.due || started);
	const message = $derived(reminderText(b.images, b.lastBackup, Date.now()));

	function backUpNow() {
		started = true;
		void b.start();
	}

	function done() {
		started = false;
		void b.dismiss();
	}
</script>

<!-- Announced from a region that is always there, without taking focus. -->
<div class="visually-hidden" role="status">{b.due ? `Back up your library. ${message}` : ''}</div>

{#if shown}
	<section class="banner" aria-label="Backup reminder">
		{#if b.phase === 'running' && b.progress}
			<div class="grow"><Progress label="Backing up" progress={b.progress} oncancel={() => b.cancel()} /></div>
		{:else if started && b.phase === 'ready' && b.file}
			<p>{b.notice || 'The backup is ready.'} Keep it somewhere outside this browser.</p>
			<div class="actions">
				{#if b.canShare}<button class="btn primary small" type="button" onclick={() => b.share()}>Share…</button>{/if}
				<button class="btn small" type="button" onclick={() => b.download()}>{b.canShare || !b.notice ? 'Download' : 'Download again'}</button>
				<button class="btn small" type="button" onclick={done}>Done</button>
			</div>
		{:else if started && b.error}
			<p class="error">{b.error}</p>
			<div class="actions">
				<button class="btn small" type="button" onclick={backUpNow}>Try again</button>
				<button class="btn small" type="button" onclick={() => (started = false)}>Close</button>
			</div>
		{:else}
			<p>{message} Your library is kept only in this browser, and clearing this site's data deletes it.</p>
			<div class="actions">
				<button class="btn primary small" type="button" onclick={backUpNow}>Back up now</button>
				<button class="btn small" type="button" onclick={() => ((started = false), b.later())}>Later</button>
			</div>
		{/if}
	</section>
{/if}

<style>
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-4);
		padding: var(--s-2) var(--s-2) var(--s-2) var(--s-4);
		background: var(--ticket);
		border-bottom: 1px solid var(--grid);
	}
	p {
		flex: 1 1 18rem;
		min-width: 0;
		margin: 0;
		font-size: var(--step--1);
		color: var(--text);
	}
	.error {
		color: var(--danger);
	}
	.grow {
		flex: 1 1 100%;
		min-width: 0;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-2);
	}
</style>
