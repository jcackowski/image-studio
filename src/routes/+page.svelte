<script lang="ts">
	import { onMount, tick } from 'svelte';
	import Setup from '#lib/components/Setup.svelte';
	import Studio from '#lib/components/Studio.svelte';
	import { clearDrafts } from '#lib/client/drafts.ts';
	import { clearImageUrls } from '#lib/client/library-image.ts';
	import { claim } from '#lib/client/session.ts';
	import { hasAccess, isSupported, loadSaved } from '#lib/client/settings.ts';
	import { setApiKey, useFolder } from '#lib/data/context.ts';
	import { handleFolder } from '#lib/data/folder-fsa.ts';

	type Phase = 'loading' | 'unsupported' | 'elsewhere' | 'setup' | 'ready';

	let phase = $state<Phase>('loading');
	let savedFolder = $state<FileSystemDirectoryHandle | null>(null);
	let savedKey = $state('');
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
		savedKey = saved.key;
		// Straight in when the browser still allows the folder; otherwise a click is needed to ask again.
		if (saved.folder && saved.key && (await hasAccess(saved.folder).catch(() => false))) connect(saved.folder, saved.key);
		else phase = 'setup';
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

	async function connect(folder: FileSystemDirectoryHandle, key: string) {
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
	<Setup {savedFolder} {savedKey} canCancel={connection > 0} onready={connect} oncancel={cancelSettings} onkeyremoved={keyRemoved} />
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
