<script lang="ts">
	import { tick } from 'svelte';
	import Modal from '#lib/components/Modal.svelte';

	/** Names or renames something (a workspace or a session): a name field, Save and Cancel, and inline errors. */
	interface Props {
		heading: string;
		/** Under the field: the length limit and what the name is used for. */
		hint: string;
		/** The longest name the field accepts; the data layer checks it too. */
		maxLength: number;
		/** The current name when renaming. */
		initial?: string;
		saveLabel?: string;
		/** Saves the name; a thrown error is shown under the field and the dialog stays open. */
		onsave: (name: string) => Promise<void>;
		onclose: () => void;
	}

	let { heading, hint, maxLength, initial = '', saveLabel = 'Save', onsave, onclose }: Props = $props();

	const id = $props.id();
	let input = $state<HTMLInputElement>();
	// The field starts from the current name and is then edited here; later changes to the prop are not wanted.
	// svelte-ignore state_referenced_locally
	let name = $state(initial);
	let error = $state('');
	let saving = $state(false);

	async function submit(e: SubmitEvent, close: () => void) {
		e.preventDefault();
		saving = true;
		error = '';
		try {
			await onsave(name);
			close();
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

<Modal --modal-width="26rem" initialFocus={() => (input?.select(), input)} {onclose}>
	{#snippet children({ headingId, close })}
		<h2 id={headingId}>{heading}</h2>
		<form onsubmit={(e) => submit(e, close)} novalidate>
			<label class="field" for="{id}-name">
				Name
				<input
					bind:this={input}
					id="{id}-name"
					type="text"
					autocomplete="off"
					maxlength={maxLength}
					bind:value={name}
					disabled={saving}
					aria-invalid={error ? 'true' : undefined}
					aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
				/>
			</label>
			<p class="hint" id="{id}-hint">{hint}</p>
			{#if error}<p class="error" id="{id}-error">{error}</p>{/if}
			<div class="row">
				<button class="btn primary" type="submit" disabled={saving}>{saveLabel}</button>
				<button class="btn" type="button" onclick={close}>Cancel</button>
			</div>
		</form>
	{/snippet}
</Modal>

<style>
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
