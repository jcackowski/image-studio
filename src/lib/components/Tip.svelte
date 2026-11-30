<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';
	import type { Attachment } from 'svelte/attachments';

	/**
	 * A tooltip above its control. It shows on hover and on keyboard focus, stays while the pointer is over it,
	 * and Escape hides it. It is hidden from screen readers: the control must carry the same words itself.
	 */
	interface Props {
		/** The tooltip's words. */
		text: string;
		/** Wraps the words over several lines instead of one. */
		wide?: boolean;
		/** Shown; a control may also open and close it, e.g. on a tap. */
		show?: boolean;
		/** Classes for the wrapper around the control, e.g. to position it where the control sat on its own. */
		class?: ClassValue;
		children: Snippet;
	}

	let { text, wide = false, show = $bindable(false), class: className, children }: Props = $props();

	/** Where the tooltip sits in the window, once measured. */
	let at = $state<{ left: number; top: number } | null>(null);

	/**
	 * Places the tooltip, once drawn, above its control and inside the window. It is fixed to the window, so it
	 * neither widens the page nor is cut off by a scrolling column.
	 */
	const place: Attachment<HTMLElement> = (tip) => {
		const anchor = (tip.parentElement ?? tip).getBoundingClientRect();
		const width = tip.offsetWidth;
		const room = document.documentElement.clientWidth;
		const left = Math.min(Math.max(8, anchor.left + anchor.width / 2 - width / 2), room - 8 - width);
		at = { left: Math.max(8, left), top: Math.max(8, anchor.top - tip.offsetHeight - 6) };
		return () => (at = null);
	};
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && show && (show = false)} />

<span
	class={['wrap', className]}
	role="presentation"
	onpointerenter={() => (show = true)}
	onpointerleave={() => (show = false)}
	onfocusin={(e) => (show = (e.target as HTMLElement).matches(':focus-visible'))}
	onfocusout={() => (show = false)}
>
	{@render children()}
	{#if show}
		<span class={['tip', { wide, placed: at }]} aria-hidden="true" style:left={at ? `${at.left}px` : undefined} style:top={at ? `${at.top}px` : undefined} {@attach place}>{text}</span>
	{/if}
</span>

<style>
	.wrap {
		position: relative;
		display: inline-flex;
		min-width: 0;
		max-width: 100%;
	}
	/* Measured first at the window's corner, unseen, then moved into place. */
	.tip {
		position: fixed;
		left: 0;
		top: 0;
		z-index: 60;
		visibility: hidden;
		padding: var(--s-1) var(--s-2);
		font-size: var(--step--2);
		font-weight: 500;
		line-height: 1.3;
		white-space: nowrap;
		color: var(--surface);
		background: var(--text);
		border-radius: var(--r-thumb);
		pointer-events: auto;
	}
	.tip.placed {
		visibility: visible;
	}
	.tip.wide {
		width: max-content;
		max-width: min(20rem, calc(100vw - 2rem));
		white-space: normal;
	}
	/* Bridges the gap to the control so the pointer can move onto the tooltip without it closing. */
	.tip::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 100%;
		height: 6px;
	}
</style>
