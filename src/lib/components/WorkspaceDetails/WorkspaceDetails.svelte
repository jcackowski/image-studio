<script lang="ts">
	import { tick } from 'svelte';
	import Modal from '#lib/components/Modal.svelte';
	import { detailsProblem, MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH, nameProblem } from '#lib/data/workspaces.ts';
	import type { WorkspaceEdit } from '#lib/types.ts';
	import RuleLines from './RuleLines.svelte';

	/**
	 * A workspace's name, its description (context for Clean up and Plan image) and its rules (sent with every image
	 * request in it). Save writes all three; Cancel or Escape discards the changes.
	 */
	interface Props {
		/** The saved name and details, which the fields start from. */
		initial: WorkspaceEdit;
		/** The names of the other workspaces, so a name in use is caught before saving; the data layer checks it too. */
		otherNames: string[];
		/** Saves the changes; a thrown error is shown above the buttons and the dialog stays open. */
		onsave: (edit: WorkspaceEdit) => Promise<void>;
		onclose: () => void;
	}

	let { initial, otherNames, onsave, onclose }: Props = $props();

	const uid = $props.id();
	let form = $state<HTMLFormElement>();
	let nameField = $state<HTMLInputElement>();
	// The fields start from the saved values and are then edited here; later changes to the prop are not wanted.
	// svelte-ignore state_referenced_locally
	let name = $state(initial.name);
	// svelte-ignore state_referenced_locally
	let description = $state(initial.description);
	// svelte-ignore state_referenced_locally
	let rules = $state([...initial.rules]);
	let nameError = $state('');
	let error = $state('');
	let saving = $state(false);

	const descriptionLength = $derived(description.trim().length);
	const descriptionOver = $derived(descriptionLength > MAX_DESCRIPTION_LENGTH);

	async function submit(e: SubmitEvent, close: () => void) {
		e.preventDefault();
		error = '';
		nameError = nameProblem(name, otherNames) ?? '';
		if (nameError || detailsProblem({ description, rules })) {
			// Each field with a problem says so; focus goes to the first.
			await tick();
			form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
			return;
		}
		saving = true;
		try {
			await onsave({ name, description, rules });
			close();
		} catch (err) {
			error = (err as Error).message;
			// The fields are re-enabled before focus goes back, so the problem can be fixed straight away.
			saving = false;
			await tick();
			nameField?.focus();
		} finally {
			saving = false;
		}
	}
</script>

<Modal --modal-width="36rem" initialFocus={() => nameField} {onclose}>
	{#snippet children({ headingId, close })}
		<h2 id={headingId}>Workspace details</h2>
		<form bind:this={form} onsubmit={(e) => submit(e, close)} novalidate>
			<div class="part">
				<label class="part-h" for="{uid}-name">Name</label>
				<input
					bind:this={nameField}
					id="{uid}-name"
					type="text"
					autocomplete="off"
					maxlength={MAX_NAME_LENGTH}
					bind:value={name}
					disabled={saving}
					aria-invalid={nameError ? 'true' : undefined}
					aria-describedby={nameError ? `${uid}-name-error ${uid}-name-hint` : `${uid}-name-hint`}
					oninput={() => (nameError = '')}
				/>
				<p class="hint" id="{uid}-name-hint">Up to {MAX_NAME_LENGTH} characters. Its results and source folder stay where they are.</p>
				{#if nameError}<p class="error" id="{uid}-name-error">{nameError}</p>{/if}
			</div>

			<div class="part">
				<label class="part-h" for="{uid}-description">Description <span class="optional">(optional)</span></label>
				<p class="hint" id="{uid}-description-hint">
					What this workspace is for and what kinds of images go in it. Clean up and Plan image read it; it isn't sent to the image model.
				</p>
				<textarea
					id="{uid}-description"
					rows="4"
					bind:value={description}
					disabled={saving}
					aria-invalid={descriptionOver ? 'true' : undefined}
					aria-describedby="{uid}-description-hint {uid}-description-count"
				></textarea>
				<p class={['hint', 'count', { over: descriptionOver }]} id="{uid}-description-count">
					{descriptionLength.toLocaleString('en')} of {MAX_DESCRIPTION_LENGTH.toLocaleString('en')} characters{#if descriptionOver}. Shorten the description to save it.{/if}
				</p>
			</div>

			<div class="part" role="group" aria-labelledby="{uid}-rules-h">
				<h3 class="part-h" id="{uid}-rules-h">Rules <span class="optional">(optional)</span></h3>
				<p class="hint" id="{uid}-rules-hint">
					Sent with every image in this workspace, after your message, in every session. Enter starts a new rule; empty ones are left out.
				</p>
				<RuleLines bind:rules disabled={saving} describedby="{uid}-rules-hint" />
			</div>

			{#if error}<p class="error" role="alert">{error}</p>{/if}
			<div class="row">
				<button class="btn primary" type="submit" disabled={saving}>Save</button>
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
		gap: var(--s-5);
	}
	.part {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	.part-h {
		font-size: var(--step-0);
		font-weight: 600;
		color: var(--text);
	}
	.optional {
		font-weight: 400;
		color: var(--text-2);
	}
	p {
		margin: 0;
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
	input[aria-invalid='true'],
	textarea[aria-invalid='true'] {
		border-color: var(--danger);
	}
	/* Grows with its text up to a limit, so a description can be read without scrolling inside the field. */
	textarea {
		max-height: 18rem;
		resize: none;
		field-sizing: content;
	}
	/* Left-aligned like the hints, since it also says when the description is too long. */
	.count {
		font-variant-numeric: tabular-nums;
	}
	.count.over {
		color: var(--danger);
		font-weight: 500;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
</style>
