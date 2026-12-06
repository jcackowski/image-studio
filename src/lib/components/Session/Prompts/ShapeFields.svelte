<script lang="ts">
	import type { Shape } from '#lib/types.ts';

	/**
	 * The Aspect and Resolution selects: for a new image, the values the model offers; for a whole-image change,
	 * first an option that keeps the working image's (`keep`, chosen by an empty value).
	 */
	interface Props {
		value: Shape;
		aspects: string[];
		resolutions: string[];
		disabled: boolean;
		/** What the empty option says it keeps ("Keep 9:16"), per field; null when there is no such option. */
		keep: Shape | null;
		onchange: (shape: Partial<Shape>) => void;
	}

	let { value, aspects, resolutions, disabled, keep, onchange }: Props = $props();

	const uid = $props.id();
</script>

<div class="pair">
	<label class="field" for="{uid}-aspect">
		Aspect
		<select id="{uid}-aspect" value={value.aspect} disabled={disabled || aspects.length === 0} onchange={(e) => onchange({ aspect: e.currentTarget.value })}>
			{#if aspects.length === 0}<option value="">Not offered</option>{:else if keep}<option value="">{keep.aspect}</option>{/if}
			{#each aspects as v (v)}<option value={v}>{v}</option>{/each}
		</select>
	</label>
	<label class="field" for="{uid}-resolution">
		Resolution
		<select id="{uid}-resolution" value={value.resolution} disabled={disabled || resolutions.length === 0} onchange={(e) => onchange({ resolution: e.currentTarget.value })}>
			{#if resolutions.length === 0}<option value="">Not offered</option>{:else if keep}<option value="">{keep.resolution}</option>{/if}
			{#each resolutions as v (v)}<option value={v}>{v}</option>{/each}
		</select>
	</label>
</div>

<style>
	.pair {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: var(--s-3);
	}
</style>
