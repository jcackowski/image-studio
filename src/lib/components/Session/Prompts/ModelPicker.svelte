<script lang="ts" generics="M extends { id: string; name: string }">
	import { Combobox } from 'bits-ui';
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import { getPortal } from '#lib/client/portal.ts';

	interface Props {
		/** The input's id, for its label. */
		id: string;
		models: M[];
		/** Fallback chain ids, listed first in this order. */
		chain: string[];
		value: string;
		/** Shown after the model id in each option, e.g. "14 refs" or "Free". */
		detail: (m: M) => string;
		chainHeading: string;
		placeholder: string;
		/** Accessible name of the button that opens the full list. */
		listLabel: string;
		disabled?: boolean;
		onchange: (id: string) => void;
	}

	let { id, models, chain, value = $bindable(), detail, chainHeading, placeholder, listLabel, disabled = false, onchange }: Props = $props();

	/** Its list opens inside the panel it is in, if any (portal.ts). */
	const portal = getPortal();

	let search = $state('');

	const chainModels = $derived(chain.map((cid) => models.find((m) => m.id === cid)).filter((m): m is M => !!m));
	const otherModels = $derived(models.filter((m) => !chain.includes(m.id)));
	const items = $derived(models.map((m) => ({ value: m.id, label: m.name })));
	const selectedLabel = $derived(models.find((m) => m.id === value)?.name ?? '');
	/** The input's text: the chosen model's name, or what is typed while searching. */
	let inputText = $derived(selectedLabel);

	function matches(m: M): boolean {
		const q = search.trim().toLowerCase();
		return !q || m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
	}

	const shownChain = $derived(chainModels.filter(matches));
	const shownOther = $derived(otherModels.filter(matches));
</script>

<Combobox.Root
	type="single"
	bind:value
	{items}
	{disabled}
	inputValue={inputText}
	onValueChange={(v) => {
		if (v) onchange(v);
	}}
	onOpenChangeComplete={(o) => {
		if (o) return;
		search = '';
		// Closing without a pick leaves the typed search text; show the chosen model again.
		inputText = selectedLabel;
	}}
>
	<div class="control">
		<Combobox.Input
			{id}
			class="picker-input"
			{placeholder}
			oninput={(e) => (search = inputText = e.currentTarget.value)}
		/>
		<Combobox.Trigger>
			{#snippet child({ props })}
				<Tip text={listLabel} class="picker-tip"><button {...props} data-track="model_picker" class="picker-trigger" aria-label={listLabel}><Icon name="right" size={14} /></button></Tip>
			{/snippet}
		</Combobox.Trigger>
	</div>
	<Combobox.Portal to={portal?.el ?? 'body'}>
		<Combobox.Content class="picker-content" sideOffset={4}>
			<Combobox.Viewport class="picker-viewport">
				{#if shownChain.length}
					<Combobox.Group>
						<Combobox.GroupHeading class="picker-heading">{chainHeading}</Combobox.GroupHeading>
						{#each shownChain as m (m.id)}
							{@render item(m)}
						{/each}
					</Combobox.Group>
				{/if}
				{#if shownOther.length}
					<Combobox.Group>
						<Combobox.GroupHeading class="picker-heading">Other models</Combobox.GroupHeading>
						{#each shownOther as m (m.id)}
							{@render item(m)}
						{/each}
					</Combobox.Group>
				{/if}
				{#if !shownChain.length && !shownOther.length}
					<p class="picker-empty">No model matches "{search}".</p>
				{/if}
			</Combobox.Viewport>
		</Combobox.Content>
	</Combobox.Portal>
</Combobox.Root>

{#snippet item(m: M)}
	<Combobox.Item class="picker-item" value={m.id} label={m.name}>
		{#snippet children({ selected })}
			<span class="picker-name">{m.name}</span>
			<span class="picker-meta">{m.id}, {detail(m)}</span>
			{#if selected}<span class="picker-check" aria-hidden="true">✓</span>{/if}
		{/snippet}
	</Combobox.Item>
{/snippet}

<style>
	.control {
		position: relative;
	}
	.control :global(.picker-input) {
		width: 100%;
		min-height: var(--target-main);
		padding: 0 2.5rem 0 var(--s-3);
		font: 400 var(--step-0) / 1 var(--font-ui);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
	.control :global(.picker-input:disabled) {
		opacity: 0.5;
		cursor: not-allowed;
	}
	/* The tooltip's wrapper takes the button's place at the input's end. */
	.control :global(.picker-tip) {
		position: absolute;
		top: 50%;
		right: 4px;
		translate: 0 -50%;
	}
	.control :global(.picker-trigger) {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		padding: 0;
		color: var(--text-2);
		background: transparent;
		border: 0;
		border-radius: 4px;
		cursor: pointer;
		rotate: 90deg;
	}
	.control :global(.picker-trigger:hover) {
		color: var(--text);
		background: var(--surface-2);
	}

	/* The list renders in a portal, so these rules are global. */
	:global(.picker-content) {
		z-index: 50;
		width: max(var(--bits-combobox-anchor-width), 22rem);
		max-width: calc(100vw - 2rem);
		max-height: min(26rem, var(--bits-combobox-content-available-height));
		display: flex;
		flex-direction: column;
		background: var(--surface);
		color: var(--text);
		border: 1px solid var(--grid);
		border-radius: 8px;
		box-shadow: 0 12px 32px rgb(5 10 20 / 0.18);
		overflow: hidden;
	}
	:global(.picker-viewport) {
		padding: var(--s-1);
		overflow-y: auto;
	}
	:global(.picker-heading) {
		padding: var(--s-2) var(--s-2) var(--s-1);
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text-2);
	}
	:global(.picker-item) {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0 var(--s-2);
		padding: var(--s-2);
		border-radius: 4px;
		cursor: pointer;
		user-select: none;
	}
	:global(.picker-item[data-highlighted]) {
		background: var(--accent-soft);
	}
	:global(.picker-name) {
		font-size: var(--step--1);
		font-weight: 500;
	}
	:global(.picker-meta) {
		grid-column: 1;
		font-family: var(--font-mono);
		font-size: var(--step--2);
		color: var(--text-2);
		overflow-wrap: anywhere;
	}
	:global(.picker-check) {
		grid-column: 2;
		grid-row: 1 / span 2;
		align-self: center;
		color: var(--accent);
		font-weight: 700;
	}
	:global(.picker-empty) {
		padding: var(--s-3);
		font-size: var(--step--1);
		color: var(--text-2);
	}
</style>
