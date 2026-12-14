<script lang="ts" module>
	export interface Props {
		/** The image's number, added to the name for screen readers so each card's button is told apart. */
		seq: number;
		current: boolean;
		disabled: boolean;
		onclick: () => void;
		/** Its name in usage stats (`data-track`), when its clicks are counted. */
		track?: string;
	}
</script>

<script lang="ts">
	/**
	 * The text button on Outputs cards, images in Prompts and the stage's bar that makes an image the one the next message works on.
	 * On the working image it reads Working on, so its name carries the state (no aria-pressed: a toggle's name stays fixed).
	 */
	let { seq, current, disabled, onclick, track = 'work_on' }: Props = $props();
</script>

<button class={['work-on', { current }]} type="button" data-track={track} {disabled} {onclick}>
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
