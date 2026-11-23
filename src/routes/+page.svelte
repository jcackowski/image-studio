<script lang="ts">
	import { onMount, tick } from 'svelte';
	import Setup from '#lib/components/Setup.svelte';
	import Studio from '#lib/components/Studio.svelte';
	import { clearDrafts } from '#lib/client/drafts.ts';
	import { clearImageUrls } from '#lib/client/library-image.ts';
	import { claim } from '#lib/client/session.ts';
	import { DEV_KEY, devKeyRequested, forgetKey, hasAccess, isSupported, loadSaved, saveFolder, saveKey, takePending } from '#lib/client/settings.ts';
	import { checkCallback, exchange, readCallback, withoutCallback } from '#lib/client/oauth.ts';
	import { setApiKey, useFolder } from '#lib/data/context.ts';
	import { handleFolder } from '#lib/data/folder-fsa.ts';

	type Phase = 'loading' | 'unsupported' | 'elsewhere' | 'setup' | 'ready';

	let phase = $state<Phase>('loading');
	let savedFolder = $state<FileSystemDirectoryHandle | null>(null);
	let savedKey = $state('');
	/** False when the key is only kept in memory ("Remember on this device" unticked). */
	let remembered = $state(true);
	/** A folder chosen on setup before leaving for OpenRouter, shown as chosen on return. */
	let setupFolder = $state<FileSystemDirectoryHandle | null>(null);
	/** Why the last Connect OpenRouter didn't finish. */
	let connectError = $state('');
	let folderName = $state('');
	/** Bumped on every (re)connect, so the studio reloads from the new folder. */
	let connection = $state(0);
	/** Why the library is in use elsewhere: it already was when this page opened, or another tab took it. */
	let elsewhere = $state<'open' | 'taken'>('open');
	let elsewhereHeading = $state<HTMLHeadingElement>();

	onMount(async () => {
		if (!isSupported()) {
			phase = 'unsupported';
			return;
		}
		if (!(await claim(onLost))) {
			showElsewhere('open');
			return;
		}
		await start();
	});

	async function start() {
		const saved = await loadSaved();
		savedFolder = saved.folder;
		if (!savedKey) {
			savedKey = saved.key;
			remembered = true;
		}
		if (await finishConnect()) return;
		if (devKeyRequested(new URL(location.href))) {
			savedKey = DEV_KEY;
			remembered = false;
		}
		// Straight in when the browser still allows the folder; otherwise a click is needed to ask again.
		if (saved.folder && savedKey && (await hasAccess(saved.folder).catch(() => false))) connect(saved.folder, savedKey, remembered);
		else phase = 'setup';
	}

	/**
	 * Back from openrouter.ai after Connect OpenRouter: swaps the code for a key. Returns true when it
	 * has decided what to show; false when this isn't a return from OpenRouter.
	 */
	async function finishConnect(): Promise<boolean> {
		const url = new URL(location.href);
		const reply = readCallback(url);
		if (!reply) return false;
		// The code works once; keep it out of the address bar, history and bookmarks.
		history.replaceState(history.state, '', withoutCallback(url));
		const pending = await takePending();
		const problem = checkCallback(pending, reply.state);
		if (problem || !pending) {
			connectError = `Couldn't finish connecting to OpenRouter. ${problem} Connect again.`;
			phase = 'setup';
			return true;
		}
		let key: string;
		try {
			key = await exchange(reply.code, pending.verifier);
			if (pending.remember) await saveKey(key);
			else await forgetKey();
		} catch (err) {
			connectError = `Couldn't finish connecting to OpenRouter: ${(err as Error).message} Connect again.`;
			setupFolder = pending.folder;
			phase = 'setup';
			return true;
		}
		savedKey = key;
		remembered = pending.remember;
		const folder = pending.folder ?? savedFolder;
		if (folder && (await hasAccess(folder).catch(() => false))) {
			if (pending.folder) await saveFolder(pending.folder).catch(() => {});
			connect(folder, key, pending.remember);
		} else {
			setupFolder = pending.folder;
			phase = 'setup';
		}
		return true;
	}

	async function showElsewhere(reason: 'open' | 'taken') {
		elsewhere = reason;
		phase = 'elsewhere';
		await tick();
		elsewhereHeading?.focus();
	}

	/** Another tab took over: stop using the folder here, so the two can't both write to it. */
	function onLost() {
		useFolder(null);
		showElsewhere('taken');
	}

	async function useHere() {
		await claim(onLost, true);
		await start();
	}

	/** The control that opened settings, focused again on Cancel. */
	let returnFocus: HTMLElement | null = null;

	function openSettings() {
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		phase = 'setup';
	}

	async function cancelSettings() {
		phase = 'ready';
		await tick();
		returnFocus?.focus();
	}

	/** The key was deleted from this browser; nothing can call OpenRouter until a new one is entered. */
	function keyRemoved() {
		setApiKey('');
		savedKey = '';
	}

	async function connect(folder: FileSystemDirectoryHandle, key: string, remember: boolean) {
		connectError = '';
		setupFolder = null;
		remembered = remember;
		// Work in progress belongs to one library: another folder's workspace ids could coincide, so its drafts go.
		const same = savedFolder ? await folder.isSameEntry(savedFolder).catch(() => false) : false;
		if (!same) {
			try {
				clearDrafts(localStorage);
			} catch {
				// Storage can be unavailable; then there are no saved drafts either.
			}
		}
		useFolder(handleFolder(folder));
		setApiKey(key);
		clearImageUrls();
		savedFolder = folder;
		savedKey = key;
		folderName = folder.name;
		connection += 1;
		phase = 'ready';
	}
</script>

{#if phase === 'unsupported'}
	<main class="unsupported" aria-labelledby="unsupported-h">
		<h1 id="unsupported-h">Open this page in Chrome or Edge</h1>
		<p>AI Image Studio saves your images straight into a folder on your PC. Only Chrome and Edge on a computer let a web page do that.</p>
	</main>
{/if}

{#if phase === 'elsewhere'}
	<main class="unsupported" aria-labelledby="elsewhere-h">
		<h1 id="elsewhere-h" tabindex="-1" bind:this={elsewhereHeading}>
			{elsewhere === 'open' ? 'AI Image Studio is open in another tab' : 'AI Image Studio was opened in another tab'}
		</h1>
		<p>It can be used in one tab or window at a time, so two never change your library folder at once. Using it here closes it in the other one; anything still running there stops.</p>
		<button class="btn primary" type="button" onclick={useHere}>Use it here</button>
	</main>
{/if}

{#if phase === 'setup'}
	<Setup savedFolder={setupFolder ?? savedFolder} {savedKey} {remembered} {connectError} canCancel={connection > 0} onready={connect} oncancel={cancelSettings} onkeyremoved={keyRemoved} />
{/if}

{#if connection > 0}
	<div class="app" hidden={phase !== 'ready'}>
		{#key connection}
			<Studio {folderName} onsettings={openSettings} />
		{/key}
	</div>
{/if}

<style>
	.app {
		display: contents;
	}

	.app[hidden] {
		display: none;
	}

	.unsupported {
		max-width: 36rem;
		margin: 0 auto;
		padding: var(--s-7) var(--s-4);
	}

	.unsupported h1:focus {
		outline: none;
	}

	.unsupported h1 {
		margin: 0 0 var(--s-3);
		font-size: var(--step-3);
		font-weight: 600;
		line-height: 1.2;
	}

	.unsupported p {
		margin: 0 0 var(--s-4);
		color: var(--text-2);
		line-height: var(--leading);
	}
</style>
