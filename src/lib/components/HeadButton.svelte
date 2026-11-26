<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';

	/** A quiet icon button for a heading's actions (Workspace details, Delete), named for screen readers by `label`. */
	interface Props {
		icon: 'edit' | 'trash' | 'recipe';
		label: string;
		/** The tooltip; the label when not given. */
		title?: string;
		disabled?: boolean;
		/** Unavailable but still focusable, so the tooltip and label can explain why. */
		unavailable?: boolean;
		onclick: () => void;
	}

	let { icon, label, title, disabled = false, unavailable = false, onclick }: Props = $props();
</script>

<button class="head-button" type="button" {disabled} aria-disabled={unavailable ? 'true' : undefined} {onclick} title={title ?? label}>
	<Icon name={icon} size={16} /><span class="visually-hidden">{label}</span>
</button>

<style>
	.head-button {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--target-main);
		height: var(--target-main);
		padding: 0;
		color: var(--text-2);
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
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
</style>
