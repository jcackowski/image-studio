<script lang="ts">
	import ModelPicker from '#lib/components/Session/Prompts/ModelPicker.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import type { RecipeContent } from '#lib/types.ts';

	/**
	 * The settings a session started from the recipe begins with. Empty leaves the session's own choice; the aspect
	 * and resolution offered are the chosen model's (or the usual first model's, when none is chosen).
	 */
	interface Props {
		defaults: RecipeContent['defaults'];
		disabled: boolean;
	}

	let { defaults = $bindable(), disabled }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const model = $derived(defaults.target || studio.chain[0] || '');
	const aspectValues = $derived(studio.enumValues('aspect_ratio', model));
	const resolutionValues = $derived(studio.enumValues('resolution', model));
	const modelName = $derived(studio.models.find((m) => m.id === defaults.target)?.name ?? defaults.target);

	/** A model that doesn't offer the chosen aspect or resolution sets it back to the session's own. */
	function pickModel(id: string) {
		defaults.target = id;
		const offers = studio.offers(id);
		if (!offers.aspect.includes(defaults.aspect)) defaults.aspect = '';
		if (!offers.resolution.includes(defaults.resolution)) defaults.resolution = '';
	}
</script>

<div class="defaults">
	<div class="field">
		<label for="{uid}-model">Image model</label>
		<ModelPicker
			id="{uid}-model"
			models={studio.models}
			chain={studio.chain}
			value={defaults.target}
			detail={(m) => {
				const spec = m.supported_parameters.input_references;
				const max = spec?.type === 'range' ? spec.max : 0;
				return max ? `${max} refs` : 'no refs';
			}}
			chainHeading="Usual image models (auto fallback)"
			placeholder="The session's own model"
			listLabel="Show all image models"
			disabled={disabled || studio.models.length === 0}
			onchange={pickModel}
		/>
		<span class="hint field-hint">
			{#if defaults.target}
				A session from this recipe starts with {modelName}.
				<button class="link" type="button" {disabled} onclick={() => (defaults.target = '')}>Use the session's own model</button>
			{:else}
				A session from this recipe keeps the model it would start with anyway.
			{/if}
		</span>
	</div>
	<div class="pair">
		<label class="field" for="{uid}-aspect">
			Aspect
			<select id="{uid}-aspect" bind:value={defaults.aspect} disabled={disabled || aspectValues.length === 0}>
				<option value="">The session's own</option>
				{#each aspectValues as v (v)}<option value={v}>{v}</option>{/each}
			</select>
		</label>
		<label class="field" for="{uid}-resolution">
			Resolution
			<select id="{uid}-resolution" bind:value={defaults.resolution} disabled={disabled || resolutionValues.length === 0}>
				<option value="">The session's own</option>
				{#each resolutionValues as v (v)}<option value={v}>{v}</option>{/each}
			</select>
		</label>
	</div>
</div>

<style>
	.defaults {
		display: grid;
		gap: var(--s-4);
	}
	.field-hint {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--s-2);
	}
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: var(--s-3);
	}
	.link {
		padding: 0;
		font: inherit;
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
</style>
