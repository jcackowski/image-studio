<script lang="ts">
	import HeadButton from '#lib/components/HeadButton.svelte';

	/** Workspace details (name, description and rules) and Delete for the current workspace, at the right of the Library heading. */
	interface Props {
		/** The workspace's name, for the buttons' labels. */
		name: string;
		/** Default can't be deleted; its Delete button stays focusable so the reason can be read. */
		isDefault: boolean;
		/** True while the Library is loading or changing. */
		disabled: boolean;
		/** Opens the Workspace details dialog. */
		ondetails: () => void;
		/** For Default, the page explains why it can't be deleted. */
		ondelete: () => void;
	}

	let { name, isDefault, disabled, ondetails, ondelete }: Props = $props();

	const busyNote = 'Wait for the Library to finish loading';
	const defaultNote = "Default can't be deleted: there must always be one workspace";
</script>

<HeadButton icon="edit" label={`Workspace details for ${name}`} text="Details" title={disabled ? busyNote : 'Workspace details'} {disabled} onclick={ondetails} />
<HeadButton
	icon="trash"
	label={isDefault ? 'Delete Default (unavailable: there must always be one workspace)' : `Delete ${name}`}
	title={disabled ? busyNote : isDefault ? defaultNote : `Delete ${name}`}
	{disabled}
	text="Delete"
	unavailable={isDefault}
	onclick={ondelete}
/>
