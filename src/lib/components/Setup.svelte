<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { handleFolder } from '../data/folder-fsa';
	import { openrouter, OpenRouterError } from '../data/openrouter';
	import { forgetKey, hasAccess, pickFolder, requestAccess, saveFolder, saveKey } from '../client/settings';
	import Icon from './Icon.svelte';
	import { SETTINGS_LABEL } from '../labels';

	interface Props {
		/** The folder and key this browser remembers, if any. */
		savedFolder: FileSystemDirectoryHandle | null;
		savedKey: string;
		/** True when opened from the app, so Cancel can go back without changes. */
		canCancel: boolean;
		onready: (folder: FileSystemDirectoryHandle, key: string) => void;
		oncancel: () => void;
		/** Called once the saved key has been deleted from this browser. */
		onkeyremoved: () => void;
	}

	let { savedFolder, savedKey, canCancel, onready, oncancel, onkeyremoved }: Props = $props();

	let key = $state('');
	let notice = $state('');
	/** Set once Remove key has run: the app can't be used again until a key is entered. */
	let keyRemoved = $state(false);
	let keyInput = $state<HTMLInputElement>();
	let chosen = $state<FileSystemDirectoryHandle | null>(null);
	let contents = $state<'library' | 'empty' | 'other' | null>(null);
	let busy = $state(false);
	let error = $state('');
	let heading = $state<HTMLHeadingElement>();

	onMount(() => {
		key = savedKey;
		chosen = savedFolder;
		if (savedFolder) describe(savedFolder);
		heading?.focus();
	});

	/** Says whether the folder already holds a library, when it can be read without asking. */
	async function describe(handle: FileSystemDirectoryHandle) {
		contents = null;
		try {
			if (!(await hasAccess(handle))) return;
			const names = (await handleFolder(handle).list('')).map((e) => e.name);
			contents = names.some((n) => n === 'outputs' || n === 'refs') ? 'library' : names.length ? 'other' : 'empty';
		} catch {
			contents = null;
		}
	}

	async function choose() {
		error = '';
		try {
			const handle = await pickFolder();
			chosen = handle;
			await describe(handle);
		} catch (e) {
			// The browser reports a closed picker and a blocked picker the same way, so neither is shown as an error.
			if ((e as DOMException).name === 'AbortError') error = 'No folder was chosen. If no folder window opened, this browser window is blocking it; open the app in a normal Chrome or Edge window.';
			else error = `Could not open that folder: ${(e as Error).message}`;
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
		key = '';
		keyRemoved = true;
		onkeyremoved();
		notice = 'Key removed from this browser.';
		await tick();
		keyInput?.focus();
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		notice = '';
		const trimmed = key.trim();
		if (!trimmed) return fail('Paste your OpenRouter API key.');
		if (!chosen) return fail('Choose a folder for your library.');
		busy = true;
		try {
			// Ask for folder access first: the browser only shows its prompt straight after a click.
			if (!(await hasAccess(chosen)) && !(await requestAccess(chosen))) {
				return fail(`Access to "${chosen.name}" was not allowed. Choose Open library again and allow it, or pick another folder.`);
			}
			try {
				await openrouter('/key', { key: trimmed, timeoutMs: 15_000 });
			} catch (err) {
				const status = err instanceof OpenRouterError ? err.status : 0;
				return fail(status === 401 ? 'OpenRouter did not accept that key. Check it and paste it again.' : `Could not check the key: ${(err as Error).message}`);
			}
			await saveFolder(chosen);
			await saveKey(trimmed);
			onready(chosen, trimmed);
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

<main class="setup" aria-labelledby="setup-h">
	<h1 id="setup-h" tabindex="-1" bind:this={heading}>{canCancel ? SETTINGS_LABEL : 'Set up AI Image Studio'}</h1>
	<p class="lead">Your images, prompts and spending records are saved as files in a folder on this PC. Nothing is kept on a server.</p>

	<form onsubmit={submit} novalidate>
		<ol class="steps">
			<li class="step">
				<label class="step-title" for="key">OpenRouter API key</label>
				<div class="key-row">
					<input id="key" type="password" autocomplete="off" spellcheck="false" bind:value={key} bind:this={keyInput} disabled={busy} aria-describedby="key-hint" />
					{#if canCancel && savedKey && !keyRemoved}
						<button class="btn" type="button" disabled={busy} onclick={removeKey}>Remove key</button>
					{/if}
				</div>
				<p class="hint" id="key-hint">
					Kept in this browser and sent only to openrouter.ai. Set a credit limit on the key in your OpenRouter account, so a mistake can't overspend.
				</p>
			</li>
			<li class="step">
				<span class="step-title" id="folder-title">Library folder</span>
				{#if chosen}
					<p class="chosen" aria-labelledby="folder-title">
						<Icon name="folder" size={18} />
						<span class="mono name">{chosen.name}</span>
					</p>
					<p class="hint" aria-live="polite">
						{#if contents === 'library'}This folder already holds a library. Your past results will open.
						{:else if contents === 'empty'}An empty folder. New results will be saved here.
						{:else if contents === 'other'}This folder has other files in it. The app adds its own folders next to them.
						{:else}The browser will ask to let this site edit files in it.{/if}
					</p>
				{:else}
					<p class="hint">Pick an empty folder, or the library folder you already use to keep your past results.</p>
				{/if}
				<div>
					<button class="btn" type="button" disabled={busy} onclick={choose}>{chosen ? 'Choose a different folder' : 'Choose folder'}</button>
				</div>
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
			<button class="btn primary" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Open library'}</button>
			{#if canCancel && !keyRemoved}
				<button class="btn" type="button" disabled={busy} onclick={oncancel}>Cancel</button>
			{/if}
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
		padding: var(--s-5) var(--s-5) var(--s-5) calc(var(--s-5) + 2rem);
		border-bottom: 1px solid var(--grid);
		position: relative;
	}

	.step::before {
		content: counter(step);
		position: absolute;
		left: var(--s-5);
		top: var(--s-5);
		width: 1.375rem;
		height: 1.375rem;
		display: grid;
		place-items: center;
		font: 600 var(--step--2) / 1 var(--font-mono);
		color: var(--accent);
		border: 1px solid var(--accent);
		border-radius: 50%;
	}

	.step-title {
		font-size: var(--step-0);
		font-weight: 600;
		color: var(--text);
	}

	.step .hint {
		margin: 0;
		line-height: var(--leading);
		max-width: 60ch;
	}

	input[type='password'] {
		font: 400 var(--step-0) / 1 var(--font-mono);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		width: 100%;
		min-width: 0;
		box-sizing: border-box;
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

	.name {
		font-size: var(--step-0);
		overflow-wrap: anywhere;
	}

	.alert {
		padding: 0 var(--s-5);
	}

	.alert .error,
	.alert .notice {
		margin: 0;
	}

	.key-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}

	.key-row input {
		flex: 1 1 12rem;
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
			padding: var(--s-4) var(--s-4) var(--s-4) calc(var(--s-4) + 2rem);
		}
		.step::before {
			left: var(--s-4);
			top: var(--s-4);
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
