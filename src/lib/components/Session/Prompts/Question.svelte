<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Question } from '#lib/questions.ts';
	import type { PlanAnswer } from '#lib/types.ts';

	/**
	 * One question with its options, Other… and Let AI decide, as Plan image and Clean up ask it. It takes focus when
	 * it appears, which announces it, so show each new question in a {#key} block.
	 */
	interface Props {
		q: Question;
		answer: PlanAnswer;
		onanswer: (a: PlanAnswer) => void;
		disabled: boolean;
		/** Shown above the question: its topic, or the areas it is about. */
		lead?: Snippet;
	}

	let { q, answer, onanswer, disabled, lead }: Props = $props();

	const uid = $props.id();

	/** Choosing Other moves focus into its text field. */
	let focusOther = false;

	function chooseOther() {
		focusOther = true;
		onanswer({ other: 'other' in answer ? answer.other : '' });
	}

	function otherField(el: HTMLInputElement) {
		if (focusOther) el.focus();
		focusOther = false;
	}
</script>

<fieldset {disabled}>
	<legend>
		{@render lead?.()}
		<span class="question" tabindex="-1" {@attach (el) => el.focus()}>{q.question}</span>
	</legend>
	{#each q.options as o, i (i)}
		<label class="option">
			<input type="radio" name="{uid}-answer" checked={'choice' in answer && answer.choice === i} onchange={() => onanswer({ choice: i })} />
			<span><span class="label">{o.label}{i === q.default ? ' (suggested)' : ''}</span>{#if o.detail}<span class="detail">{o.detail}</span>{/if}</span>
		</label>
	{/each}
	<label class="option">
		<input type="radio" name="{uid}-answer" checked={'other' in answer} onchange={chooseOther} />
		<span><span class="label">Other…</span></span>
	</label>
	{#if 'other' in answer}
		<label class="visually-hidden" for="{uid}-other">Your answer</label>
		<input
			id="{uid}-other"
			class="other"
			type="text"
			placeholder="Say it in your own words"
			value={answer.other}
			{@attach otherField}
			oninput={(e) => onanswer({ other: e.currentTarget.value })}
		/>
	{/if}
	<label class="option">
		<input type="radio" name="{uid}-answer" checked={'decide' in answer} onchange={() => onanswer({ decide: true })} />
		<span><span class="label">Let AI decide</span></span>
	</label>
</fieldset>

<style>
	fieldset {
		display: grid;
		gap: var(--s-1);
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		display: grid;
		gap: 2px;
		margin-bottom: var(--s-2);
		padding: 0;
	}
	.question {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.question:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.option {
		display: flex;
		align-items: flex-start;
		gap: var(--s-2);
		padding: var(--s-2);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		background: var(--surface);
		cursor: pointer;
	}
	.option:has(input:checked) {
		border-color: var(--accent);
	}
	.option input {
		flex: none;
		margin-top: 3px;
	}
	.option > span {
		display: grid;
		gap: 2px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.label {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.detail {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.other {
		width: 100%;
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		font: inherit;
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
</style>
