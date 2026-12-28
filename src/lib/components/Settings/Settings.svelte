<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { checkKey, type KeyInfo } from '#lib/data/api.ts';
	import { getConnection } from '#lib/client/connection.ts';
	import { describeKey, pickerError, startConnect } from '#lib/client/connect.ts';
	import { DEV_KEY, forgetKey, pickFolder, saveKey } from '#lib/client/settings.ts';
	import { SETTINGS_LABEL } from '#lib/labels.ts';
	import KeySection from '#lib/components/Setup/KeySection.svelte';
	import FolderSection from '#lib/components/Setup/FolderSection.svelte';
	import BrowserSection from '#lib/components/Setup/BrowserSection.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import CleanupSection from './CleanupSection.svelte';
	import FallbackSection from './FallbackSection.svelte';
	import BackupSection from './BackupSection.svelte';
	import ThemeSwitch from './ThemeSwitch.svelte';
	import { track } from '#lib/client/analytics.ts';

	/**
	 * The OpenRouter key, library folder, backup, free-model fallback and theme. Each applies on its own: a new key or folder
	 * starts the studio again on it, so neither can change while a task runs.
	 */
	const connection = getConnection();
	const studio = getStudio();
	const uid = $props.id();

	const locked = $derived(studio.anyTaskRunning || studio.libBusy);
	const lockedHint = 'Finish or stop the running task to change this.';

	// The key section's own state. A connect restarts the studio, which mounts this view afresh.
	let activeKey = $state(connection.key);
	let remember = $state(connection.key ? connection.remembered : true);
	let pasted = $state('');
	let pasteOpen = $state(false);
	let keyInfo = $state<KeyInfo | null>(null);
	let keyProblem = $state('');
	let keyBusy = $state(false);
	let keyError = $state('');
	let keyNotice = $state('');
	let keySection = $state<KeySection>();

	let folderBusy = $state(false);
	let folderError = $state('');
	const place = connection.place;
	const inBrowser = place.kind === 'browser';
	/** Whether the browser keeps this site's storage; null until read. */
	let persisted = $state<boolean | null>(null);

	onMount(async () => {
		place.persisted()?.then((p) => (persisted = p));
		if (activeKey && activeKey !== DEV_KEY) ({ info: keyInfo, problem: keyProblem } = await describeKey(activeKey));
	});

	async function connectOpenRouter(limit: number) {
		keyError = '';
		try {
			await startConnect(limit, remember, place.keep(connection.folder));
		} catch (err) {
			keyError = `Could not start connecting to OpenRouter: ${(err as Error).message}`;
		}
	}

	/** A pasted key: checked with OpenRouter, then the studio starts again with it. */
	async function usePasted() {
		keyError = '';
		keyNotice = '';
		const key = pasted.trim();
		const folder = connection.folder;
		if (!key) {
			keyError = 'Paste your OpenRouter API key first.';
			await tick();
			keySection?.focusPaste();
			return;
		}
		if (!folder) return;
		keyBusy = true;
		try {
			const info = await checkKey(key);
			track('connect_openrouter', { variant: 'own_key', result: info ? 'ok' : 'failed' });
			if (!info) {
				keyError = 'OpenRouter did not accept that key. Check it and paste it again.';
				return;
			}
			if (remember) await saveKey(key);
			else await forgetKey();
			connection.connect(folder, key, remember);
		} catch (err) {
			keyError = `Could not check the key: ${(err as Error).message}`;
		} finally {
			keyBusy = false;
		}
	}

	async function removeKey() {
		keyError = '';
		keyNotice = '';
		keyBusy = true;
		try {
			await forgetKey();
		} catch (err) {
			keyError = `Could not remove the key: ${(err as Error).message}`;
			return;
		} finally {
			keyBusy = false;
		}
		connection.keyRemoved();
		activeKey = '';
		keyInfo = null;
		keyProblem = '';
		remember = true;
		keyNotice = 'Key removed from this browser. Images can be made again once you connect OpenRouter or use another key.';
		await tick();
		keySection?.focusConnect();
	}

	/** "Remember on this device" applies at once to the key in use; for a new key it applies when the key is used. */
	async function setRemember(value: boolean) {
		remember = value;
		if (!activeKey || activeKey === DEV_KEY) return;
		keyError = '';
		try {
			await connection.rememberKey(value);
		} catch (err) {
			keyError = `Could not change where the key is kept: ${(err as Error).message}`;
		}
	}

	/** Another folder: the studio starts again on the library in it. */
	async function chooseFolder() {
		folderError = '';
		let handle: FileSystemDirectoryHandle;
		try {
			handle = await pickFolder();
		} catch (e) {
			folderError = pickerError(e);
			return;
		}
		folderBusy = true;
		try {
			// The browser only shows its permission prompt straight after a click, so this comes first.
			if (!(await place.usable(handle)) && !(await place.allow(handle))) {
				folderError = `Access to "${handle.name}" was not allowed. Choose it again and allow it, or pick another folder.`;
				return;
			}
			await place.remember(handle);
			connection.connect(handle, connection.key, connection.remembered);
		} catch (err) {
			folderError = `Could not open that folder: ${(err as Error).message}`;
		} finally {
			folderBusy = false;
		}
	}
</script>

<View heading={SETTINGS_LABEL}>
	<section class="panel" aria-labelledby="{uid}-or">
		<h2 id="{uid}-or" class="panel-title">OpenRouter</h2>
		<KeySection
			bind:this={keySection}
			titleId="{uid}-or"
			{activeKey}
			remembered={remember}
			{keyInfo}
			{keyProblem}
			busy={keyBusy || locked}
			bind:pasted
			bind:remember={() => remember, setRemember}
			bind:pasteOpen
			onconnect={connectOpenRouter}
			onremove={removeKey}
		/>
		{#if !activeKey && pasteOpen}
			<div>
				<button class="btn" type="button" disabled={keyBusy || locked} onclick={usePasted}>{keyBusy ? 'Checking…' : 'Use this key'}</button>
			</div>
		{/if}
		{#if locked}<p class="hint">{lockedHint}</p>{/if}
		<div class="live">
			<div role="alert">{#if keyError}<p class="error">{keyError}</p>{/if}</div>
			<div role="status">{#if keyNotice}<p class="notice">{keyNotice}</p>{/if}</div>
		</div>
	</section>

	<section class="panel" aria-labelledby="{uid}-folder">
		{#if inBrowser}
			<h2 id="{uid}-folder" class="panel-title">Library</h2>
			<BrowserSection titleId="{uid}-folder" {persisted} inUse />
		{:else}
			<h2 id="{uid}-folder" class="panel-title">Library folder</h2>
			<FolderSection titleId="{uid}-folder" chosen={connection.folder} contents={null} inUse busy={folderBusy || locked} onchoose={chooseFolder} />
			{#if locked}<p class="hint">{lockedHint}</p>{/if}
			<div class="live">
				<div role="alert">{#if folderError}<p class="error">{folderError}</p>{/if}</div>
			</div>
		{/if}
	</section>

	<section class="panel" aria-labelledby="{uid}-backup">
		<h2 id="{uid}-backup" class="panel-title">Backup</h2>
		<BackupSection {locked} {lockedHint} />
	</section>

	<section class="panel" aria-labelledby="{uid}-cleanup">
		<h2 id="{uid}-cleanup" class="panel-title">Clean up model</h2>
		<CleanupSection titleId="{uid}-cleanup" />
	</section>

	<section class="panel" aria-labelledby="{uid}-slow">
		<h2 id="{uid}-slow" class="panel-title">Paid fallback for free models</h2>
		<FallbackSection />
	</section>

	<section class="panel" aria-labelledby="{uid}-theme">
		<h2 id="{uid}-theme" class="panel-title">Theme</h2>
		<ThemeSwitch titleId="{uid}-theme" />
	</section>
</View>

<style>
	.panel-title {
		margin: 0;
		font-size: var(--step-0);
	}
	.hint,
	.error,
	.notice {
		margin: 0;
		max-width: 60ch;
		line-height: var(--leading);
	}
	.hint {
		color: var(--text-2);
		font-size: var(--step--1);
	}
	.error {
		color: var(--danger);
	}
	/* The alert and status regions stay in the page so they are announced, but take no space until they say something. */
	.live {
		display: grid;
		gap: var(--s-2);
	}
	.live:not(:has(p)) {
		margin-top: calc(-1 * var(--s-3));
	}
</style>
