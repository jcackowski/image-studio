<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { readTheme, setTheme, type Theme } from '#lib/client/theme.ts';

	/** System, Light and Dark as a segmented radio group; choosing one applies and remembers it in this browser. */
	interface Props {
		/** The id of the section heading that names the group. */
		titleId: string;
	}

	let { titleId }: Props = $props();

	const uid = $props.id();
	let theme = $state<Theme>(readTheme());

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

<fieldset class="theme" aria-labelledby={titleId} aria-describedby="{uid}-lead">
	<p class="lead" id="{uid}-lead">System follows your computer's light or dark setting. Saved in this browser.</p>
	<div class="seg">
		{#each THEMES as t (t.value)}
			<label class="seg-item">
				<input type="radio" name={`${uid}-theme`} data-track="theme_{t.value}" value={t.value} checked={theme === t.value} onchange={() => choose(t.value)} />
				<Icon name={t.value} size={16} /><span>{t.label}</span>
			</label>
		{/each}
	</div>
</fieldset>

<style>
	.theme {
		display: grid;
		gap: var(--s-2);
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	.lead {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.seg {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2px;
		max-width: 24rem;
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
		min-height: var(--target-main);
		font-size: var(--step--1);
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
</style>
