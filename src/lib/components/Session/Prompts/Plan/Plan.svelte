<script lang="ts">
	import type { Composer, Planning } from '#lib/client/composer.svelte.ts';
	import { ASPECT_INFO } from '#lib/config.ts';
	import type { PlanTopic } from '#lib/types.ts';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import Tip from '#lib/components/Tip.svelte';
	import Progress from '../Progress.svelte';
	import Question from '../Question.svelte';
	import { answer, back, cancelPlan, finish, next, removeAssumed } from './plan-actions.ts';

	/** Plan image's questions, one at a time, in place of the message box while planning. */
	interface Props {
		c: Composer;
		plan: Planning;
		/** Seconds the running step has taken. */
		elapsed: number;
	}

	let { c, plan, elapsed }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const busy = $derived(studio.isBusy);
	const q = $derived(plan.questions[plan.step]);
	const a = $derived(plan.answers[plan.step]);
	/** The later questions exist once a moment is chosen; until then only the first is known. */
	const restKnown = $derived(plan.restFor === JSON.stringify(plan.answers[0]));
	const last = $derived(restKnown && plan.step === plan.questions.length - 1);
	const topicLabel = (t: PlanTopic) => (t === 'moment' ? 'Moment' : t === 'aspect' ? 'Shape' : ASPECT_INFO[t].label);
</script>

<div class="plan" role="group" aria-labelledby="{uid}-h">
	<div class="plan-head">
		<span class="plan-h" id="{uid}-h">
			Planning the image
			<span class="mono hint">{restKnown ? `${plan.step + 1} of ${plan.questions.length}` : 'question 1'}</span>
		</span>
		<button class="link" type="button" disabled={busy} onclick={() => cancelPlan(c)}>Stop planning</button>
	</div>

	{#if plan.step === 0}
		{#if plan.summary}<p class="summary">{plan.summary}</p>{/if}
		{#if plan.assumed.length}
			<div class="assumed" role="group" aria-labelledby="{uid}-assumed-h">
				<span class="sub-h" id="{uid}-assumed-h">Taken from your story</span>
				<ul>
					{#each plan.assumed as item, i (i)}
						<li>
							<span>{item}</span>
							<Tip text="Leave this out"><button class="remove" type="button" disabled={busy} aria-label="Leave out: {item}" onclick={() => removeAssumed(c, i)}>×</button></Tip>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	{/if}

	{#key plan.step}
		<Question {q} answer={a} onanswer={(x) => answer(c, x)} disabled={busy}>
			{#snippet lead()}<span class="topic">{topicLabel(q.topic)}</span>{/snippet}
		</Question>
	{/key}

	<div class="plan-row">
		<button class="link" type="button" disabled={busy} onclick={() => finish(studio, c)}>
			{plan.step === 0 && !restKnown ? 'Skip the questions' : 'Skip the rest'}
		</button>
		<span class="buttons">
			<button class="btn" type="button" disabled={busy || plan.step === 0} onclick={() => back(c)}>Back</button>
			<button class="btn primary next" type="button" disabled={busy} onclick={() => next(studio, c)}>
				{#if c.busy === 'plan'}<Progress label="Working" seconds={elapsed} />{:else}{last ? 'Write the prompt' : 'Next'}{/if}
			</button>
		</span>
	</div>
</div>

<style>
	.plan {
		display: grid;
		gap: var(--s-3);
	}
	.plan-head,
	.plan-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-3);
	}
	.plan-h,
	.sub-h {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.summary {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.assumed {
		display: grid;
		gap: var(--s-1);
	}
	.assumed ul {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.assumed li {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--s-2);
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.remove {
		flex: none;
		min-width: 24px;
		min-height: 24px;
		font: inherit;
		color: var(--text-2);
		background: none;
		border: 0;
		border-radius: 4px;
		cursor: pointer;
	}
	.remove:hover {
		color: var(--text);
		background: var(--surface-2);
	}
	.topic {
		font-size: var(--step--2);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-2);
	}
	.buttons {
		display: flex;
		gap: var(--s-2);
		margin-left: auto;
	}
	.next {
		min-width: 6.5rem;
		justify-content: center;
	}
	.link {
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
	.link:focus-visible,
	.remove:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
</style>
