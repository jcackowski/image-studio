<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';

	/**
	 * The shell every dialog uses: opens as a modal on mount, closes on Escape (and, with `backdropClose`, a click
	 * outside), and puts focus back where it was. Size it with style props: `<Modal --modal-width="40rem">`.
	 * The content gets the heading's id (for `<h2 id={headingId}>`, which names the dialog) and `close`.
	 */
	interface Props {
		/** The id of the element that describes the dialog, if any. */
		describedby?: string;
		/** A click on the backdrop closes the dialog. */
		backdropClose?: boolean;
		/** Fills the window (all of it on phones), for content that needs every pixel; the content gets its full height. */
		fill?: boolean;
		/** The element focused on open; by default the browser picks the first focusable one. */
		initialFocus?: () => HTMLElement | null | undefined;
		onclose: () => void;
		children: Snippet<[{ headingId: string; close: () => void }]>;
	}

	let { describedby, backdropClose = false, fill = false, initialFocus, onclose, children }: Props = $props();

	const uid = $props.id();
	const headingId = `${uid}-h`;
	let dialog = $state<HTMLDialogElement>();
	let returnFocus: HTMLElement | null = null;

	const close = () => dialog?.close();

	onMount(async () => {
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialog?.showModal();
		if (initialFocus) {
			await tick();
			initialFocus()?.focus();
		}
	});

	function restoreFocus() {
		onclose();
		// The control that opened it can be gone (a deleted workspace's button). Focus then goes to the current
		// item of a dialog still open underneath (the phone menu), or to the main view.
		if (returnFocus?.isConnected) {
			returnFocus.focus();
			return;
		}
		const under = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop();
		const target = under?.querySelector<HTMLElement>('[aria-current="true"]') ?? under?.querySelector<HTMLElement>('a, button') ?? document.querySelector<HTMLElement>('main');
		target?.focus();
	}
</script>

<dialog
	bind:this={dialog}
	class={['modal', { fill }]}
	aria-labelledby={headingId}
	aria-describedby={describedby}
	onclick={(e) => backdropClose && e.target === dialog && close()}
	onclose={restoreFocus}
>
	{@render children({ headingId, close })}
</dialog>

<style>
	.modal {
		width: min(var(--modal-width, 28rem), calc(100vw - 2rem));
		max-width: calc(100vw - 2rem);
		max-height: var(--modal-max-height, calc(100dvh - 2rem));
		padding: var(--modal-padding, var(--s-5));
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.modal.fill {
		width: calc(100vw - 2 * var(--s-4));
		height: calc(100dvh - 2 * var(--s-4));
		max-width: none;
		max-height: none;
		padding: var(--s-4);
		overflow: hidden;
	}
	@media (max-width: 50rem) {
		.modal.fill {
			width: 100vw;
			height: 100dvh;
			margin: 0;
			padding: var(--s-3) var(--s-3) max(var(--s-3), env(safe-area-inset-bottom, 0px));
			border: 0;
			border-radius: 0;
		}
	}
	.modal::backdrop {
		background: var(--modal-backdrop, var(--backdrop));
	}
</style>
