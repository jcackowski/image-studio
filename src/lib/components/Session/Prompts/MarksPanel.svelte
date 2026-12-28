<script lang="ts">
	import { MAX_MARKS, MARK_COLOURS, position, unfinishedNotes, type Mark } from '#lib/marks.ts';
	import type { Snippet } from 'svelte';
	import MarkBadge from './MarkBadge.svelte';
	import Progress from './Progress.svelte';

	/**
	 * The marked changes in the message box, while there are any: Edit marks and Clear beside the heading, each area's
	 * number, colour and note (long ones shortened until asked for), then Clean up and Send. The area notes are sent,
	 * with the references switched on.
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
		/** The first-use question about Clean up's model is open: its answer is the primary action, not Send. */
		choosing: boolean;
		/** Which picture each image number in the notes is. */
		key: Snippet;
		/** Who cleaned the notes up, with Undo; nothing when they are your own. */
		cleaned: Snippet;
		/** The first-use question about Clean up's model, above the buttons. */
		notice: Snippet;
		/** The Clean up button. */
		cleanup: Snippet;
	}

	let { marks, seq, disabled, onmark, onclear, onsend, cansend, block, refs, generating, held, choosing, key, cleaned, notice, cleanup }: Props = $props();

	const uid = $props.id();

	/** Areas whose note looks cut off (see unfinishedNotes); they can still be sent. */
	const unfinished = $derived(unfinishedNotes(marks));
	/** Notes longer than this are cut to three lines, with a button to show them whole. */
	const LONG_NOTE = 160;
	const long = $derived(marks.some((m) => m.note.length > LONG_NOTE));
	let full = $state(false);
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
	<div class="head">
		<h3 class="title" id="{uid}-h">Marked changes on #{seq} <span class="mono hint">{marks.length}/{MAX_MARKS}</span></h3>
		<span class="links">
			<button class="link" type="button" data-track="edit_marks" {disabled} onclick={onmark}>Edit marks</button>
			<button class="link" type="button" data-track="clear_marks" {disabled} onclick={onclear}>Clear</button>
		</span>
	</div>
	<ol class={['list', { short: long && !full }]} id="{uid}-notes">
		{#each marks as m, i (i)}
			<li>
				<MarkBadge n={i + 1} />
				<span class="text">
					<span class="visually-hidden">Area {i + 1}, {MARK_COLOURS[i]}, {position(m.points)}: </span>
					{#if m.note.trim()}{m.note}{#if unfinished.includes(i + 1)}{' '}<span class="unfinished">(looks unfinished)</span>{/if}{:else}<span class="missing">No note yet</span>{/if}
				</span>
			</li>
		{/each}
	</ol>
	{#if long}
		<button class="link more" type="button" data-track="marks_full_notes" aria-expanded={full} aria-controls="{uid}-notes" onclick={() => (full = !full)}>{full ? 'Shorten the notes' : 'Show the full notes'}</button>
	{/if}
	{@render key()}
	{@render cleaned()}
	<p class="hint" id="{uid}-hint">{block || hint}</p>
	{@render notice()}
	<div class="toolbar">
		{@render cleanup()}
		<button class={['btn send', { primary: !held && !choosing }]} type="button" data-track="send_marked" disabled={!cansend} aria-describedby="{uid}-hint" onclick={onsend}>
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
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 var(--s-3);
	}
	.links {
		display: flex;
		gap: var(--s-3);
	}
	.link {
		min-height: var(--target-min);
		padding: 0;
		font: inherit;
		font-size: var(--step--1);
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		background: none;
		border: 0;
		cursor: pointer;
	}
	.link:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.link:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.more {
		justify-self: start;
	}
	/* Clean up and Send together at the far end, as under the text box; Send is the one primary. */
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--s-2);
	}
	.send {
		justify-content: center;
		min-width: 6.5rem;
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
		align-items: flex-start;
		gap: var(--s-2);
		font-size: var(--step--1);
		overflow-wrap: anywhere;
	}
	.text {
		min-width: 0;
	}
	.short .text {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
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
