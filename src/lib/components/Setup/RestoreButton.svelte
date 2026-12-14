<script lang="ts">
	import { restoreLibrary, type BackupProgress } from '#lib/data/api.ts';
	import { pickerError } from '#lib/client/connect.ts';
	import { hasAccess, pickFolder, requestAccess, type LibrarySource } from '#lib/client/settings.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Progress from '#lib/components/BackupProgress.svelte';
	import { libraryBackup } from '#lib/client/backup.svelte.ts';
	import { track } from '#lib/client/analytics.ts';

	/**
	 * Restore from backup: choose a zip, confirm when it replaces a library, then restore with progress. Into browser
	 * storage the library is replaced only once the whole zip is in; a picked folder must be empty.
	 */
	interface Props {
		source: LibrarySource;
		/** Picked folders: the empty folder to restore into, or undefined to ask for one after the zip is chosen. */
		folder?: FileSystemDirectoryHandle | null;
		/** Browser storage: there is a library that the restore replaces, so it asks first. */
		replaces: boolean;
		/** Offered in the replace warning, to make a backup of the current library instead. */
		onbackupfirst?: () => void;
		disabled?: boolean;
		/** The restore finished; `folder` now holds the library. */
		onrestored: (folder: FileSystemDirectoryHandle, file: File) => void;
	}

	let { source, folder, replaces, onbackupfirst, disabled = false, onrestored }: Props = $props();

	let input = $state<HTMLInputElement>();
	/** A zip chosen and waiting: for the replace warning, or for an empty folder to be chosen. */
	let pending = $state.raw<File | null>(null);
	let confirming = $state(false);
	let progress = $state<BackupProgress | null>(null);
	let error = $state('');
	let abort: AbortController | null = null;
	const running = $derived(progress !== null);

	function choose() {
		error = '';
		input?.click();
	}

	function chosen() {
		const file = input?.files?.[0];
		if (input) input.value = '';
		if (!file) return;
		pending = file;
		if (source === 'browser') {
			if (replaces) confirming = true;
			else void run({ source: 'browser' });
		} else if (folder) void run({ source: 'picked', folder });
		// Otherwise the empty folder is chosen with a click of its own: the browser only opens its picker after one.
	}

	async function chooseEmptyFolder() {
		error = '';
		let handle: FileSystemDirectoryHandle;
		try {
			handle = await pickFolder();
		} catch (e) {
			error = pickerError(e);
			return;
		}
		if (!(await hasAccess(handle)) && !(await requestAccess(handle))) {
			error = `Access to "${handle.name}" was not allowed. Choose it again and allow it, or pick another empty folder.`;
			return;
		}
		await run({ source: 'picked', folder: handle });
	}

	async function run(target: { source: 'browser' } | { source: 'picked'; folder: FileSystemDirectoryHandle }) {
		const file = pending;
		if (!file) return;
		error = '';
		abort = new AbortController();
		libraryBackup.restoring = true;
		progress = { files: 0, totalFiles: 0, bytes: 0, totalBytes: 0 };
		try {
			const into = await restoreLibrary(file, target, { signal: abort.signal, onProgress: (p) => (progress = p) });
			pending = null;
			track('restore_library', { variant: target.source });
			onrestored(into, file);
		} catch (e) {
			error =
				(e as Error).name === 'AbortError'
					? source === 'browser'
						? 'Restore cancelled. The library is as it was.'
						: 'Restore cancelled. Files restored so far are still in the folder; delete them before restoring into it again.'
					: `Couldn't restore "${file.name}": ${(e as Error).message}`;
			if (source === 'browser') pending = null;
		} finally {
			progress = null;
			abort = null;
			libraryBackup.restoring = false;
		}
	}
</script>

<input bind:this={input} class="visually-hidden" type="file" accept=".zip,application/zip" tabindex="-1" aria-hidden="true" onchange={chosen} />

{#if pending && source === 'picked' && !folder && !running}
	<p class="hint">Restore <span class="mono">{pending.name}</span> into an empty folder. The library opens from it once every file is in.</p>
	<div class="row">
		<button class="btn" type="button" {disabled} onclick={chooseEmptyFolder}>Choose empty folder</button>
		<button class="btn" type="button" onclick={() => ((pending = null), (error = ''))}>Cancel</button>
	</div>
{:else if running && progress}
	<Progress label="Restoring" {progress} oncancel={() => abort?.abort()} />
{:else}
	<div>
		<button class="btn" type="button" data-track="restore_backup" {disabled} onclick={choose}>Restore from backup…</button>
	</div>
{/if}
<div role="alert">{#if error}<p class="error">{error}</p>{/if}</div>

{#if confirming && pending}
	<ConfirmDialog
		title="Replace the library with this backup?"
		message={`"${pending.name}" replaces the library kept in this browser. What it holds now is deleted once every file from the backup is in.`}
		confirmLabel="Replace library"
		alternative={onbackupfirst ? { label: 'Back up first', onclick: onbackupfirst } : undefined}
		onconfirm={async () => void run({ source: 'browser' })}
		onclose={() => {
			confirming = false;
			if (!running) pending = null;
		}}
	/>
{/if}

<style>
	.hint,
	.error {
		margin: 0;
		max-width: 60ch;
		line-height: var(--leading);
	}
	.error {
		color: var(--danger);
	}
</style>
