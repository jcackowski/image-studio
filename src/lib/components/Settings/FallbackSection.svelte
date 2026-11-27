<script lang="ts">
	import { readFallbackPref, writeFallbackPref, type FallbackPref } from '#lib/client/fallback.ts';
	import { shortModel } from '#lib/client/format.ts';
	import { PAID_FALLBACK, SLOW_AFTER_MS } from '#lib/config.ts';

	/** What Clean up and Plan image do when free models are slow or fail. Saved as soon as it changes, in this browser. */
	interface Props {
		titleId: string;
	}

	let { titleId }: Props = $props();

	const uid = $props.id();
	let value = $state<FallbackPref>(readFallbackPref());
	const seconds = SLOW_AFTER_MS / 1000;

	const choices: { value: FallbackPref; label: string; hint: string }[] = [
		{ value: 'ask', label: 'Ask me', hint: `After ${seconds} seconds, or when they fail, offer the paid model.` },
		{ value: 'paid', label: 'Switch to the paid model', hint: `After ${seconds} seconds, or when they fail, use ${shortModel(PAID_FALLBACK)}. It costs a fraction of a cent a call, logged in Usage.` },
		{ value: 'wait', label: 'Keep waiting', hint: 'Wait for the free models. If they all fail, you are still offered the paid one.' }
	];
</script>

<fieldset class="choices" aria-labelledby={titleId} aria-describedby="{uid}-lead">
	<p class="lead" id="{uid}-lead">For Clean up and Plan image, when the free models are slow or fail. Saved in this browser.</p>
	{#each choices as ch (ch.value)}
		<label class="choice">
			<input type="radio" name="{uid}-fallback" value={ch.value} bind:group={value} onchange={() => writeFallbackPref(value)} />
			<span><span class="label">{ch.label}</span><span class="hint">{ch.hint}</span></span>
		</label>
	{/each}
</fieldset>

<style>
	.choices {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.lead {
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
		font-size: var(--step--1);
		color: var(--text-2);
	}
</style>
