<script lang="ts">
	import { onMount, tick } from 'svelte';
	import Setup from '#lib/components/Setup.svelte';
	import Studio from '#lib/components/Studio.svelte';
	import { clearImageUrls } from '#lib/client/library-image.ts';
	import { hasAccess, isSupported, loadSaved } from '#lib/client/settings.ts';
	import { setApiKey, useFolder } from '#lib/data/context.ts';
	import { handleFolder } from '#lib/data/folder-fsa.ts';

	type Phase = 'loading' | 'unsupported' | 'setup' | 'ready';

	let phase = $state<Phase>('loading');
	let savedFolder = $state<FileSystemDirectoryHandle | null>(null);
	let savedKey = $state('');
	let folderName = $state('');
	/** Bumped on every (re)connect, so the studio reloads from the new folder. */
	let connection = $state(0);

	onMount(async () => {
		if (!isSupported()) {
			phase = 'unsupported';
			return;
		}
		const saved = await loadSaved();
		savedFolder = saved.folder;
		savedKey = saved.key;
		// Straight in when the browser still allows the folder; otherwise a click is needed to ask again.
		if (saved.folder && saved.key && (await hasAccess(saved.folder).catch(() => false))) connect(saved.folder, saved.key);
		else phase = 'setup';
	});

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

	function connect(folder: FileSystemDirectoryHandle, key: string) {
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

{#if phase === 'setup'}
	<Setup {savedFolder} {savedKey} canCancel={connection > 0} onready={connect} oncancel={cancelSettings} />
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

	.unsupported h1 {
		margin: 0 0 var(--s-3);
		font-size: var(--step-3);
		font-weight: 600;
		line-height: 1.2;
	}

	.unsupported p {
		margin: 0;
		color: var(--text-2);
		line-height: var(--leading);
	}
</style>
