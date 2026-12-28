<script lang="ts">
	import type { Snippet } from 'svelte';
	import { DropdownMenu, type DropdownMenuContentProps } from 'bits-ui';
	import type { PortalTarget } from '#lib/client/portal.ts';
	import GiveTriggerProps from './GiveProps.svelte';
	import type { GiveProps, MenuParts } from './lazy-trigger.svelte.ts';

	/** The part of Menu that needs bits-ui, loaded when the menu is about to be used. */
	interface Props {
		id: string;
		disabled: boolean;
		give: GiveProps;
		portal: PortalTarget | undefined;
		content: DropdownMenuContentProps;
		items: Snippet<[MenuParts]>;
	}
	let { id, disabled, give, portal, content, items }: Props = $props();
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger {id} {disabled}>
		{#snippet child({ props })}<GiveTriggerProps {props} {give} />{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal to={portal?.el ?? 'body'}>
		<DropdownMenu.Content class="menu-content" align="start" sideOffset={4} collisionPadding={8} {...content}>
			{@render items(DropdownMenu)}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
