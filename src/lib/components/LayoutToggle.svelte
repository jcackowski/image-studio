<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';

	/** Grid / List switch. `name` keeps each view's radio group separate. */
	interface Props {
		name: string;
		value: 'grid' | 'list';
		onchange: (value: 'grid' | 'list') => void;
	}
	let { name, value, onchange }: Props = $props();

	const OPTIONS = [
		{ value: 'grid', label: 'Grid', icon: 'library' },
		{ value: 'list', label: 'List', icon: 'list' }
	] as const;
</script>

<fieldset class="toggle">
	<legend class="visually-hidden">Layout</legend>
	{#each OPTIONS as o (o.value)}
		<label class="opt" title={`${o.label} view`}>
			<input type="radio" {name} data-track="layout_{o.value}" value={o.value} checked={value === o.value} onchange={() => onchange(o.value)} />
			<Icon name={o.icon} size={16} /><span>{o.label}</span>
		</label>
	{/each}
</fieldset>

<style>
	.toggle {
		display: inline-flex;
		gap: 2px;
		margin: 0;
		padding: 2px;
		border: 1px solid var(--control);
		border-radius: var(--r-control);
		min-width: 0;
	}
	.opt {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		min-height: 28px;
		padding: 0 var(--s-2);
		font-size: var(--step--1);
		font-weight: 500;
		color: var(--text-2);
		border-radius: 4px;
		cursor: pointer;
	}
	.opt input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	.opt:has(input:checked) {
		color: var(--text);
		background: var(--surface-2);
	}
	.opt:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 1px;
	}
</style>
