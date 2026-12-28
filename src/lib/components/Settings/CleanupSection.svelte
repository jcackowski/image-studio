<script lang="ts">
	import type { CleanupChoice } from '#lib/client/cleanup-choice.ts';
	import { CHEAP_CLEANUP_COST, DEFAULT_CLEANUP_COST } from '#lib/config.ts';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';

	/** Which model Clean up starts with, in this browser. A session's own choice in Advanced comes first. */
	interface Props {
		titleId: string;
	}

	let { titleId }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const choices = $derived<{ value: CleanupChoice; label: string; hint: string }[]>([
		{ value: 'paid', label: studio.cleanupDefaultName, hint: `Paid: ${DEFAULT_CLEANUP_COST} each time, charged to your OpenRouter key and logged in Usage.` },
		{ value: 'cheap', label: studio.cleanupCheapName, hint: `Paid and slower: ${CHEAP_CLEANUP_COST} a reply.` },
		{ value: 'free', label: 'Free models', hint: 'They sometimes fail or are busy.' }
	]);
</script>

<div class="cleanup">
	<p class="lead">
		{studio.cleanupChoice === null ? 'Clean up asks which to use the first time. ' : ''}A session can use another model: choose it under Advanced in the message box. Saved in this browser.
	</p>
	<div class="choices" role="radiogroup" aria-labelledby={titleId}>
		{#each choices as ch (ch.value)}
			<label class="choice">
				<input type="radio" name="{uid}-cleanup" checked={studio.cleanupChoice === ch.value} onchange={() => studio.setCleanupChoice(ch.value)} />
				<span><span class="label">{ch.label}</span><span class="hint">{ch.hint}</span></span>
			</label>
		{/each}
	</div>
</div>

<style>
	.cleanup,
	.choices {
		display: grid;
		gap: var(--s-3);
		min-width: 0;
	}
	.choices {
		gap: var(--s-2);
	}
	.lead {
		max-width: 60ch;
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.choice {
		display: flex;
		align-items: flex-start;
		gap: var(--s-2);
		cursor: pointer;
	}
	.choice input {
		flex: none;
		margin-top: 3px;
	}
	.choice > span {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.label {
		font-weight: 500;
	}
	.hint {
		max-width: 60ch;
		font-size: var(--step--1);
		color: var(--text-2);
	}
</style>
