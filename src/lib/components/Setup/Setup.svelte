<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { checkKey, folderContents, type KeyInfo } from '#lib/data/api.ts';
	import { DEV_KEY, forgetKey, hasAccess, pickFolder, requestAccess, saveFolder, saveKey, savePending } from '#lib/client/settings.ts';
	import { authUrl, challengeFor, randomToken } from '#lib/client/oauth.ts';
	import { SETTINGS_LABEL } from '#lib/labels.ts';
	import KeySection from './KeySection.svelte';
	import FolderSection from './FolderSection.svelte';
	import FallbackSection from './FallbackSection.svelte';

	interface Props {
		/** The folder and key this browser remembers, if any. */
		savedFolder: FileSystemDirectoryHandle | null;
		savedKey: string;
		/** True when the key is saved in this browser, false when it is only kept in memory. */
		remembered: boolean;
		/** Why the last Connect OpenRouter didn't finish, if it didn't. */
		connectError: string;
		/** True when opened from the app, so Cancel can go back without changes. */
		canCancel: boolean;
		onready: (folder: FileSystemDirectoryHandle, key: string, remember: boolean) => void;
		oncancel: () => void;
		/** Called once the saved key has been deleted from this browser. */
		onkeyremoved: () => void;
	}

	let { savedFolder, savedKey, remembered, connectError, canCancel, onready, oncancel, onkeyremoved }: Props = $props();

	const uid = $props.id();

	/** The key in use: from Connect OpenRouter or saved earlier. Empty when there is none yet. */
	let activeKey = $state('');
	/** A key pasted under "Use my own API key". */
	let pasted = $state('');
	let remember = $state(true);
	let notice = $state('');
	/** Set once Remove key has run: the app can't be used again until a key is entered. */
	let keyRemoved = $state(false);
	let keyInfo = $state<KeyInfo | null>(null);
	let keyProblem = $state('');
	let pasteOpen = $state(false);
	let keySection = $state<KeySection>();
	let chosen = $state<FileSystemDirectoryHandle | null>(null);
	let contents = $state<'library' | 'empty' | 'other' | null>(null);
	let busy = $state(false);
	let error = $state('');
	let heading = $state<HTMLHeadingElement>();

	onMount(() => {
		activeKey = savedKey;
		remember = savedKey ? remembered : true;
		chosen = savedFolder;
		error = connectError;
		if (savedFolder) describe(savedFolder);
		if (savedKey && savedKey !== DEV_KEY) describeKey(savedKey);
		heading?.focus();
	});

	/** The key's limit and expiry, from OpenRouter's free GET /key. Left out when OpenRouter can't be reached. */
	async function describeKey(key: string) {
		keyInfo = null;
		keyProblem = '';
		try {
			const info = await checkKey(key);
			if (info) keyInfo = info;
			else keyProblem = 'OpenRouter no longer accepts this key. It may have expired or been deleted. Remove it and connect again.';
		} catch {
			// Nothing to show: the key may still work once OpenRouter can be reached.
		}
	}

	/** Says whether the folder already holds a library, when it can be read without asking. */
	async function describe(handle: FileSystemDirectoryHandle) {
		contents = null;
		try {
			if (!(await hasAccess(handle))) return;
			contents = await folderContents(handle);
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

	/** Leaves for openrouter.ai, which sends the tab back here with a code for a new key. */
	async function connectOpenRouter(limit: number) {
		error = '';
		notice = '';
		try {
			const verifier = randomToken(48);
			const state = randomToken(16);
			const challenge = await challengeFor(verifier);
			await savePending({ verifier, state, remember, folder: chosen, at: Date.now() });
			location.assign(authUrl({ callback: `${location.origin}/`, challenge, state, limit }));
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
		keyRemoved = true;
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
		if (!chosen) return fail('Choose a folder for your library.');
		busy = true;
		try {
			// Ask for folder access first: the browser only shows its prompt straight after a click.
			if (!(await hasAccess(chosen)) && !(await requestAccess(chosen))) {
				return fail(`Access to "${chosen.name}" was not allowed. Choose Open library again and allow it, or pick another folder.`);
			}
			if (key === DEV_KEY) {
				await saveFolder(chosen);
				onready(chosen, key, false);
				return;
			}
			let info: KeyInfo | null;
			try {
				info = await checkKey(key);
			} catch (err) {
				return fail(`Could not check the key: ${(err as Error).message}`);
			}
			if (!info) return fail(activeKey ? 'OpenRouter no longer accepts this key. Remove it and connect again.' : 'OpenRouter did not accept that key. Check it and paste it again.');
			await saveFolder(chosen);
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
	<h1 id="{uid}-h" tabindex="-1" bind:this={heading}>{canCancel ? SETTINGS_LABEL : 'Set up AI Image Studio'}</h1>
	<p class="lead">Your images, prompts and spending records are saved as files in a folder on this PC. Nothing is kept on a server.</p>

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
				<h2 class="step-title" id="{uid}-folder">Library folder</h2>
				<FolderSection titleId="{uid}-folder" {chosen} {contents} {busy} onchoose={choose} />
			</li>
			{#if canCancel}
				<li class="step">
					<h2 class="step-title" id="{uid}-slow">When free models are slow</h2>
					<FallbackSection titleId="{uid}-slow" />
				</li>
			{/if}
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
