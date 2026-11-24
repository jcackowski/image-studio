<script lang="ts">
	import { onMount, tick } from 'svelte';

	/**
	 * One dialog for naming a new workspace or renaming one (or, with `heading` and `hint`, renaming a session):
	 * a name field, Save and Cancel, and inline errors.
	 */
	interface Props {
		mode: 'create' | 'rename';
		/** Replaces the workspace heading and hint, for renaming something else. */
		heading?: string;
		hint?: string;
		/** The current name when renaming. */
		initial?: string;
		/** Saves the name; a thrown error is shown under the field and the dialog stays open. */
		onsave: (name: string) => Promise<void>;
		onclose: () => void;
	}

	let { mode, heading, hint, initial = '', onsave, onclose }: Props = $props();

	let dialog = $state<HTMLDialogElement>();
	let input = $state<HTMLInputElement>();
	let name = $state('');
	let error = $state('');
	let saving = $state(false);
	/** The control that opened the dialog, focused again when it closes. */
	let returnFocus: HTMLElement | null = null;

	onMount(async () => {
		name = initial;
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialog?.showModal();
		await tick();
		input?.select();
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		error = '';
		try {
			await onsave(name);
			dialog?.close();
		} catch (err) {
			error = (err as Error).message;
			// The field is re-enabled before focus goes back to it, so the error can be fixed straight away.
			saving = false;
			await tick();
			input?.focus();
		} finally {
			saving = false;
		}
	}
</script>

<dialog
	bind:this={dialog}
	class="ws-dialog"
	aria-labelledby="ws-dialog-h"
	onclose={() => {
		onclose();
		returnFocus?.focus();
	}}
>
	<h2 id="ws-dialog-h">{heading ?? (mode === 'create' ? 'New workspace' : 'Rename workspace')}</h2>
	<form onsubmit={submit} novalidate>
		<label class="field" for="ws-name">
			Name
			<input
				bind:this={input}
				id="ws-name"
				type="text"
				autocomplete="off"
				maxlength="120"
				bind:value={name}
				disabled={saving}
				aria-invalid={error ? 'true' : undefined}
				aria-describedby={error ? 'ws-name-error ws-name-hint' : 'ws-name-hint'}
			/>
		</label>
		<p class="hint" id="ws-name-hint">
			{#if hint}{hint}{:else if mode === 'create'}Up to 60 characters. Its source artwork folder is named after it.{:else}Up to 60 characters. Its results and source folder stay where they are.{/if}
		</p>
		{#if error}<p class="error" id="ws-name-error">{error}</p>{/if}
		<div class="row">
			<button class="btn primary" type="submit" disabled={saving}>{mode === 'create' ? 'Create' : 'Save'}</button>
			<button class="btn" type="button" onclick={() => dialog?.close()}>Cancel</button>
		</div>
	</form>
</dialog>

<style>
	.ws-dialog {
		width: min(26rem, calc(100vw - 2rem));
		padding: var(--s-5);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
	}
	.ws-dialog::backdrop {
		background: rgb(5 10 20 / 0.55);
	}
	h2 {
		font-size: var(--step-1);
		margin-bottom: var(--s-4);
	}
	form {
		display: grid;
		gap: var(--s-2);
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
	input[aria-invalid='true'] {
		border-color: var(--danger);
	}
	p {
		margin: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
		margin-top: var(--s-2);
	}
</style>
