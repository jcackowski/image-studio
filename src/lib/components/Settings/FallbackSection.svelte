<script lang="ts">
	import { canBeBackup, readFallbackPref, writeFallbackPref, type FallbackPref } from '#lib/client/fallback.ts';
	import { priceLabel, shortModel } from '#lib/client/format.ts';
	import { DEFAULT_PAID_FALLBACK, SLOW_AFTER_MS } from '#lib/config.ts';
	import ModelPicker from '#lib/components/Session/Prompts/ModelPicker.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import type { CleanupModelInfo } from '#lib/types.ts';

	/** The paid model Clean up and Plan image can switch to, and when. Saved as soon as it changes, in this browser. */
	const studio = getStudio();
	const uid = $props.id();
	let value = $state<FallbackPref>(readFallbackPref());
	const seconds = SLOW_AFTER_MS / 1000;

	const loaded = $derived(studio.chatModels.length > 0);
	const chosen = $derived(studio.paidFallback.id);
	const chosenInfo = $derived(studio.chatModels.find((m) => m.id === chosen));
	/** Paid models that read images; without a loaded list, just the chosen one so the picker still shows it. */
	const options = $derived<CleanupModelInfo[]>(
		loaded
			? studio.chatModels.filter(canBeBackup)
			: [{ id: chosen, name: shortModel(chosen), free: false, pricing: { prompt: 0, completion: 0 }, vision: true, params: [] }]
	);

	const choices = $derived<{ value: FallbackPref; label: string; hint: string }[]>([
		{ value: 'ask', label: 'Ask me', hint: `After ${seconds} seconds, or when they fail, offer ${studio.paidFallbackName}.` },
		{ value: 'paid', label: 'Switch to the paid model', hint: `After ${seconds} seconds, or when they fail, use ${studio.paidFallbackName}. Each call is logged in Usage.` },
		{ value: 'wait', label: 'Keep waiting', hint: 'Wait for the free models. If they all fail, you are still offered the paid one.' }
	]);
</script>

<div class="fallback">
	<p class="lead">Plan image uses free models, and so does Clean up when you choose them. If one takes over {seconds} seconds or they all fail, this paid model can take over. Saved in this browser.</p>
	<div class="field">
		<label class="label" for="{uid}-model">Fallback model</label>
		<ModelPicker
			id="{uid}-model"
			models={options}
			chain={[DEFAULT_PAID_FALLBACK]}
			value={chosen}
			detail={priceLabel}
			chainHeading="Default"
			placeholder="Search paid models that read images"
			listLabel="Show all fallback models"
			disabled={!loaded}
			onchange={(id) => studio.setPaidFallback(id)}
		/>
		{#if !loaded}
			<span class="hint">The model list couldn't be loaded (offline, or no key), so the backup can't be changed right now.</span>
		{:else if studio.paidFallback.gone}
			<span class="hint note">{studio.paidFallbackSaved} is no longer offered as a paid model that reads images, so {studio.paidFallbackName} is used. Pick another to replace it.</span>
		{:else}
			<span class="hint">{chosenInfo ? priceLabel(chosenInfo) : 'Price unknown'}. Usually a fraction of a cent a call.</span>
		{/if}
	</div>
	<fieldset class="choices">
		<legend class="label">When the free models are slow or fail</legend>
		{#each choices as ch (ch.value)}
			<label class="choice">
				<input type="radio" name="{uid}-fallback" value={ch.value} bind:group={value} onchange={() => writeFallbackPref(value)} />
				<span><span class="label">{ch.label}</span><span class="hint">{ch.hint}</span></span>
			</label>
		{/each}
	</fieldset>
</div>

<style>
	.fallback {
		display: grid;
		gap: var(--s-3);
		min-width: 0;
	}
	.field {
		display: grid;
		gap: var(--s-1);
		min-width: 0;
	}
	.choices {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		margin-bottom: var(--s-2);
	}
	.lead,
	.field,
	.hint {
		max-width: 60ch;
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
		overflow-wrap: anywhere;
	}
	.note {
		color: var(--text);
	}
</style>
