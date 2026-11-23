<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { handleFolder } from '../data/folder-fsa';
	import { openrouter, OpenRouterError } from '../data/openrouter';
	import { DEV_KEY, forgetKey, hasAccess, pickFolder, requestAccess, saveFolder, saveKey, savePending } from '../client/settings';
	import { authUrl, challengeFor, randomToken } from '../client/oauth';
	import { formatUsd } from '../client/api';
	import { DEFAULT_LIMIT, LIMIT_CHOICES, USD_PER_IMAGE_ESTIMATE } from '../config';
	import Icon from './Icon.svelte';
	import { SETTINGS_LABEL } from '../labels';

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

	/** The key in use: from Connect OpenRouter or saved earlier. Empty when there is none yet. */
	let activeKey = $state('');
	/** A key pasted under "Use my own API key". */
	let pasted = $state('');
	let remember = $state(true);
	let limit = $state<number>(DEFAULT_LIMIT);
	let notice = $state('');
	/** Set once Remove key has run: the app can't be used again until a key is entered. */
	let keyRemoved = $state(false);
	let keyInfo = $state<{ limit: number | null; remaining: number | null; reset: string | null; expires: string | null } | null>(null);
	let keyProblem = $state('');
	let pasteOpen = $state(false);
	let pasteInput = $state<HTMLInputElement>();
	let connectButton = $state<HTMLButtonElement>();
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

	/** About how many 1K images a limit pays for, rounded to the nearest 10. */
	function images(usd: number): number {
		return Math.round(usd / USD_PER_IMAGE_ESTIMATE / 10) * 10;
	}

	/** Dollars for the key's limit: "$10" for whole amounts, "$9.59" otherwise. */
	function dollars(usd: number): string {
		return Number.isInteger(usd) ? `$${usd}` : formatUsd(usd);
	}

	function date(iso: string): string {
		const d = new Date(iso);
		return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
	}

	/** The key's limit and expiry, from OpenRouter's free GET /key. */
	async function describeKey(key: string) {
		keyInfo = null;
		keyProblem = '';
		try {
			const res = await openrouter<{ data?: { limit?: number | null; limit_remaining?: number | null; limit_reset?: string | null; expires_at?: string | null } }>('/key', { key, timeoutMs: 15_000 });
			const d = res.data ?? {};
			const num = (v: unknown) => (typeof v === 'number' ? v : null);
			const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
			keyInfo = { limit: num(d.limit), remaining: num(d.limit_remaining), reset: str(d.limit_reset), expires: str(d.expires_at) };
		} catch (err) {
			if (err instanceof OpenRouterError && err.status === 401) keyProblem = 'OpenRouter no longer accepts this key. It may have expired or been deleted. Remove it and connect again.';
		}
	}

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

	/** Leaves for openrouter.ai, which sends the tab back here with a code for a new key. */
	async function connectOpenRouter() {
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
		connectButton?.focus();
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		notice = '';
		const key = activeKey || pasted.trim();
		if (!key) {
			if (pasteOpen) {
				await fail('Paste your OpenRouter API key, or use Connect OpenRouter.');
				pasteInput?.focus();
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
			try {
				await openrouter('/key', { key, timeoutMs: 15_000 });
			} catch (err) {
				const status = err instanceof OpenRouterError ? err.status : 0;
				if (status !== 401) return fail(`Could not check the key: ${(err as Error).message}`);
				return fail(activeKey ? 'OpenRouter no longer accepts this key. Remove it and connect again.' : 'OpenRouter did not accept that key. Check it and paste it again.');
			}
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

<main class="setup" aria-labelledby="setup-h">
	<h1 id="setup-h" tabindex="-1" bind:this={heading}>{canCancel ? SETTINGS_LABEL : 'Set up AI Image Studio'}</h1>
	<p class="lead">Your images, prompts and spending records are saved as files in a folder on this PC. Nothing is kept on a server.</p>

	<form onsubmit={submit} novalidate>
		<ol class="steps">
			<li class="step">
				<h2 class="step-title" id="or-title">OpenRouter</h2>
				{#if activeKey}
					<div class="connected" aria-labelledby="or-title">
						<p class="status">
							<span class="dot" aria-hidden="true"></span>
							{#if activeKey === DEV_KEY}Dev mode: no OpenRouter key. OpenRouter calls will fail.
							{:else}{remembered ? 'Connected. The key is saved in this browser.' : 'Connected. The key is kept only until this page is closed or reloaded.'}{/if}
						</p>
						{#if keyProblem}
							<p class="error">{keyProblem}</p>
						{:else if keyInfo}
							<p class="hint">
								{#if keyInfo.limit !== null}
									<span class="mono">{dollars(keyInfo.remaining ?? 0)}</span> left of a <span class="mono">{dollars(keyInfo.limit)}</span>{keyInfo.reset ? ` ${keyInfo.reset}` : ''} limit.
								{:else}
									No spending limit on this key. <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer">Set one on OpenRouter (opens in a new tab)</a>.
								{/if}
								{#if keyInfo.expires}Expires {date(keyInfo.expires)}.{/if}
							</p>
						{/if}
					</div>
					<div>
						<button class="btn" type="button" disabled={busy} onclick={removeKey}>Remove key</button>
					</div>
					<p class="hint">Removing it only clears it from this browser. The key itself works until it expires; delete it on OpenRouter to stop it sooner.</p>
				{:else}
					<p class="hint intro">Image Studio makes images through OpenRouter. You pay OpenRouter per image; this app never sees your payment details.</p>

					<fieldset class="limits">
						<legend>Suggested spending limit</legend>
						<div class="limit-row">
							{#each LIMIT_CHOICES as usd (usd)}
								<label class="limit">
									<input type="radio" name="limit" value={usd} bind:group={limit} disabled={busy} />
									<span class="amount">${usd}</span>
									<span class="estimate">about {images(usd)} images</span>
								</label>
							{/each}
						</div>
					</fieldset>
					<p class="hint">
						The limit is a cap, not a charge. You add credits on OpenRouter, and the money goes only to them.
						<a href="https://openrouter.ai/credits" target="_blank" rel="noopener noreferrer">Add credits (opens in a new tab)</a>.
					</p>

					<div class="connect">
						<button class="btn primary" type="button" disabled={busy} onclick={connectOpenRouter} bind:this={connectButton}>Connect OpenRouter</button>
						<p class="hint">Takes you to OpenRouter to sign in or create an account, then back here.</p>
					</div>

					<details class="paste" bind:open={pasteOpen}>
						<summary>Use my own API key</summary>
						<div class="paste-body">
							<label class="field" for="key">
								OpenRouter API key
								<input id="key" type="password" autocomplete="off" spellcheck="false" bind:value={pasted} bind:this={pasteInput} disabled={busy} aria-describedby="key-hint" />
							</label>
							<p class="hint" id="key-hint">
								Sent only to openrouter.ai. Set a credit limit on the key, so a mistake can't overspend.
								<a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">Manage keys (opens in a new tab)</a>.
							</p>
						</div>
					</details>
				{/if}

				<label class="remember">
					<input type="checkbox" bind:checked={remember} disabled={busy} />
					<span>Remember on this device</span>
				</label>
				<p class="hint remember-hint">Untick on a shared computer: the key is then forgotten when this page closes.</p>
			</li>
			<li class="step">
				<h2 class="step-title" id="folder-title">Library folder</h2>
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

	a {
		color: var(--accent);
		text-underline-offset: 2px;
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

	.step .hint {
		margin: 0;
		line-height: var(--leading);
		max-width: 60ch;
	}

	/* Spending limit: three choices side by side (stacked on narrow screens), the selected one in the accent. */
	.limits {
		margin: var(--s-2) 0 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}

	.limits legend {
		padding: 0;
		margin-bottom: var(--s-2);
		font-size: var(--step--1);
		font-weight: 500;
		color: var(--text-2);
	}

	.limit-row {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--s-2);
	}

	.limit {
		position: relative;
		display: grid;
		gap: 2px;
		padding: var(--s-3);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
		cursor: pointer;
		min-width: 0;
	}

	.limit:hover {
		background: var(--surface-2);
	}

	.limit:has(input:checked) {
		border-color: var(--accent);
		background: var(--accent-soft);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.limit:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: var(--focus-offset);
	}

	/* The native radio stays in the accessibility tree and takes clicks on the whole label. */
	.limit input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.amount {
		font: 600 var(--step-2) / 1.1 var(--font-ui);
		letter-spacing: -0.01em;
		color: var(--text);
		font-variant-numeric: tabular-nums;
	}

	.estimate {
		font-size: var(--step--1);
		color: var(--text-2);
		line-height: 1.3;
	}

	.limit:has(input:checked) .estimate {
		color: var(--text);
	}

	.connect {
		display: grid;
		gap: var(--s-2);
		justify-items: start;
		margin-top: var(--s-2);
	}

	.paste {
		margin-top: var(--s-2);
	}

	.paste summary {
		display: inline-flex;
		align-items: center;
		min-height: var(--target-min);
		cursor: pointer;
		gap: var(--s-1);
		font-size: var(--step--1);
		font-weight: 500;
		color: var(--text-2);
		list-style: none;
	}

	.paste summary::-webkit-details-marker {
		display: none;
	}

	.paste summary::before {
		content: '';
		width: 0.4rem;
		height: 0.4rem;
		border-right: 1.5px solid currentColor;
		border-bottom: 1.5px solid currentColor;
		transform: rotate(-45deg);
		margin-right: var(--s-1);
	}

	.paste[open] summary::before {
		transform: rotate(45deg);
	}

	.paste-body {
		display: grid;
		gap: var(--s-2);
		padding-top: var(--s-2);
	}

	.connected {
		display: grid;
		gap: var(--s-1);
		padding: var(--s-3);
		background: var(--surface-2);
		border-radius: var(--r-control);
	}

	.status {
		display: flex;
		align-items: baseline;
		gap: var(--s-2);
		color: var(--text);
	}

	.dot {
		flex: none;
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--ok);
		transform: translateY(-1px);
	}

	.remember {
		display: inline-flex;
		align-items: center;
		gap: var(--s-2);
		min-height: var(--target-min);
		margin-top: var(--s-3);
		cursor: pointer;
		justify-self: start;
	}

	.remember input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--accent);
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
		/* Stacked: one row per limit, the amount on the left and the estimate beside it. */
		.limit-row {
			grid-template-columns: minmax(0, 1fr);
		}
		.limit {
			grid-template-columns: 3rem minmax(0, 1fr);
			align-items: baseline;
			gap: var(--s-2);
			padding: var(--s-2) var(--s-3);
			padding-right: var(--s-2);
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
