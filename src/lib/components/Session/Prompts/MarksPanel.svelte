<script lang="ts">
	import { MAX_MARKS, MARK_COLOURS, position, unfinishedNotes, type Mark } from '#lib/marks.ts';
	import Progress from './Progress.svelte';

	/**
	 * The marked changes in the message box, while there are any: each area's number, colour and note, then one
	 * toolbar with Clear, Edit marks and Send. The area notes are sent, with the references switched on.
	 */
	interface Props {
		marks: Mark[];
		/** The working image's number. */
		seq: number;
		disabled: boolean;
		/** Opens the Mark changes dialog. */
		onmark: () => void;
		onclear: () => void;
		onsend: () => void;
		/** Every area has a note and the model can take the image and its outlined copy. */
		cansend: boolean;
		/** Why Send waits, or empty. */
		block: string;
		/** How many references go with the marks, after the image and its outlined copy. */
		refs: number;
		/** Seconds the generation has taken, while it runs; null otherwise. */
		generating: number | null;
		/** Paid answers are held to download or discard: Send only says so, so it isn't the primary action. */
		held: boolean;
	}

	let { marks, seq, disabled, onmark, onclear, onsend, cansend, block, refs, generating, held }: Props = $props();

	const uid = $props.id();

	/** Areas whose note looks cut off (see unfinishedNotes); they can still be sent. */
	const unfinished = $derived(unfinishedNotes(marks));
	/** What goes with the areas: the references after the image (Image 1) and its outlined copy (Image 2). */
	const hint = $derived(
		refs === 0
			? 'Only these areas change.'
			: refs === 1
				? 'Only these areas change. The reference switched on goes with them as Image 3.'
				: `Only these areas change. The ${refs} references switched on go with them as Image 3–${refs + 2}.`
	);
</script>

<section class="marks" aria-labelledby="{uid}-h">
	<h3 class="title" id="{uid}-h">Marked changes on #{seq} <span class="mono hint">{marks.length}/{MAX_MARKS}</span></h3>
	<ol class="list">
		{#each marks as m, i (i)}
			<li>
				<span class="badge" aria-hidden="true" style:background="var(--mark-{i + 1})">{i + 1}</span>
				<span class="text">
					<span class="visually-hidden">Area {i + 1}, {MARK_COLOURS[i]}, {position(m.points)}: </span>
					{#if m.note.trim()}{m.note}{#if unfinished.includes(i + 1)}{' '}<span class="unfinished">(looks unfinished)</span>{/if}{:else}<span class="missing">No note yet</span>{/if}
				</span>
			</li>
		{/each}
	</ol>
	<p class="hint" id="{uid}-hint">{block || hint}</p>
	<div class="toolbar">
		<button class="btn" type="button" data-track="clear_marks" {disabled} onclick={onclear}>Clear</button>
		<button class="btn" type="button" data-track="edit_marks" {disabled} onclick={onmark}>Edit marks</button>
		<button class={['btn send', { primary: !held }]} type="button" data-track="send_marked" disabled={!cansend} aria-describedby="{uid}-hint" onclick={onsend}>
			{#if generating !== null}<Progress label="Generating" seconds={generating} />{:else}Send{/if}
		</button>
	</div>
</section>

<style>
	.marks {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
		container: marks / inline-size;
	}
	.title {
		margin: 0;
		font-size: var(--step--1);
		font-weight: 600;
	}
	/* Clear, Edit marks and Send: one size; Send, the one primary, at the far end. */
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
	.toolbar .btn {
		justify-content: center;
	}
	.send {
		min-width: 6.5rem;
		margin-left: auto;
	}
	/* The narrowest phones: Send gives up its minimum width so the three stay on one row. */
	@media (max-width: 22rem) {
		.send {
			min-width: 0;
		}
	}
	/* Too narrow for "Generating 12s" beside Clear and Edit marks: Send shows only the spinner and seconds, so the
	   three stay on one row. The status line announces the generation, so nothing is lost to screen readers. */
	@container marks (width < 24rem) {
		.send :global(.progress .text) {
			display: none;
		}
	}
	.hint {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.list {
		display: grid;
		gap: var(--s-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: baseline;
		gap: var(--s-2);
		font-size: var(--step--1);
		overflow-wrap: anywhere;
	}
	.badge {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 20px;
		height: 20px;
		font: 700 var(--step--2) / 1 var(--font-ui);
		color: var(--mark-text);
		border-radius: 999px;
		transform: translateY(4px);
	}
	.text {
		min-width: 0;
	}
	.unfinished {
		color: var(--text-2);
		font-weight: 600;
	}
	.missing {
		color: var(--danger);
		font-weight: 500;
	}
</style>
