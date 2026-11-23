<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { confirmsName } from '#lib/data/workspaces.ts';

	/**
	 * A warning that only goes ahead once the user types a name exactly (same case, no extra spaces).
	 * Cancel has focus when it opens; Escape closes it.
	 */
	interface Props {
		title: string;
		/** What will happen, in a sentence or two. */
		message: string;
		/** The text to type. */
		expected: string;
		confirmLabel: string;
		/** Does the work; a thrown error is shown and the dialog stays open. */
		onconfirm: () => Promise<void>;
		onclose: () => void;
	}

	let { title, message, expected, confirmLabel, onconfirm, onclose }: Props = $props();

	let dialog = $state<HTMLDialogElement>();
	let cancelButton = $state<HTMLButtonElement>();
	let typed = $state('');
	let error = $state('');
	let working = $state(false);
	const matches = $derived(confirmsName(typed, expected));
	let returnFocus: HTMLElement | null = null;

	onMount(async () => {
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialog?.showModal();
		await tick();
		cancelButton?.focus();
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		// The button stays focusable while unavailable, so pressing it early does nothing rather than losing focus.
		if (!matches || working) return;
		working = true;
		error = '';
		try {
			await onconfirm();
			dialog?.close();
		} catch (err) {
			error = (err as Error).message;
		} finally {
			working = false;
		}
	}
</script>

<dialog
	bind:this={dialog}
	class="ttc"
	aria-labelledby="ttc-h"
	aria-describedby="ttc-msg"
	onclose={() => {
		onclose();
		// The control that opened it can be gone (a deleted workspace's button). Focus then goes to the current
		// item of a dialog still open underneath (the phone menu), or to the main view.
		if (returnFocus?.isConnected) returnFocus.focus();
		else {
			const under = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop();
			const target = under?.querySelector<HTMLElement>('[aria-current="true"]') ?? under?.querySelector<HTMLElement>('a, button') ?? document.querySelector<HTMLElement>('main');
			target?.focus();
		}
	}}
>
	<h2 id="ttc-h">{title}</h2>
	<p id="ttc-msg">{message}</p>
	<form onsubmit={submit} novalidate>
		<label class="field" for="ttc-input">
			<span>Type <strong class="mono">{expected}</strong> to confirm</span>
			<input id="ttc-input" type="text" autocomplete="off" spellcheck="false" bind:value={typed} disabled={working} aria-describedby="ttc-state" />
		</label>
		<p class="hint" id="ttc-state" aria-live="polite">
			{matches ? `The name matches. ${confirmLabel} is available.` : `${confirmLabel} stays unavailable until the name matches exactly.`}
		</p>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="row">
			<button class="btn danger" type="submit" aria-disabled={!matches || working ? 'true' : undefined}>{confirmLabel}</button>
			<button class="btn" type="button" bind:this={cancelButton} onclick={() => dialog?.close()}>Cancel</button>
		</div>
	</form>
</dialog>

<style>
	.ttc {
		width: min(28rem, calc(100vw - 2rem));
		padding: var(--s-5);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
	}
	.ttc::backdrop {
		background: rgb(5 10 20 / 0.55);
	}
	h2 {
		font-size: var(--step-1);
		margin-bottom: var(--s-2);
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
	}
	#ttc-msg {
		margin-bottom: var(--s-4);
	}
	form {
		display: grid;
		gap: var(--s-2);
	}
	.field strong {
		color: var(--text);
		overflow-wrap: anywhere;
	}
	input {
		font: inherit;
		font-size: var(--step-0);
		font-weight: 400;
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
		width: 100%;
		min-width: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
		margin-top: var(--s-2);
	}
	.btn[aria-disabled='true'] {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
