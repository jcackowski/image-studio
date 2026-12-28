<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { DropdownMenuContentProps } from 'bits-ui';
	import { getPortal } from '#lib/client/portal.ts';
	import { getReportError } from '#lib/client/report-error.ts';
	import { LazyTrigger, MENU_FAILED, type MenuParts, type TriggerProps } from './lazy-trigger.svelte.ts';

	/**
	 * A dropdown menu, whose code loads when it is about to be used (LazyTrigger). `trigger` draws its button, which must
	 * have the given props spread on it; `items` draws what is in it from the bits-ui pieces it is given
	 * (`<M.Item class="menu-item">`). It opens inside the panel it is in, if any (portal.ts).
	 */
	interface Props {
		trigger: Snippet<[TriggerProps]>;
		items: Snippet<[MenuParts]>;
		disabled?: boolean;
		/** Changes to the content's bits-ui props: its class (`menu-content`), where it opens (below, aligned to the start), its name. */
		content?: DropdownMenuContentProps;
	}
	let { trigger, items, disabled = false, content = {} }: Props = $props();

	const uid = $props.id();
	const reportError = getReportError();
	const portal = getPortal();

	/** The presses bits-ui's own trigger opens on: a mouse button going down, a tap ending, and Space, Enter and the down arrow. */
	const menu = new LazyTrigger(
		() => import('./MenuPanel.svelte'),
		() => reportError?.(MENU_FAILED),
		(t) => ({
			onpointerdown: (e: PointerEvent) => {
				if (e.pointerType === 'touch') e.preventDefault();
				else if (e.button === 0 && !e.ctrlKey) t.hold(e);
			},
			onpointerup: (e: PointerEvent) => {
				if (e.pointerType !== 'touch') return;
				e.preventDefault();
				t.hold(e);
			},
			onkeydown: (e: KeyboardEvent) => {
				if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'ArrowDown') return;
				e.preventDefault();
				t.hold(e);
			},
			// A click with no press before it comes from a screen reader; it is sent on as Enter so it isn't counted twice.
			onclick: (e: MouseEvent) => {
				if (e.detail === 0) t.hold(e, new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			}
		})
	);
	const given = $derived({ id: `${uid}-trigger`, type: 'button', disabled, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-state': 'closed', ...menu.props });
</script>

{@render trigger(given)}
{#if menu.Panel}
	<menu.Panel id="{uid}-trigger" {disabled} give={menu.give} {portal} {content} {items} />
{/if}
