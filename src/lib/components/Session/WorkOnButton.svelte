<script lang="ts" module>
	export interface Props {
		/** The image's number, added to the name for screen readers so each card's button is told apart. */
		seq: number;
		current: boolean;
		disabled: boolean;
		/** Sits over an image (the stage's corner): a full-size target, lifted off the image by a shadow. */
		raised?: boolean;
		onclick: () => void;
	}
</script>

<script lang="ts">
	/**
	 * The text button on history cards, chat images and the stage's corner that makes an image the one the next message works on.
	 * On the working image it reads Working on, so its name carries the state (no aria-pressed: a toggle's name stays fixed).
	 */
	let { seq, current, disabled, raised = false, onclick }: Props = $props();
</script>

<button class={['work-on', { current, raised }]} type="button" {disabled} {onclick}>
	{current ? 'Working on' : 'Work on this'}<span class="visually-hidden"> (#{seq})</span>
</button>

<style>
	.work-on {
		display: inline-flex;
		align-items: center;
		min-height: 32px;
		padding: 0 var(--s-2);
		font: 500 var(--step--1) / 1 var(--font-ui);
		color: var(--text);
		white-space: nowrap;
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.work-on.raised {
		min-height: var(--target-main);
		box-shadow: 0 2px 8px rgb(5 10 20 / 0.25);
	}
	/* As tall as the stage's other corner buttons, which shrink once the image has room for their labels. */
	@container stage-image (min-width: 34rem) {
		.work-on.raised {
			min-height: var(--target-min);
		}
	}
	.work-on:hover:not(:disabled) {
		background: var(--surface-2);
	}
	/* Pressed: accent text and a double-weight accent edge, so the state shows in its shape and words as well as colour. */
	.work-on.current {
		font-weight: 600;
		color: var(--accent);
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.work-on.current.raised {
		box-shadow:
			inset 0 0 0 1px var(--accent),
			0 2px 8px rgb(5 10 20 / 0.25);
	}
	.work-on.current:hover:not(:disabled) {
		background: var(--surface);
	}
	.work-on:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.work-on:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}
</style>
