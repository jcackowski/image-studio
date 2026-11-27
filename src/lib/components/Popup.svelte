<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setPortal } from '#lib/client/portal.ts';
	import IconButton from '#lib/components/IconButton.svelte';

	/**
	 * A panel over the page, opened by a button with `popovertarget={id}`: above that button on wide screens (the
	 * button sets `anchor-name` to `anchor`), a sheet along the bottom on phones. Escape, a click outside and × close it,
	 * and the browser puts focus back on the button. Menus inside it open inside it (see portal.ts).
	 */
	interface Props {
		id: string;
		label: string;
		/** The CSS anchor name of the button that opens it; without one it opens in the middle of the window. */
		anchor?: string;
		/** Told when it opens or closes. */
		ontoggle?: (open: boolean) => void;
		/** On phones, as tall as it may be whatever it holds, for a list such as the history or the chat. */
		tall?: boolean;
		/** Opens scrolled to the end, for a list whose newest item is last (the chat). */
		atEnd?: boolean;
		children: Snippet;
	}

	let { id, label, anchor, ontoggle, tall = false, atEnd = false, children }: Props = $props();

	const uid = $props.id();
	let panel = $state<HTMLElement>();
	let body = $state<HTMLElement>();
	setPortal({
		get el() {
			return panel;
		}
	});

	function toggled(e: ToggleEvent) {
		const open = e.newState === 'open';
		// Focus moves to the panel so it is announced and the next Tab reaches its controls.
		if (open) panel?.focus();
		if (open && atEnd && body) body.scrollTop = body.scrollHeight;
		ontoggle?.(open);
	}
</script>

<div
	bind:this={panel}
	{id}
	class={['popup', { anchored: !!anchor, tall }]}
	style:position-anchor={anchor}
	popover="auto"
	role="dialog"
	aria-labelledby="{uid}-h"
	tabindex="-1"
	ontoggle={toggled}
>
	<div class="head">
		<h3 id="{uid}-h">{label}</h3>
		<IconButton icon="close" label="Close" detail={label} onclick={() => panel?.hidePopover()} />
	</div>
	<div class="body" bind:this={body}>{@render children()}</div>
</div>

<style>
	/* Its own surface, raised off the message box, so its controls read as separate from the message. Only the body
	   scrolls: menus open in the frame (portal.ts), which must not clip them. */
	.popup:popover-open {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
	}
	.popup {
		margin: auto;
		padding: 0;
		width: min(28rem, calc(100vw - 2 * var(--s-4)));
		max-height: min(80vh, 44rem);
		overflow: visible;
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 8px;
		box-shadow: 0 12px 32px rgb(5 10 20 / 0.18);
	}
	.popup:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2);
		padding: var(--s-2) var(--s-3) var(--s-2) var(--s-4);
		border-bottom: 1px solid var(--grid);
	}
	h3 {
		margin: 0;
		font-size: var(--step--1);
		font-weight: 600;
	}
	.body {
		display: grid;
		align-content: start;
		gap: var(--s-3);
		min-height: 0;
		padding: var(--s-3) var(--s-4) var(--s-4);
		overflow: auto;
		overscroll-behavior: contain;
	}
	/* Wide screens: just above the button that opened it, as wide as the button's column. */
	@media (min-width: 50.01rem) {
		.popup.anchored {
			position: fixed;
			inset: auto;
			margin: 0;
			left: anchor(left);
			right: anchor(right);
			bottom: calc(anchor(top) + var(--s-2));
			width: auto;
		}
	}
	/* Phones: a sheet along the bottom, within reach of the thumb, over a dimmed page. */
	@media (max-width: 50rem) {
		.popup {
			position: fixed;
			inset: auto 0 0 0;
			margin: 0;
			width: 100%;
			max-width: none;
			max-height: 85vh;
			border-width: 1px 0 0;
			border-radius: 12px 12px 0 0;
		}
		.popup.tall {
			height: 85vh;
			height: 85dvh;
		}
		.popup::backdrop {
			background: var(--backdrop);
		}
		/* It slides up from the bottom edge, so it reads as lying over the page, which is still underneath. */
		.popup:popover-open {
			animation: sheet-up 200ms ease-out;
		}
		@media (prefers-reduced-motion: reduce) {
			.popup:popover-open {
				animation: none;
			}
		}
	}
	@keyframes sheet-up {
		from {
			transform: translateY(100%);
		}
		to {
			transform: none;
		}
	}
</style>
