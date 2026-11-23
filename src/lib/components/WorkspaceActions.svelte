<script lang="ts">
	import Icon from './Icon.svelte';

	interface Props {
		/** The workspace's name, for the buttons' labels. */
		name: string;
		/** Default can't be deleted; its Delete button stays focusable so the reason can be read. */
		isDefault: boolean;
		/** True while the Library is loading or changing. */
		disabled: boolean;
		onrename: () => void;
		/** For Default, the page explains why it can't be deleted. */
		ondelete: () => void;
	}

	let { name, isDefault, disabled, onrename, ondelete }: Props = $props();

	const busyNote = 'Wait for the Library to finish loading';
	const defaultNote = "Default can't be deleted: there must always be one workspace";
</script>

<button class="ws-icon" type="button" {disabled} onclick={onrename} title={disabled ? busyNote : `Rename ${name}`}>
	<Icon name="edit" size={16} /><span class="visually-hidden">Rename {name}</span>
</button>
<button
	class="ws-icon"
	type="button"
	{disabled}
	aria-disabled={isDefault ? 'true' : undefined}
	onclick={ondelete}
	title={disabled ? busyNote : isDefault ? defaultNote : `Delete ${name}`}
>
	<Icon name="trash" size={16} /><span class="visually-hidden">{isDefault ? 'Delete Default (unavailable: there must always be one workspace)' : `Delete ${name}`}</span>
</button>

<style>
	.ws-icon {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--target-main);
		height: var(--target-main);
		color: var(--text-2);
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.ws-icon:hover:not(:disabled):not([aria-disabled='true']) {
		color: var(--text);
		background: var(--surface-2);
	}
	.ws-icon[aria-disabled='true'] {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.ws-icon:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
</style>
