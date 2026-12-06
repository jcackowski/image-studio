<script lang="ts">
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import Popup, { openPopup } from '#lib/components/Popup.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { changeNewImage } from '#lib/components/Session/session-actions.ts';
	import ShapeFields from './ShapeFields.svelte';

	/**
	 * The new image's aspect and resolution, shown in the message box's heading row so the first image of a shot is
	 * never made at a size nobody chose. It opens a panel with the two choices; Advanced has the same ones.
	 */
	interface Props {
		c: Composer;
		disabled: boolean;
		/** The CSS anchor name of the row it sits in; the panel opens above that row, as wide as it. */
		anchor: string;
	}

	let { c, disabled, anchor }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const session = $derived(c.session);
	const aspects = $derived(studio.enumValues('aspect_ratio', session.target));
	const resolutions = $derived(studio.enumValues('resolution', session.target));
	const label = $derived([session.newImage.aspect, session.newImage.resolution].filter(Boolean).join(', '));
</script>

{#if label}
	<button class="btn small" type="button" {disabled} onclick={() => openPopup(`${uid}-panel`)}>
		<span class="visually-hidden">Shape of the new image: </span><span class="mono">{label}</span>
	</button>
	<Popup id="{uid}-panel" label="Shape of the new image" {anchor}>
		<ShapeFields value={session.newImage} {aspects} {resolutions} disabled={studio.isBusy} keep={null} onchange={(shape) => changeNewImage(studio, c, shape)} />
		<p class="hint">Later changes in this shot keep this shape. Your choice is remembered for the next session.</p>
	</Popup>
{/if}

<style>
	p {
		margin: 0;
	}
	.hint {
		font-size: var(--step--1);
		color: var(--text-2);
	}
</style>
