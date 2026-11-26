<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { setTheme, type Theme } from '#lib/client/theme.ts';

	/** System, Light and Dark as a segmented radio group; choosing one applies and remembers it. */
	interface Props {
		/** The chosen theme, shared by every copy of the switch. */
		theme: Theme;
	}

	let { theme = $bindable() }: Props = $props();

	// Each copy of the switch has its own group name, so two sets of radios don't merge.
	const uid = $props.id();

	const THEMES: { value: Theme; label: string }[] = [
		{ value: 'system', label: 'System' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	];

	function choose(next: Theme) {
		theme = next;
		setTheme(next);
	}
</script>

<fieldset class="theme">
	<legend class="label-sm">Theme</legend>
	<div class="seg">
		{#each THEMES as t (t.value)}
			<label class="seg-item" title={t.label}>
				<input type="radio" name={`${uid}-theme`} value={t.value} checked={theme === t.value} onchange={() => choose(t.value)} />
				<Icon name={t.value} size={16} /><span class="label">{t.label}</span>
			</label>
		{/each}
	</div>
</fieldset>

<style>
	.theme {
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	.label-sm {
		padding: 0 var(--s-2);
		margin-bottom: var(--s-1);
		font-size: var(--step--2);
		font-weight: 500;
		color: var(--text-2);
	}
	.seg {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2px;
		padding: 2px;
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
	.seg-item {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--s-1);
		min-height: 32px;
		font-size: var(--step--2);
		font-weight: 500;
		color: var(--text-2);
		border-radius: 4px;
		cursor: pointer;
	}
	.seg-item input {
		position: absolute;
		inset: 0;
		opacity: 0;
		margin: 0;
		cursor: pointer;
	}
	.seg-item:has(input:checked) {
		color: var(--text);
		background: var(--surface-2);
	}
	.seg-item:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 1px;
	}

	/* Icon rail: the sidebar column (Studio.svelte) is icon-wide */
	@container sidebar (width < 10rem) {
		.label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip: rect(0 0 0 0);
			white-space: nowrap;
		}
		.seg {
			grid-template-columns: minmax(0, 1fr);
		}
		.label-sm {
			text-align: center;
			padding: 0;
		}
	}
</style>
