<script lang="ts">
	import type { GiveProps, TriggerProps } from './lazy-trigger.svelte.ts';

	/** Passes bits-ui's trigger props out to the element that is already on the page, instead of drawing one. */
	interface Props {
		props: TriggerProps;
		give: GiveProps;
	}
	let { props, give }: Props = $props();

	// An effect because the element is drawn by a component further out, which can't derive what is made in here.
	$effect.pre(() => give(props));
</script>
