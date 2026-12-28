<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ContextMenuContentProps } from 'bits-ui';
	import { getReportError } from '#lib/client/report-error.ts';
	import { LazyTrigger, MENU_FAILED, type ContextMenuParts, type TriggerProps } from './lazy-trigger.svelte.ts';

	/**
	 * A menu opened by a right-click, the menu key or a long press on an element, whose code loads when it is about to be
	 * used (LazyTrigger). `trigger` draws the element, which must have the given props spread on it; `items` draws what is
	 * in it from the bits-ui pieces it is given.
	 */
	interface Props {
		trigger: Snippet<[TriggerProps]>;
		items: Snippet<[ContextMenuParts]>;
		/** Leaves a right-click to the browser's own menu. */
		disabled?: boolean;
		/** Changes to the content's bits-ui props. */
		content?: ContextMenuContentProps;
		onopenchange?: (open: boolean) => void;
	}
	let { trigger, items, disabled = false, content = {}, onopenchange }: Props = $props();

	const uid = $props.id();
	const reportError = getReportError();

	/** A finger held down opens the menu after a while, so its press is kept only until it moves or lifts. */
	const menu = new LazyTrigger(
		() => import('./ContextMenuPanel.svelte'),
		() => reportError?.(MENU_FAILED),
		(t) => {
			const ended = (e: PointerEvent) => {
				if (e.pointerType !== 'mouse') t.drop('pointerdown');
			};
			return {
				onpointerdown: (e: PointerEvent) => {
					if (!disabled && e.pointerType !== 'mouse') t.hold(e);
				},
				onpointermove: ended,
				onpointerup: ended,
				onpointercancel: ended,
				oncontextmenu: (e: MouseEvent) => {
					if (disabled || e.defaultPrevented) return;
					e.preventDefault();
					t.hold(e);
				}
			};
		}
	);
	const given = $derived({ id: `${uid}-trigger`, 'data-state': 'closed', ...menu.props });
</script>

{@render trigger(given)}
{#if menu.Panel}
	<menu.Panel id="{uid}-trigger" {disabled} give={menu.give} {content} {items} {onopenchange} />
{/if}
