<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';

	/** One link in the sidebar's navigation, with an optional count. */
	interface Props {
		href: string;
		icon: 'library' | 'trash' | 'usage' | 'alltrash' | 'recipe';
		label: string;
		current?: 'page' | 'true';
		/** Shown after the label; nothing is shown when it's undefined or 0. */
		count?: number;
		/** The count for screen readers, e.g. "3 sessions". */
		countLabel?: string;
		/** Always show the count, even at 0. */
		showZero?: boolean;
		onclick: () => void;
		/** Its name in usage stats (`data-track`), when its clicks are counted. */
		track?: string;
	}

	let { href, icon, label, current, count, countLabel, showZero = false, onclick, track }: Props = $props();
</script>

<li>
	<Tip text={label} class="rail-tip">
		<a {href} data-track={track} aria-current={current} {onclick}>
			<Icon name={icon} /><span class="rail-hidden">{label}</span>
			{#if count !== undefined && (count || showZero)}<span class="count mono rail-hidden" aria-label={countLabel}>{count}</span>{/if}
		</a>
	</Tip>
</li>

<style>
	a {
		display: flex;
		align-items: center;
		gap: var(--s-3);
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		color: var(--text-2);
		font-weight: 500;
		text-decoration: none;
		border-radius: var(--r-control);
	}
	a:hover {
		color: var(--text);
		background: var(--surface-2);
	}
	a[aria-current='page'] {
		color: var(--text);
		background: var(--accent-soft);
	}
	a[aria-current='page'] :global(svg) {
		color: var(--accent);
	}
	.count {
		margin-left: auto;
		font-size: var(--step--2);
		color: var(--text-2);
	}

	/* Icon rail: the sidebar column (Studio.svelte) is icon-wide */
	@container sidebar (width < 10rem) {
		a {
			justify-content: center;
			padding: 0;
		}
	}
</style>
