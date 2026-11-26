<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';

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
	}

	let { href, icon, label, current, count, countLabel, showZero = false, onclick }: Props = $props();
</script>

<li>
	<a {href} aria-current={current} title={label} {onclick}>
		<Icon name={icon} /><span class="label">{label}</span>
		{#if count !== undefined && (count || showZero)}<span class="count mono" aria-label={countLabel}>{count}</span>{/if}
	</a>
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
		.label,
		.count {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip: rect(0 0 0 0);
			white-space: nowrap;
		}
		a {
			justify-content: center;
			padding: 0;
		}
	}
</style>
