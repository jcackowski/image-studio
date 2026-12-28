<script lang="ts" module>
	import { libraryPlace } from '#lib/client/library-place.ts';
	import { findSavedAhead } from '#lib/client/saved-library.ts';

	/** Where the library lives in this browser; null where neither a folder nor browser storage can be used. */
	const place = libraryPlace();
	/** The saved library, looked for as soon as this file runs, before the view's own code has arrived; used by the first start. */
	let early = place && findSavedAhead(place);
</script>

<script lang="ts">
	import '@fontsource-variable/geist';
	import '@fontsource-variable/geist-mono';
	import '#lib/styles/tokens.css';
	import '#lib/styles/global.css';
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Setup from '#lib/components/Setup/index.ts';
	import Studio from '#lib/components/Studio/index.ts';
	import { endBoot } from '#lib/client/boot.ts';
	import { clearImageUrls } from '#lib/client/library-image.ts';
	import { claim } from '#lib/client/session.ts';
	import { findSaved, openFolder } from '#lib/client/saved-library.ts';
	import { DEV_KEY, devKeyRequested, forgetKey, saveKey, takePending } from '#lib/client/settings.ts';
	import { checkCallback, exchange, readCallback, withoutCallback } from '#lib/client/oauth.ts';
	import { setConnection } from '#lib/client/connection.ts';
	import { startTracking, track, trackView } from '#lib/client/analytics.ts';
	import { viewOf } from '#lib/client/routes.ts';
	import { setApiKey, useFolder } from '#lib/data/context.ts';
	import type { LayoutProps } from './$types';

	/**
	 * Every view needs a library folder and an OpenRouter key. Until both are ready this shows setup (or why the app
	 * can't run here); then the app shell with the view the address names.
	 */
	let { children }: LayoutProps = $props();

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
	/** Bumped on every (re)connect, so the studio reloads from the new folder. */
	let connection = $state(0);
	/** Why the library is in use elsewhere: it already was when this page opened, or another tab took it. */
	let elsewhere = $state<'open' | 'taken'>('open');
	let elsewhereHeading = $state<HTMLHeadingElement>();
	onMount(startTracking);

	/** The view on screen, for usage stats: setup counts as its own view; null while nothing is shown yet. */
	const shownView = $derived(phase === 'setup' ? 'setup' : phase === 'ready' ? viewOf(page.route.id) : null);

	// Page views are sent to the server, so this runs as an effect: one each time the view changes, by its view
	// rather than its address (no session or recipe ids). A new session getting its address is the same view.
	$effect(() => {
		if (shownView) trackView(shownView);
	});

	// An effect because the loading mark is outside the app, in app.html. Once a library opens, the studio ends it instead.
	$effect(() => {
		if (phase !== 'loading' && phase !== 'ready') endBoot();
	});

	onMount(async () => {
		if (!place) {
			phase = 'unsupported';
			return;
		}
		if (!(await claim(onLost))) {
			// The other tab may change the library, so what was read ahead is dropped.
			await early;
			early = null;
			useFolder(null);
			showElsewhere('open');
			return;
		}
		await start();
	});

	async function start() {
		const saved = await (early ?? findSaved(place!));
		early = null;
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
		if (savedFolder && savedKey && (await place!.usable(savedFolder).catch(() => false))) connect(savedFolder, savedKey, remembered, 'saved');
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
		await goto(withoutCallback(url), { replace: true });
		const pending = await takePending();
		const problem = checkCallback(pending, reply.state);
		if (problem || !pending) {
			track('connect_openrouter', { variant: 'connect', result: 'failed' });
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
			track('connect_openrouter', { variant: 'connect', result: 'failed' });
			connectError = `Couldn't finish connecting to OpenRouter: ${(err as Error).message} Connect again.`;
			setupFolder = pending.folder;
			phase = 'setup';
			return true;
		}
		track('connect_openrouter', { variant: 'connect', result: 'ok' });
		savedKey = key;
		remembered = pending.remember;
		const folder = pending.folder ?? savedFolder;
		if (folder && (await place!.usable(folder).catch(() => false))) {
			if (pending.folder) await place!.remember(pending.folder).catch(() => {});
			connect(folder, key, pending.remember, 'setup');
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

	/** The key was deleted from this browser; nothing can call OpenRouter until a new one is entered. */
	function keyRemoved() {
		setApiKey('');
		savedKey = '';
	}

	function connect(folder: FileSystemDirectoryHandle, key: string, remember: boolean, from: 'setup' | 'saved' | 'settings' = 'settings') {
		track('open_library', { variant: place!.kind, source: from });
		connectError = '';
		setupFolder = null;
		remembered = remember;
		useFolder(openFolder(place!, folder));
		setApiKey(key);
		clearImageUrls();
		savedFolder = folder;
		savedKey = key;
		connection += 1;
		phase = 'ready';
	}

	// The Settings view changes the folder and key through these.
	setConnection({
		get folder() {
			return savedFolder;
		},
		get key() {
			return savedKey;
		},
		get remembered() {
			return remembered;
		},
		// Only read once a library is open, which needs a place.
		place: place!,
		connect,
		keyRemoved,
		async rememberKey(remember: boolean) {
			if (remember) await saveKey(savedKey);
			else await forgetKey();
			remembered = remember;
		}
	});
</script>

<svelte:head>
	<title>AI Image Studio</title>
</svelte:head>

{#if phase === 'unsupported'}
	<main class="notice" aria-labelledby="unsupported-h">
		<h1 id="unsupported-h">Open this page in a newer browser</h1>
		<p>AI Image Studio saves your images in a folder on your computer, or in the browser's own storage. This browser can do neither.</p>
		<p>Use Chrome or Edge, Firefox 111 or later, or Safari 26 or later (iPhone and iPad: iOS 26 or later).</p>
	</main>
{:else if phase === 'elsewhere'}
	<main class="notice" aria-labelledby="elsewhere-h">
		<h1 id="elsewhere-h" tabindex="-1" bind:this={elsewhereHeading}>
			{elsewhere === 'open' ? 'AI Image Studio is open in another tab' : 'AI Image Studio was opened in another tab'}
		</h1>
		<p>It can be used in one tab or window at a time, so two never change your library at once. Using it here closes it in the other one; anything still running there stops.</p>
		<button class="btn primary" type="button" onclick={useHere}>Use it here</button>
	</main>
{:else if phase === 'setup'}
	<Setup place={place!} savedFolder={setupFolder ?? savedFolder} {savedKey} {remembered} {connectError} onready={(folder, key, remember) => connect(folder, key, remember, 'setup')} onkeyremoved={keyRemoved} />
{/if}

{#if connection > 0}
	<!-- Hidden while another tab has the library. -->
	<div class="app" hidden={phase !== 'ready'}>
		<!-- A new connection (another folder or key) starts a fresh studio: nothing from the previous folder carries over. -->
		{#key connection}
			<Studio>
				{@render children()}
			</Studio>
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

	.notice {
		max-width: 36rem;
		margin: 0 auto;
		padding: var(--s-7) var(--s-4);
	}

	.notice h1:focus {
		outline: none;
	}

	.notice h1 {
		margin: 0 0 var(--s-3);
		font-size: var(--step-3);
		font-weight: 600;
		line-height: 1.2;
	}

	.notice p {
		margin: 0 0 var(--s-4);
		color: var(--text-2);
		line-height: var(--leading);
	}
</style>
