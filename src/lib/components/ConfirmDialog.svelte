<script lang="ts">
	import type { Snippet } from 'svelte';
	import Modal from '#lib/components/Modal.svelte';

	/** A warning with a danger button and Cancel. Cancel has focus when it opens, so Enter right away deletes nothing. */
	interface Props {
		title: string;
		/** What will happen, in a sentence or two. */
		message: string;
		/** What will be deleted or changed, shown as a list above the message. */
		details?: string[];
		/** Shown beside the message, e.g. the image being deleted. */
		preview?: Snippet;
		confirmLabel: string;
		/** Does the work; a thrown error is shown and the dialog stays open. */
		onconfirm: () => Promise<void>;
		/** Another way out besides Cancel (e.g. Back up first): closes the dialog, then runs. */
		alternative?: { label: string; onclick: () => void };
		onclose: () => void;
	}

	let { title, message, details = [], preview, confirmLabel, onconfirm, alternative, onclose }: Props = $props();

	const uid = $props.id();
	const msgId = `${uid}-msg`;
	let cancelButton = $state<HTMLButtonElement>();
	let error = $state('');
	let working = $state(false);

	async function confirm(close: () => void) {
		if (working) return;
		working = true;
		error = '';
		try {
			await onconfirm();
			close();
		} catch (err) {
			error = (err as Error).message;
		} finally {
			working = false;
		}
	}
</script>

<Modal describedby={msgId} initialFocus={() => cancelButton} {onclose}>
	{#snippet children({ headingId, close })}
		<h2 id={headingId}>{title}</h2>
		<div id={msgId} class={{ "with-preview": preview }}>
			{#if preview}{@render preview()}{/if}
			<div>
				{#if details.length}
					<ul>
						{#each details as d (d)}<li>{d}</li>{/each}
					</ul>
				{/if}
				<p>{message}</p>
			</div>
		</div>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="row">
			<button class="btn danger" type="button" aria-disabled={working ? 'true' : undefined} onclick={() => confirm(close)}>{confirmLabel}</button>
			{#if alternative}
				<button
					class="btn"
					type="button"
					disabled={working}
					onclick={() => {
						close();
						alternative.onclick();
					}}>{alternative.label}</button
				>
			{/if}
			<button class="btn" type="button" bind:this={cancelButton} onclick={close}>Cancel</button>
		</div>
	{/snippet}
</Modal>

<style>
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
	.with-preview {
		display: grid;
		grid-template-columns: 5rem minmax(0, 1fr);
		gap: var(--s-3);
		align-items: start;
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
