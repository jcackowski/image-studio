<script lang="ts">
	import { DEV_KEY } from '#lib/client/settings.ts';
	import { formatUsd } from '#lib/client/format.ts';
	import { DEFAULT_LIMIT, KEY_EXPIRATION, LIMIT_CHOICES, USD_PER_IMAGE_ESTIMATE } from '#lib/config.ts';
	import type { KeyInfo } from '#lib/data/api.ts';

	/** The OpenRouter step: Connect OpenRouter or a pasted key, or the connected key's limit and Remove key. */
	interface Props {
		/** The id of the step's heading. */
		titleId: string;
		/** The key in use: from Connect OpenRouter or saved earlier. Empty when there is none yet. */
		activeKey: string;
		/** True when the key is saved in this browser, false when it is only kept in memory. */
		remembered: boolean;
		keyInfo: KeyInfo | null;
		/** Why OpenRouter no longer accepts the key in use, if it doesn't. */
		keyProblem: string;
		busy: boolean;
		/** A key pasted under "Use my own API key". */
		pasted: string;
		remember: boolean;
		pasteOpen: boolean;
		onconnect: (limit: number) => void;
		onremove: () => void;
	}

	let { titleId, activeKey, remembered, keyInfo, keyProblem, busy, pasted = $bindable(), remember = $bindable(), pasteOpen = $bindable(), onconnect, onremove }: Props = $props();

	const uid = $props.id();
	let limit = $state<number>(DEFAULT_LIMIT);
	let pasteInput = $state<HTMLInputElement>();
	let connectButton = $state<HTMLButtonElement>();

	export function focusPaste() {
		pasteInput?.focus();
	}

	export function focusConnect() {
		connectButton?.focus();
	}

	/** What one 1K image costs, in whole cents. */
	const centsPerImage = Math.round(USD_PER_IMAGE_ESTIMATE * 100);
	/** Days a new key lasts, from OpenRouter's expiration value ("90-days"). */
	const expiryDays = parseInt(KEY_EXPIRATION, 10);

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
</script>

{#if activeKey}
	<div class="connected" aria-labelledby={titleId}>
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
		{#if activeKey !== DEV_KEY}
			<p class="hint"><a href="https://openrouter.ai/credits" target="_blank" rel="noopener noreferrer">Add credits on OpenRouter (opens in a new tab)</a></p>
		{/if}
	</div>
	{@render remembering()}
	<div>
		<button class="btn" type="button" disabled={busy} onclick={onremove}>Remove key</button>
	</div>
	<p class="hint">Removing it only clears it from this browser. The key itself works until it expires; delete it on OpenRouter to stop it sooner.</p>
{:else}
	<p class="hint intro">Image Studio is free. Images are made by OpenRouter, which charges your own OpenRouter account about {centsPerImage}¢ each. This app never sees your payment details.</p>

	<div class="cap">
		<label class="cap-line" for="{uid}-cap">
			Cap this key at
			<span class="cap-pick">
				<select id="{uid}-cap" bind:value={limit} disabled={busy} aria-describedby="{uid}-cap-estimate {uid}-cap-hint">
					{#each LIMIT_CHOICES as usd (usd)}
						<option value={usd}>${usd}</option>
					{/each}
				</select>
			</span>
		</label>
		<span class="hint" id="{uid}-cap-estimate">(about {images(limit)} images)</span>
	</div>
	<p class="hint" id="{uid}-cap-hint">OpenRouter shows this cap and a {expiryDays}-day expiry before you approve the key, and you can change either there. A cap limits spending; it isn't a charge.</p>

	<div class="connect">
		<button class="btn primary" type="button" data-track="connect_openrouter" disabled={busy} onclick={() => onconnect(limit)} bind:this={connectButton}>Connect OpenRouter</button>
		<p class="hint">Takes you to OpenRouter to sign in or create an account, then back here.</p>
	</div>

	<details class="paste" bind:open={pasteOpen}>
		<summary>Use my own API key</summary>
		<div class="paste-body">
			<label class="field" for="{uid}-key">
				OpenRouter API key
				<input id="{uid}-key" type="password" autocomplete="off" spellcheck="false" bind:value={pasted} bind:this={pasteInput} disabled={busy} aria-describedby="{uid}-key-hint" />
			</label>
			<p class="hint" id="{uid}-key-hint">
				Sent only to openrouter.ai. Set a credit limit on the key, so a mistake can't overspend.
				<a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">Manage keys (opens in a new tab)</a>.
			</p>
		</div>
	</details>
	{@render remembering()}
{/if}

<!-- Where the key is kept: under a connected key's details, or after the ways to get a key. -->
{#snippet remembering()}
	<label class="remember">
		<input type="checkbox" bind:checked={remember} disabled={busy} />
		<span>Remember on this device</span>
	</label>
	<p class="hint remember-hint">Untick on a shared computer: the key is then forgotten when this page closes.</p>
{/snippet}

<style>
	a {
		color: var(--accent);
		text-underline-offset: 2px;
	}

	.hint {
		margin: 0;
		line-height: var(--leading);
		max-width: 60ch;
	}

	.error {
		color: var(--danger);
	}

	/* Spending cap: a sentence with the dropdown in it, wrapping on narrow screens. */
	.cap {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-1) var(--s-2);
		margin-top: var(--s-2);
	}

	.cap-line {
		display: inline-flex;
		align-items: baseline;
		gap: 0.3em;
		color: var(--text);
	}

	/* The dropdown reads as a word in the sentence: accent text, a dashed underline and a small chevron. */
	.cap-pick {
		position: relative;
		display: inline-flex;
		align-items: center;
	}

	.cap-pick::after {
		content: '';
		position: absolute;
		right: 0.15em;
		top: 50%;
		width: 0.35em;
		height: 0.35em;
		border-right: 1.5px solid var(--accent);
		border-bottom: 1.5px solid var(--accent);
		transform: translateY(-70%) rotate(45deg);
		pointer-events: none;
	}

	.cap select {
		appearance: none;
		width: auto;
		min-height: var(--target-min);
		padding: 0 1em 0 0;
		border: 0;
		border-bottom: 1.5px dashed var(--accent);
		border-radius: 0;
		background: transparent;
		color: var(--accent);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}

	.cap select:hover:not(:disabled) {
		border-bottom-style: solid;
	}

	.cap select:disabled {
		cursor: default;
	}

	.cap option {
		color: var(--text);
		background: var(--surface);
		font-weight: 400;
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
	/* Wider than a phone, the box hugs its text instead of stretching across the view. */
	@media (min-width: 50.01rem) {
		.connected {
			width: fit-content;
			max-width: 100%;
		}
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
</style>
