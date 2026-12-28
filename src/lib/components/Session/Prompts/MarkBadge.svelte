<script lang="ts">
	/** A marked area's number on its colour, as drawn on the image. Decorative: say the area in words beside it. */
	interface Props {
		/** The area's number, from 1. */
		n: number;
	}

	let { n }: Props = $props();
</script>

<span class="badge" aria-hidden="true" style:background="var(--mark-{n})">{n}</span>

<style>
	.badge {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 20px;
		height: 20px;
		font: 700 var(--step--2) / 1 var(--font-ui);
		color: var(--mark-text);
		border-radius: 999px;
	}
</style>
