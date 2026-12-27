<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';

	/**
	 * A quiet button for a heading's actions (Workspace details, Delete). When the view's heading bar is wide it shows
	 * a short word beside the icon; when narrow, the icon alone. Screen readers get `label`, which contains that word.
	 */
	interface Props {
		icon: 'edit' | 'trash' | 'recipe' | 'folder';
		/** The full name, e.g. "Delete this session". */
		label: string;
		/** The word shown beside the icon when there is room, e.g. "Delete". It must appear in `label`. */
		text: string;
		/** The tooltip; the label when not given. */
		title?: string;
		disabled?: boolean;
		/** Unavailable but still focusable, so the tooltip and label can explain why. */
		unavailable?: boolean;
		onclick: () => void;
		/** Its name in usage stats (`data-track`), when its clicks are counted. */
		track?: string;
	}

	let { icon, label, text, title, disabled = false, unavailable = false, onclick, track }: Props = $props();
</script>

<button class="head-button" type="button" data-track={track} {disabled} aria-disabled={unavailable ? 'true' : undefined} aria-label={label} {onclick} title={title ?? label}>
	<Icon name={icon} size={16} /><span class="text" aria-hidden="true">{text}</span>
</button>

<style>
	.head-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--s-2);
		flex: none;
		min-width: var(--target-main);
		height: var(--target-main);
		padding: 0 var(--s-3);
		font: 500 var(--step--1) / 1 var(--font-ui);
		color: var(--text-2);
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
		white-space: nowrap;
	}
	.head-button:hover:not(:disabled):not([aria-disabled='true']) {
		color: var(--text);
		background: var(--surface-2);
	}
	.head-button:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.head-button[aria-disabled='true'] {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.head-button:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}

	/* The view's heading bar (View.svelte): icons alone until there is room for the words. */
	@container view-head (width < 44rem) {
		.head-button {
			padding: 0;
		}
		.text {
			display: none;
		}
	}
</style>
