<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import { SESSION_SORTS, type SessionSort } from '#lib/client/sort-sessions.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import type { Layout } from '#lib/components/Studio/studio.svelte.ts';

	/** How the Library lists sessions: an icon button whose menu picks the layout and the order. It stays open after a choice, so both can be set in one visit. */
	interface Props {
		layout: Layout;
		sort: SessionSort;
		onlayout: (layout: Layout) => void;
		onsort: (sort: SessionSort) => void;
	}
	let { layout, sort, onlayout, onsort }: Props = $props();

	const LAYOUTS = [
		{ value: 'grid', label: 'Grid' },
		{ value: 'list', label: 'List' }
	] as const;
</script>

{#snippet option(value: string, label: string, track: string)}
	<DropdownMenu.RadioItem class="menu-item display-item" {value} closeOnSelect={false} data-track={track}>
		{#snippet children({ checked })}
			<span class="display-mark">{#if checked}<Icon name="check" size={16} />{/if}</span><span class="menu-name">{label}</span>
		{/snippet}
	</DropdownMenu.RadioItem>
{/snippet}

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Tip text="Display"><button {...props} class="btn display-button" type="button" data-track="display_options" aria-label="Display"><Icon name="sliders" size={18} /></button></Tip>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content class="menu-content" align="end" sideOffset={4} collisionPadding={8}>
			<DropdownMenu.RadioGroup value={layout} onValueChange={(v) => onlayout(v as Layout)}>
				<DropdownMenu.GroupHeading class="display-heading">Layout</DropdownMenu.GroupHeading>
				{#each LAYOUTS as o (o.value)}{@render option(o.value, o.label, `layout_${o.value}`)}{/each}
			</DropdownMenu.RadioGroup>
			<DropdownMenu.Separator class="menu-sep" />
			<DropdownMenu.RadioGroup value={sort} onValueChange={(v) => onsort(v as SessionSort)}>
				<DropdownMenu.GroupHeading class="display-heading">Sort</DropdownMenu.GroupHeading>
				{#each SESSION_SORTS as o (o.value)}{@render option(o.value, o.label, `sort_${o.value}`)}{/each}
			</DropdownMenu.RadioGroup>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>

<style>
	.display-button {
		width: var(--target-main);
		padding: 0;
		color: var(--text-2);
	}
	.display-button:hover,
	.display-button[aria-expanded='true'] {
		color: var(--text);
		background: var(--surface-2);
	}
	/* The menu is drawn at the end of the page, outside this component. */
	:global(.display-heading) {
		padding: var(--s-1) var(--s-2);
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text-2);
	}
	:global(.menu-item.display-item) {
		grid-template-columns: 16px minmax(0, 1fr);
		align-items: center;
		column-gap: var(--s-2);
	}
	:global(.display-mark) {
		display: grid;
		height: 16px;
		color: var(--accent);
	}
</style>
