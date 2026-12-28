<script lang="ts">
	import type { Cleaning, Composer } from '#lib/client/composer.svelte.ts';
	import { MARK_COLOURS, position } from '#lib/marks.ts';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import MarkBadge from '../MarkBadge.svelte';
	import Progress from '../Progress.svelte';
	import Question from '../Question.svelte';
	import { answer, back, next, stopQuestions, type CleanupEnd } from './cleanup-actions.ts';

	/**
	 * Clean up's questions, one at a time, in place of the message box. Next sends a round's answers after its last
	 * question, which brings more questions or the rewrite; Send works throughout, with the suggestions for the rest.
	 */
	interface Props {
		c: Composer;
		cleaning: Cleaning;
		/** Seconds the running call has taken. */
		elapsed: number;
		/** Settles what is open and sends the image request. */
		onsend: () => Promise<void>;
		/** Next brought more questions or the rewrite, or neither. */
		onnext: (end: CleanupEnd) => void;
		/** The questions were left. */
		onstop: () => void;
	}

	let { c, cleaning, elapsed, onsend, onnext, onstop }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const busy = $derived(studio.isBusy);
	const questions = $derived(cleaning.reply.questions);
	const q = $derived(questions[cleaning.step]);
	/** Send was pressed, so the running call shows on it rather than on Next. */
	let sending = $state(false);

	async function send() {
		sending = true;
		try {
			await onsend();
		} finally {
			sending = false;
		}
	}

	const place = (n: number) => {
		const mark = cleaning.source.marks?.[n - 1];
		return `Area ${n}, ${MARK_COLOURS[n - 1]}${mark ? `, ${position(mark.points)}` : ''}`;
	};
</script>

<div class="questions" role="group" aria-labelledby="{uid}-h">
	<div class="head">
		<span class="title" id="{uid}-h">
			{cleaning.rounds.length ? 'A little more to settle' : 'Before the cleanup'}
			<span class="mono hint">{cleaning.step + 1} of {questions.length}</span>
		</span>
		<button class="link" type="button" data-track="cleanup_stop" disabled={busy && c.busy !== 'cleanup'} onclick={() => (stopQuestions(c), onstop())}>Stop questions</button>
	</div>

	{#key `${cleaning.rounds.length}:${cleaning.step}`}
		<Question {q} answer={cleaning.answers[cleaning.step]} onanswer={(a) => answer(c, a)} disabled={busy}>
			{#snippet lead()}
				{#if q.marks.length}
					<span class="areas">
						{#each q.marks as n (n)}<MarkBadge {n} />{/each}
						<span class="visually-hidden">{q.marks.map(place).join('; ')}: </span>
					</span>
				{/if}
			{/snippet}
		</Question>
	{/key}

	{#if cleaning.reply.open.length}<p class="hint" id="{uid}-open">Still open: {cleaning.reply.open.join('; ')}.</p>{/if}

	<div role="alert">{#if cleaning.error}<p class="error">{cleaning.error}</p>{/if}</div>

	<div class="row">
		<button class="btn" type="button" data-track="cleanup_send" disabled={busy} title="Uses your answers so far, and the suggestions for the rest" onclick={send}>
			{#if busy && sending}<Progress label="Working" seconds={elapsed} />{:else}Send now{/if}
		</button>
		<span class="buttons">
			<button class="btn" type="button" data-track="cleanup_back" disabled={busy || cleaning.step === 0} onclick={() => back(c)}>Back</button>
			<button class="btn primary next" type="button" data-track="cleanup_next" disabled={busy} onclick={async () => onnext(await next(studio, c))}>
				{#if busy && !sending}<Progress label="Working" seconds={elapsed} />{:else}Next{/if}
			</button>
		</span>
	</div>
</div>

<style>
	.questions {
		display: grid;
		gap: var(--s-3);
		min-width: 0;
		container: questions / inline-size;
	}
	.head,
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-3);
	}
	.title {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.areas {
		display: flex;
		gap: var(--s-1);
	}
	.hint {
		margin: 0;
		font-size: var(--step--1);
		font-weight: 400;
		color: var(--text-2);
		overflow-wrap: anywhere;
	}
	.error {
		margin: 0;
		font-size: var(--step--1);
		color: var(--danger);
		overflow-wrap: anywhere;
	}
	[role='alert']:empty {
		display: none;
	}
	.buttons {
		display: flex;
		gap: var(--s-2);
		margin-left: auto;
	}
	.row .btn {
		justify-content: center;
	}
	.next {
		min-width: 6.5rem;
	}
	/* Too narrow for the word beside the other buttons: only the spinner and seconds show, so they stay on one row. */
	@container questions (width < 24rem) {
		.row :global(.progress .text) {
			display: none;
		}
		.next {
			min-width: 5rem;
		}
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
	.link:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.link:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
</style>
