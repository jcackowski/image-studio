<script lang="ts">
	import HeadButton from '#lib/components/HeadButton.svelte';

	/** Rename and Delete for the current workspace, beside its name in the sidebar and the Library heading. */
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

<HeadButton icon="edit" label={`Rename ${name}`} title={disabled ? busyNote : undefined} {disabled} onclick={onrename} />
<HeadButton
	icon="trash"
	label={isDefault ? 'Delete Default (unavailable: there must always be one workspace)' : `Delete ${name}`}
	title={disabled ? busyNote : isDefault ? defaultNote : `Delete ${name}`}
	{disabled}
	unavailable={isDefault}
	onclick={ondelete}
/>
