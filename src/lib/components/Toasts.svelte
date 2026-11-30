<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import type { Toasts } from '#lib/client/toasts.svelte.ts';

	interface Props {
		toasts: Toasts;
	}

	let { toasts }: Props = $props();

	/** The newest message of each kind, for the screen-reader announcements. */
	const latestStatus = $derived(toasts.items.findLast((t) => t.kind === 'status')?.text ?? '');
	const latestError = $derived(toasts.items.findLast((t) => t.kind === 'error')?.text ?? '');
</script>

<!-- Announcements live apart from the visible stack, so the Close buttons aren't read out with each message. -->
<div class="visually-hidden" role="status">{latestStatus}</div>
<div class="visually-hidden" role="alert">{latestError}</div>

{#if toasts.items.length}
	<section class="toasts" aria-label="Notifications">
		{#each toasts.items as t (t.id)}
			<div
				class={['toast', { error: t.kind === 'error' }]}
				role="group"
				aria-label={t.kind === 'error' ? 'Error' : 'Notification'}
				onpointerenter={() => toasts.pause(t.id)}
				onpointerleave={() => toasts.resume(t.id)}
				onfocusin={() => toasts.pause(t.id)}
				onfocusout={() => toasts.resume(t.id)}
			>
				<p class="text">
					{t.text}
					{#if t.link}<a class="link" href={t.link.href} onclick={() => toasts.dismiss(t.id)}>{t.link.label}</a>{/if}
				</p>
				<Tip text="Dismiss">
					<button class="close" type="button" onclick={() => toasts.dismiss(t.id)}>
						<Icon name="close" size={16} /><span class="visually-hidden">Dismiss</span>
					</button>
				</Tip>
			</div>
		{/each}
	</section>
{/if}

<style>
	.toasts {
		position: fixed;
		right: var(--s-4);
		bottom: var(--s-4);
		z-index: 40;
		display: grid;
		gap: var(--s-2);
		width: min(24rem, calc(100vw - 2 * var(--s-4)));
		pointer-events: none;
	}
	.toast {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: start;
		gap: var(--s-2);
		padding: var(--s-3) var(--s-2) var(--s-3) var(--s-4);
		font-size: var(--step--1);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-left: 4px solid var(--accent);
		border-radius: var(--r-control);
		box-shadow: 0 6px 24px rgb(0 0 0 / 0.18);
		pointer-events: auto;
		animation: toast-in 160ms ease-out;
	}
	.toast.error {
		border-left-color: var(--danger);
	}
	.text {
		align-self: center;
		overflow-wrap: anywhere;
	}
	.link {
		margin-left: var(--s-1);
		font-weight: 600;
	}
	.close {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		color: var(--text-2);
		background: transparent;
		border: 0;
		border-radius: 4px;
		cursor: pointer;
	}
	.close:hover {
		color: var(--text);
		background: var(--surface-2);
	}
	@keyframes toast-in {
		from {
			opacity: 0;
			translate: 0 8px;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.toast {
			animation: none;
		}
	}
	/* Narrow screens: across the bottom, clear of the home indicator. */
	@media (max-width: 50rem) {
		.toasts {
			left: max(var(--s-3), env(safe-area-inset-left, 0px));
			right: max(var(--s-3), env(safe-area-inset-right, 0px));
			bottom: max(var(--s-3), env(safe-area-inset-bottom, 0px));
			width: auto;
		}
	}
</style>
