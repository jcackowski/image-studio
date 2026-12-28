<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ContextMenu, type ContextMenuContentProps } from 'bits-ui';
	import GiveTriggerProps from './GiveProps.svelte';
	import type { ContextMenuParts, GiveProps } from './lazy-trigger.svelte.ts';

	/** The part of ContextMenu that needs bits-ui, loaded when the menu is about to be used. */
	interface Props {
		id: string;
		disabled: boolean;
		give: GiveProps;
		content: ContextMenuContentProps;
		items: Snippet<[ContextMenuParts]>;
		onopenchange?: (open: boolean) => void;
	}
	let { id, disabled, give, content, items, onopenchange }: Props = $props();
</script>

<ContextMenu.Root onOpenChange={onopenchange}>
	<ContextMenu.Trigger {id} {disabled}>
		<!-- The element is a list, not a control: it isn't disabled or focusable itself. -->
		{#snippet child({ props: { disabled: _disabled, tabindex: _tabindex, ...props } })}<GiveTriggerProps {props} {give} />{/snippet}
	</ContextMenu.Trigger>
	<ContextMenu.Portal>
		<ContextMenu.Content class="menu-content" side="bottom" collisionPadding={8} {...content}>
			{@render items(ContextMenu)}
		</ContextMenu.Content>
	</ContextMenu.Portal>
</ContextMenu.Root>
