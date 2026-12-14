<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { checkKey, type KeyInfo } from '#lib/data/api.ts';
	import { DEV_KEY, forgetKey, pickFolder, saveKey } from '#lib/client/settings.ts';
	import type { LibraryPlace } from '#lib/client/library-place.ts';
	import { describeFolder, describeKey, pickerError, startConnect, type FolderContents } from '#lib/client/connect.ts';
	import KeySection from './KeySection.svelte';
	import FolderSection from './FolderSection.svelte';
	import BrowserSection from './BrowserSection.svelte';
	import RestoreButton from './RestoreButton.svelte';
	import { libraryBackup } from '#lib/client/backup.svelte.ts';
	import { track } from '#lib/client/analytics.ts';

	/** First run, or a return without a usable folder or key: OpenRouter and the library folder, then Open library. */
	interface Props {
		/** Where the library lives in this browser. */
		place: LibraryPlace;
		/** The folder and key this browser remembers, if any. */
		savedFolder: FileSystemDirectoryHandle | null;
		savedKey: string;
		/** True when the key is saved in this browser, false when it is only kept in memory. */
		remembered: boolean;
		/** Why the last Connect OpenRouter didn't finish, if it didn't. */
		connectError: string;
		onready: (folder: FileSystemDirectoryHandle, key: string, remember: boolean) => void;
		/** Called once the saved key has been deleted from this browser. */
		onkeyremoved: () => void;
	}

	let { place, savedFolder, savedKey, remembered, connectError, onready, onkeyremoved }: Props = $props();

	const uid = $props.id();

	/** The key in use: from Connect OpenRouter or saved earlier. Empty when there is none yet. */
	let activeKey = $state('');
	/** A key pasted under "Use my own API key". */
	let pasted = $state('');
	let remember = $state(true);
	let notice = $state('');
	let keyInfo = $state<KeyInfo | null>(null);
	let keyProblem = $state('');
	let pasteOpen = $state(false);
	let keySection = $state<KeySection>();
	let chosen = $state<FileSystemDirectoryHandle | null>(null);
	let contents = $state<FolderContents | null>(null);
	let busy = $state(false);
	let error = $state('');
	let heading = $state<HTMLHeadingElement>();
	/** The library lives in browser storage, so there is no folder to choose; only the wording depends on it. */
	// svelte-ignore state_referenced_locally
	const inBrowser = place.kind === 'browser';
	/** Whether the browser keeps this site's storage; null until read. */
	let persisted = $state<boolean | null>(null);

	onMount(() => {
		activeKey = savedKey;
		remember = savedKey ? remembered : true;
		chosen = savedFolder;
		error = connectError;
		place.persisted()?.then((p) => (persisted = p));
		if (savedFolder) describe(savedFolder);
		if (savedKey && savedKey !== DEV_KEY) showKey(savedKey);
		heading?.focus();
	});

	/** The key's limit and expiry, from OpenRouter's free GET /key. */
	async function showKey(key: string) {
		keyInfo = null;
		keyProblem = '';
		({ info: keyInfo, problem: keyProblem } = await describeKey(key));
	}

	async function describe(handle: FileSystemDirectoryHandle) {
		contents = null;
		contents = await describeFolder(handle, place);
	}

	async function choose() {
		error = '';
		try {
			const handle = await pickFolder();
			chosen = handle;
			await describe(handle);
		} catch (e) {
			error = pickerError(e);
		}
	}

	/** A backup was restored into `folder`; Open library then opens it. */
	function restored(folder: FileSystemDirectoryHandle, file: File) {
		libraryBackup.restored();
		chosen = folder;
		contents = 'library';
		error = '';
		notice = `Restored the library from ${file.name}. Choose Open library to use it.`;
	}

	async function connectOpenRouter(limit: number) {
		error = '';
		notice = '';
		try {
			await startConnect(limit, remember, place.keep(chosen));
		} catch (err) {
			fail(`Could not start connecting to OpenRouter: ${(err as Error).message}`);
		}
	}

	async function removeKey() {
		error = '';
		notice = '';
		busy = true;
		try {
			await forgetKey();
		} catch (err) {
			return fail(`Could not remove the key: ${(err as Error).message}`);
		}
		busy = false;
		activeKey = '';
		pasted = '';
		keyInfo = null;
		keyProblem = '';
		onkeyremoved();
		notice = 'Key removed from this browser.';
		await tick();
		keySection?.focusConnect();
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		notice = '';
		const key = activeKey || pasted.trim();
		if (!key) {
			if (pasteOpen) {
				await fail('Paste your OpenRouter API key, or use Connect OpenRouter.');
				keySection?.focusPaste();
				return;
			}
			return fail('Connect OpenRouter first, or paste your own key under "Use my own API key".');
		}
		if (!chosen) return fail(inBrowser ? "This browser's storage can't be opened. Reload the page and try again." : 'Choose a folder for your library.');
		// Asked in the click, where Firefox can show its prompt. Not waited for: Firefox answers only once the person
		// responds to that prompt, which they may ignore. The library opens either way; Settings shows the answer.
		place.persist()?.then((p) => (persisted = p));
		busy = true;
		try {
			// Ask for folder access first: the browser only shows its prompt straight after a click.
			if (!(await place.usable(chosen)) && !(await place.allow(chosen))) {
				return fail(`Access to "${chosen.name}" was not allowed. Choose Open library again and allow it, or pick another folder.`);
			}
			if (key === DEV_KEY) {
				await place.remember(chosen);
				onready(chosen, key, false);
				return;
			}
			let info: KeyInfo | null;
			try {
				info = await checkKey(key);
			} catch (err) {
				return fail(`Could not check the key: ${(err as Error).message}`);
			}
			if (!activeKey) track('connect_openrouter', { method: 'own_key', outcome: info ? 'ok' : 'failed' });
			if (!info) return fail(activeKey ? 'OpenRouter no longer accepts this key. Remove it and connect again.' : 'OpenRouter did not accept that key. Check it and paste it again.');
			await place.remember(chosen);
			if (remember) await saveKey(key);
			else await forgetKey();
			onready(chosen, key, remember);
		} catch (err) {
			fail(`Could not save the settings: ${(err as Error).message}`);
		} finally {
			busy = false;
		}
	}

	async function fail(message: string) {
		error = message;
		busy = false;
		await tick();
	}
</script>

<main class="setup" aria-labelledby="{uid}-h">
	<h1 id="{uid}-h" tabindex="-1" bind:this={heading}>Set up AI Image Studio</h1>
	<p class="lead">
		{inBrowser
			? 'Your images, prompts and spending records are kept in this browser. Nothing is kept on a server.'
			: 'Your images, prompts and spending records are saved as files in a folder on this PC. Nothing is kept on a server.'}
	</p>

	<form onsubmit={submit} novalidate>
		<ol class="steps">
			<li class="step">
				<h2 class="step-title" id="{uid}-or">OpenRouter</h2>
				<KeySection
					bind:this={keySection}
					titleId="{uid}-or"
					{activeKey}
					{remembered}
					{keyInfo}
					{keyProblem}
					{busy}
					bind:pasted
					bind:remember
					bind:pasteOpen
					onconnect={connectOpenRouter}
					onremove={removeKey}
				/>
			</li>
			<li class="step">
				{#if inBrowser}
					<h2 class="step-title" id="{uid}-folder">Library</h2>
					<BrowserSection titleId="{uid}-folder" {persisted} />
					<RestoreButton source="browser" replaces={contents === 'library' || contents === 'other'} disabled={busy} onrestored={restored} />
				{:else}
					<h2 class="step-title" id="{uid}-folder">Library folder</h2>
					<FolderSection titleId="{uid}-folder" {chosen} {contents} {busy} onchoose={choose} />
					{#if chosen && contents === 'empty'}
						<p class="hint">Have a backup? Restore it into this empty folder to start from it.</p>
						<RestoreButton source="picked" folder={chosen} replaces={false} disabled={busy} onrestored={restored} />
					{/if}
				{/if}
			</li>
		</ol>

		<div class="alert">
			<div role="alert">
				{#if error}<p class="error">{error}</p>{/if}
			</div>
			<div role="status">
				{#if notice}<p class="notice">{notice}</p>{/if}
			</div>
		</div>

		<div class="actions">
			<button class="btn primary" type="submit" data-track="open_library" disabled={busy}>{busy ? 'Checking…' : 'Open library'}</button>
		</div>
	</form>
</main>

<style>
	.setup {
		box-sizing: border-box;
		width: 100%;
		max-width: 36rem;
		margin: 0 auto;
		padding: var(--s-7) var(--s-4);
		display: grid;
		gap: var(--s-4);
		align-content: start;
	}

	h1 {
		margin: 0;
		font-size: var(--step-3);
		font-weight: 600;
		letter-spacing: -0.01em;
		line-height: 1.2;
	}

	h1:focus {
		outline: none;
	}

	.lead {
		margin: 0;
		color: var(--text-2);
		line-height: var(--leading);
	}

	form {
		display: grid;
		gap: var(--s-4);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		background: var(--surface);
	}

	.steps {
		margin: 0;
		padding: 0;
		list-style: none;
		counter-reset: step;
	}

	.step {
		counter-increment: step;
		display: grid;
		gap: var(--s-2);
		padding: var(--s-5);
		border-bottom: 1px solid var(--grid);
		min-width: 0;
	}

	.step-title {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		margin: 0;
		font-size: var(--step-0);
		font-weight: 600;
		line-height: 1.375rem;
		color: var(--text);
	}

	/* The step number, inline before the step's heading. */
	.step-title::before {
		content: counter(step);
		flex: none;
		width: 1.375rem;
		height: 1.375rem;
		display: grid;
		place-items: center;
		font: 600 var(--step--2) / 1 var(--font-mono);
		color: var(--accent);
		border: 1px solid var(--accent);
		border-radius: 50%;
	}

	.error {
		color: var(--danger);
	}

	.hint {
		margin: 0;
		max-width: 60ch;
		line-height: var(--leading);
	}

	.alert {
		padding: 0 var(--s-5);
	}

	.alert .error,
	.alert .notice {
		margin: 0;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-3);
		padding: 0 var(--s-5) var(--s-5);
	}

	@media (max-width: 480px) {
		.setup {
			padding-top: var(--s-5);
		}
		.step {
			padding: var(--s-4);
		}
		.alert,
		.actions {
			padding-inline: var(--s-4);
		}
		.actions {
			padding-bottom: var(--s-4);
		}
	}
</style>
