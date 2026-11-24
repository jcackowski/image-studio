<script lang="ts">
	import { DEV_KEY } from '#lib/client/settings.ts';
	import { formatUsd } from '#lib/client/format.ts';
	import { DEFAULT_LIMIT, LIMIT_CHOICES, USD_PER_IMAGE_ESTIMATE } from '#lib/config.ts';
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
	</div>
	<div>
		<button class="btn" type="button" disabled={busy} onclick={onremove}>Remove key</button>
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
		<button class="btn primary" type="button" disabled={busy} onclick={() => onconnect(limit)} bind:this={connectButton}>Connect OpenRouter</button>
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
{/if}

<label class="remember">
	<input type="checkbox" bind:checked={remember} disabled={busy} />
	<span>Remember on this device</span>
</label>
<p class="hint remember-hint">Untick on a shared computer: the key is then forgotten when this page closes.</p>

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

	@media (max-width: 480px) {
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
	}
</style>
