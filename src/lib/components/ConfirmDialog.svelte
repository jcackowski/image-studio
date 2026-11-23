<script lang="ts">
	import { onMount, tick } from 'svelte';

	/** A warning with a danger button and Cancel. Cancel has focus when it opens; Escape closes it. */
	interface Props {
		title: string;
		/** What will happen, in a sentence or two. */
		message: string;
		/** What will be deleted or changed, shown as a list above the message. */
		details?: string[];
		confirmLabel: string;
		/** Does the work; a thrown error is shown and the dialog stays open. */
		onconfirm: () => Promise<void>;
		onclose: () => void;
	}

	let { title, message, details = [], confirmLabel, onconfirm, onclose }: Props = $props();

	let dialog = $state<HTMLDialogElement>();
	let cancelButton = $state<HTMLButtonElement>();
	let error = $state('');
	let working = $state(false);
	let returnFocus: HTMLElement | null = null;

	onMount(async () => {
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialog?.showModal();
		await tick();
		cancelButton?.focus();
	});

	async function confirm() {
		if (working) return;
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
	class="confirm-dialog"
	aria-labelledby="confirm-h"
	aria-describedby="confirm-msg"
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
	<h2 id="confirm-h">{title}</h2>
	<div id="confirm-msg">
		{#if details.length}
			<ul>
				{#each details as d (d)}<li>{d}</li>{/each}
			</ul>
		{/if}
		<p>{message}</p>
	</div>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<div class="row">
		<button class="btn danger" type="button" aria-disabled={working ? 'true' : undefined} onclick={confirm}>{confirmLabel}</button>
		<button class="btn" type="button" bind:this={cancelButton} onclick={() => dialog?.close()}>Cancel</button>
	</div>
</dialog>

<style>
	.confirm-dialog {
		width: min(28rem, calc(100vw - 2rem));
		padding: var(--s-5);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
	}
	.confirm-dialog::backdrop {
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
	ul {
		margin: 0 0 var(--s-3);
		padding-left: 1.25em;
		display: grid;
		gap: var(--s-1);
		overflow-wrap: anywhere;
	}
	.error {
		margin-top: var(--s-3);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
		margin-top: var(--s-4);
	}
	.btn[aria-disabled='true'] {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
