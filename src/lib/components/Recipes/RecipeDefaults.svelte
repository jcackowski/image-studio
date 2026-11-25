<script lang="ts">
	import { ASPECT_INFO } from '#lib/config.ts';
	import Icon from '#lib/components/Icon.svelte';
	import ModelPicker from '#lib/components/Session/Chat/ModelPicker.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { ASPECTS } from '#lib/types.ts';
	import type { Aspect, RecipeContent } from '#lib/types.ts';

	/**
	 * The settings a session started from the recipe begins with. Empty leaves the session's own choice; the aspect
	 * and resolution offered are the chosen model's (or the usual first model's, when none is chosen).
	 */
	interface Props {
		defaults: RecipeContent['defaults'];
		/** Aspects the recipe's Always lines cover; keeping them from the image is pointless, so they are marked. */
		covered: Aspect[];
		disabled: boolean;
	}

	let { defaults = $bindable(), covered, disabled }: Props = $props();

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

	function toggleKeep(a: Aspect) {
		const i = defaults.keepFromImage.indexOf(a);
		if (i >= 0) defaults.keepFromImage.splice(i, 1);
		else defaults.keepFromImage = ASPECTS.filter((x) => x === a || defaults.keepFromImage.includes(x));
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
			<span class="select">
				<select id="{uid}-aspect" bind:value={defaults.aspect} disabled={disabled || aspectValues.length === 0}>
					<option value="">The session's own</option>
					{#each aspectValues as v (v)}<option value={v}>{v}</option>{/each}
				</select>
				<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
			</span>
		</label>
		<label class="field" for="{uid}-resolution">
			Resolution
			<span class="select">
				<select id="{uid}-resolution" bind:value={defaults.resolution} disabled={disabled || resolutionValues.length === 0}>
					<option value="">The session's own</option>
					{#each resolutionValues as v (v)}<option value={v}>{v}</option>{/each}
				</select>
				<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
			</span>
		</label>
	</div>
	<div class="keep" role="group" aria-labelledby="{uid}-keep-h" aria-describedby="{uid}-keep-hint">
		<span class="keep-h" id="{uid}-keep-h">Keep from the image</span>
		<span class="chip-list">
			{#each ASPECTS as a (a)}
				{@const on = defaults.keepFromImage.includes(a)}
				<button class="chip" type="button" aria-pressed={on} title={ASPECT_INFO[a].hint} {disabled} onclick={() => toggleKeep(a)}>
					{#if on}<Icon name="pin" size={14} />{/if}{ASPECT_INFO[a].label}{#if covered.includes(a)}<span class="covered"> (Always line)</span>{/if}
				</button>
			{/each}
		</span>
		<span class="hint" id="{uid}-keep-hint">Once the session has an image, these are kept from it, except aspects an Always line already keeps.</span>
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
	.select {
		position: relative;
		display: block;
	}
	.select select {
		appearance: none;
		padding-right: 2.5rem;
		cursor: pointer;
	}
	.select select:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.chevron {
		position: absolute;
		top: 50%;
		right: 4px;
		translate: 0 -50%;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		color: var(--text-2);
		rotate: 90deg;
		pointer-events: none;
	}
	.select:has(select:disabled) .chevron {
		opacity: 0.5;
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
	.keep {
		display: grid;
		gap: var(--s-2);
	}
	.keep-h {
		font-size: var(--step--1);
		font-weight: 500;
		color: var(--text-2);
	}
	.chip-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 28px;
		padding: 0 var(--s-2);
		font: 500 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text-2);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 999px;
		cursor: pointer;
	}
	.chip[aria-pressed='true'] {
		color: var(--accent-text);
		background: var(--accent);
		border-color: var(--accent);
	}
	.chip:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.chip:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.covered {
		font-weight: 400;
	}
</style>
