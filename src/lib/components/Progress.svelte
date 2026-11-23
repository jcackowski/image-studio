<script lang="ts">
	/**
	 * An indeterminate spinner with a running seconds count. The surrounding page's
	 * role="status" region announces what is happening, so this is hidden from screen readers.
	 */
	interface Props {
		label: string;
		seconds: number;
	}
	let { label, seconds }: Props = $props();
</script>

<span class="progress" aria-hidden="true">
	<span class="spinner"></span>
	<span class="text">{label}</span>
	<span class="mono secs">{seconds}s</span>
</span>

<style>
	.progress {
		display: inline-flex;
		align-items: center;
		gap: var(--s-2);
	}
	.spinner {
		width: 16px;
		height: 16px;
		flex: none;
		border-radius: 50%;
		border: 2px solid color-mix(in srgb, currentColor 25%, transparent);
		border-top-color: currentColor;
		animation: spin 0.8s linear infinite;
	}
	.secs {
		opacity: 0.8;
	}
	@keyframes spin {
		to {
			rotate: 1turn;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.spinner {
			animation: none;
			border-color: currentColor;
			border-style: dotted;
		}
	}
</style>
