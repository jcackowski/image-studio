<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import { SESSION_SORTS, type SessionSort } from '#lib/client/sort-sessions.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import type { Layout } from '#lib/components/Studio/studio.svelte.ts';

	/**
	 * How the Library lists sessions: a Sort button, named with the current order, and a Display button for the layout.
	 * With room in the `sessions` container they show words; without, icons with tooltips. The Display menu stays open after a choice.
	 */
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
	const sortLabel = $derived(SESSION_SORTS.find((s) => s.value === sort)?.label ?? '');
</script>

{#snippet option(value: string, label: string, track: string, stay: boolean)}
	<DropdownMenu.RadioItem class="menu-item option-item" {value} closeOnSelect={!stay} data-track={track}>
		{#snippet children({ checked })}
			<span class="option-mark">{#if checked}<Icon name="check" size={16} />{/if}</span><span class="menu-name">{label}</span>
		{/snippet}
	</DropdownMenu.RadioItem>
{/snippet}

<span class="options">
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Tip text={`Sort: ${sortLabel}`}
					><button {...props} class="option-button" type="button" data-track="sort_options" aria-label={`Sort: ${sortLabel}`}
						><Icon name="sort" size={18} /><span class="word">{sortLabel}</span><span class="word"><Icon name="down" size={14} /></span></button
					></Tip
				>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Portal>
			<DropdownMenu.Content class="menu-content" align="end" sideOffset={4} collisionPadding={8} aria-label="Sort sessions">
				<DropdownMenu.RadioGroup value={sort} onValueChange={(v) => onsort(v as SessionSort)}>
					{#each SESSION_SORTS as o (o.value)}{@render option(o.value, o.label, `sort_${o.value}`, false)}{/each}
				</DropdownMenu.RadioGroup>
			</DropdownMenu.Content>
		</DropdownMenu.Portal>
	</DropdownMenu.Root>
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Tip text="Display"
					><button {...props} class="option-button" type="button" data-track="display_options" aria-label="Display"
						><Icon name="sliders" size={18} /><span class="word">Display</span><span class="word"><Icon name="down" size={14} /></span></button
					></Tip
				>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Portal>
			<DropdownMenu.Content class="menu-content" align="end" sideOffset={4} collisionPadding={8} aria-label="Display">
				<DropdownMenu.RadioGroup value={layout} onValueChange={(v) => onlayout(v as Layout)}>
					<DropdownMenu.GroupHeading class="option-heading">Layout</DropdownMenu.GroupHeading>
					{#each LAYOUTS as o (o.value)}{@render option(o.value, o.label, `layout_${o.value}`, true)}{/each}
				</DropdownMenu.RadioGroup>
			</DropdownMenu.Content>
		</DropdownMenu.Portal>
	</DropdownMenu.Root>
</span>

<style>
	/* The last button's chevron or icon, not its unseen edge, lines up with the sessions' edge. */
	.options {
		display: inline-flex;
		margin-inline-end: calc(-1 * var(--s-2));
	}
	.option-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--s-1);
		min-width: var(--target-main);
		height: var(--target-main);
		padding: 0 var(--s-2);
		font: 500 var(--step--1) / 1 var(--font-ui);
		color: var(--text-2);
		white-space: nowrap;
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.option-button:hover,
	.option-button[aria-expanded='true'] {
		color: var(--text);
		background: var(--surface-2);
	}
	.word {
		display: inline-flex;
	}
	/* The words are on the button, so it needs no tooltip. */
	@container sessions (width >= 30rem) {
		.options :global(.tip) {
			display: none;
		}
	}
	@container sessions (width < 30rem) {
		.options {
			margin-inline-end: calc(-1 * var(--s-3));
		}
		.option-button {
			padding: 0;
		}
		.word {
			display: none;
		}
	}
	/* The menus are drawn at the end of the page, outside this component. */
	:global(.option-heading) {
		padding: var(--s-1) var(--s-2);
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text-2);
	}
	:global(.menu-item.option-item) {
		grid-template-columns: 16px minmax(0, 1fr);
		align-items: center;
		column-gap: var(--s-2);
	}
	:global(.option-mark) {
		display: grid;
		height: 16px;
		color: var(--accent);
	}
</style>
