<script lang="ts">
	import { libraryBackup } from '#lib/client/backup.svelte.ts';
	import { daysAgo } from '#lib/client/backup-reminder.ts';
	import { formatBytes } from '#lib/client/format.ts';
	import { getConnection } from '#lib/client/connection.ts';
	import { saveFolder } from '#lib/client/settings.ts';
	import Progress from '#lib/components/Setup/BackupProgress.svelte';
	import RestoreButton from '#lib/components/Setup/RestoreButton.svelte';

	/** Back up library (a zip of everything but cache/) and Restore from backup. */
	interface Props {
		/** A task is running, so the library can't be replaced now. */
		locked: boolean;
		lockedHint: string;
	}

	let { locked, lockedHint }: Props = $props();

	const connection = getConnection();
	const b = libraryBackup;
	const inBrowser = connection.source === 'browser';
	const running = $derived(b.phase === 'running');
	let restoring = $state(false);

	async function restored(folder: FileSystemDirectoryHandle, file: File) {
		b.restored();
		if (!inBrowser) await saveFolder(folder).catch(() => {});
		b.notice = `Restored the library from ${file.name}.`;
		connection.connect(folder, connection.key, connection.remembered);
	}
</script>

<p class="hint">
	{inBrowser
		? "A backup is one zip file of the whole library. It's the only copy outside this browser: keep it somewhere safe, and restore from it if this site's data is cleared or on another device."
		: 'A backup is one zip file of the whole library, to keep elsewhere or to restore on another device or browser.'}
	Saved cleanup drafts and thumbnails are left out; they're rebuilt as needed.
</p>
<!-- Kept per browser, not per folder, so for a picked folder it says so. -->
<p class="last">
	{b.lastBackup === null
		? inBrowser
			? 'Never backed up'
			: 'Never backed up from this browser'
		: `${inBrowser ? 'Last backup' : 'Last backup from this browser'}: ${daysAgo(b.lastBackup, Date.now())}`}
</p>

{#if running && b.progress}
	<Progress label="Backing up" progress={b.progress} oncancel={() => b.cancel()} />
{:else if b.phase === 'ready' && b.file}
	<p class="ready">The backup is ready: <span class="mono">{b.file.name}</span> ({formatBytes(b.file.size)}).</p>
	<div class="row">
		{#if b.canShare}
			<button class="btn primary" type="button" onclick={() => b.share()}>Share…</button>
		{/if}
		<button class={['btn', !b.canShare && 'primary']} type="button" onclick={() => b.download()}>{b.canShare || !b.notice ? 'Download' : 'Download again'}</button>
		<button class="btn" type="button" onclick={() => b.dismiss()}>Done</button>
	</div>
{:else}
	<div class="row">
		<button class="btn" type="button" disabled={running || restoring} onclick={() => b.start()}>Back up library</button>
	</div>
{/if}

<div class="restore">
	<RestoreButton
		source={connection.source}
		replaces={inBrowser}
		onbackupfirst={() => b.start()}
		disabled={locked || running}
		onrestored={restored}
		bind:running={restoring}
	/>
</div>
{#if locked}<p class="hint">{lockedHint}</p>{/if}

<div class="live">
	<div role="alert">{#if b.error}<p class="error">{b.error}</p>{/if}</div>
	<div role="status">{#if b.notice}<p class="notice">{b.notice}</p>{/if}</div>
</div>

<style>
	.hint,
	.last,
	.ready,
	.error,
	.notice {
		margin: 0;
		max-width: 60ch;
		line-height: var(--leading);
		overflow-wrap: anywhere;
	}
	.hint {
		color: var(--text-2);
		font-size: var(--step--1);
	}
	.last {
		font-weight: 500;
	}
	.error {
		color: var(--danger);
	}
	/* Restoring is a different action from backing up: its own group under a rule. */
	.restore {
		display: grid;
		gap: var(--s-3);
		padding-top: var(--s-4);
		border-top: 1px solid var(--grid);
	}
	.live {
		display: grid;
		gap: var(--s-2);
	}
	/* The alert and status regions stay in the page so they are announced, but take no space until they say something. */
	.live:not(:has(p)) {
		margin-top: calc(-1 * var(--s-3));
	}
</style>
