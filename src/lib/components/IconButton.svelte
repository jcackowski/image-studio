<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';

	type IconName = 'plus' | 'close' | 'edit' | 'eye' | 'arrow' | 'download' | 'up' | 'down' | 'checked' | 'unchecked' | 'refresh' | 'sparkle' | 'check' | 'checklist' | 'move' | 'trash';

	/**
	 * A square icon button with a tooltip that names it. The tooltip shows on hover and on keyboard
	 * focus, stays while the pointer is over it, and Escape hides it.
	 */
	interface Props {
		icon: IconName;
		/** The button's name, shown as the tooltip. */
		label: string;
		/** Added to the name for screen readers only, e.g. which image it acts on. */
		detail?: string;
		/** Makes it a toggle button (aria-pressed). */
		pressed?: boolean;
		/** Makes it a disclosure button (aria-expanded) for the element with id `controls`. */
		expanded?: boolean;
		controls?: string;
		disabled?: boolean;
		/** `danger` turns red on hover (a removal); `delete` is red throughout; `ok` shows its pressed state in green (something switched on). */
		tone?: 'default' | 'danger' | 'delete' | 'ok';
		onclick: () => void;
		/** Its name in usage stats (`data-track`), when its clicks are counted. */
		track?: string;
	}

	let { icon, label, detail = '', pressed, expanded, controls, disabled = false, tone = 'default', onclick, track }: Props = $props();

	let show = $state(false);
	let tip = $state<HTMLElement>();
	/** Pixels the tooltip is moved left (or right, when negative) to stay inside its scrolling column. */
	let shift = $state(0);

	/** The edges of the nearest ancestor that clips or scrolls sideways, else the window. */
	function bounds(el: HTMLElement): { left: number; right: number } {
		for (let p = el.parentElement; p; p = p.parentElement) {
			// A column laid out with display: contents (phones) has no box of its own; skip it.
			if (p.clientWidth > 0 && getComputedStyle(p).overflowX !== 'visible') {
				const r = p.getBoundingClientRect();
				return { left: r.left, right: r.left + p.clientWidth };
			}
		}
		return { left: 0, right: document.documentElement.clientWidth };
	}

	$effect(() => {
		if (!show || !tip) return;
		const rect = tip.getBoundingClientRect();
		const box = bounds(tip);
		const over = rect.right - (box.right - 8);
		const under = box.left + 8 - rect.left;
		shift = over > 0 ? over : under > 0 ? -under : 0;
		return () => (shift = 0);
	});
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && show && (show = false)} />

<span class="wrap" role="presentation" onpointerenter={() => (show = true)} onpointerleave={() => (show = false)}>
	<button
		class={['icon-btn', { danger: tone === 'danger' || tone === 'delete', delete: tone === 'delete', ok: tone === 'ok' }]}
		type="button"
		data-track={track}
		aria-pressed={pressed === undefined ? undefined : pressed}
		aria-expanded={expanded === undefined ? undefined : expanded}
		aria-controls={controls}
		{disabled}
		{onclick}
		onfocus={(e) => (show = (e.currentTarget as HTMLElement).matches(':focus-visible'))}
		onblur={() => (show = false)}
	>
		<Icon name={icon} size={16} />
		<span class="visually-hidden">{label}{detail ? ` ${detail}` : ''}</span>
	</button>
	{#if show}
		<span class="tip" bind:this={tip} aria-hidden="true" style:--shift={`${shift}px`}>{label}</span>
	{/if}
</span>

<style>
	.wrap {
		position: relative;
		display: inline-flex;
	}
	.icon-btn {
		display: inline-grid;
		place-items: center;
		width: 32px;
		height: 32px;
		padding: 0;
		color: var(--text-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.icon-btn:hover:not(:disabled) {
		color: var(--text);
		border-color: var(--control);
	}
	.icon-btn[aria-pressed='true'] {
		color: var(--accent);
		border-color: var(--accent);
	}
	.icon-btn.ok[aria-pressed='true'] {
		color: var(--ok);
		border-color: var(--ok);
	}
	.icon-btn.danger:hover:not(:disabled) {
		color: var(--danger);
		border-color: var(--danger);
	}
	.icon-btn.delete {
		color: var(--danger);
	}
	.icon-btn:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.icon-btn:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}
	.tip {
		position: absolute;
		bottom: calc(100% + 6px);
		left: 50%;
		z-index: 5;
		transform: translateX(calc(-50% - var(--shift, 0px)));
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
	/* Bridges the gap to the button so the pointer can move onto the tooltip without it closing. */
	.tip::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 100%;
		height: 6px;
	}
</style>
