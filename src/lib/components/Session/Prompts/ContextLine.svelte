<script lang="ts" module>
	import type { Snippet } from 'svelte';

	/** One group the next message uses beyond its text (its recipes, references or Keep). */
	export interface ContextSection {
		key: string;
		/** The chip's text, saying what the group holds now ("4 of 4 references"). */
		label: string;
		/** The group's name, for its section and sheet. */
		title: string;
		icon?: 'recipe';
		/** The group is in use (references switched on): its text is green. */
		on?: boolean;
		/** Small images shown as an overlapping stack before the text, in place of an icon; undefined while one loads. */
		thumbs?: (string | undefined)[];
		/** What the group holds, opened from the chip; or `go` instead, a place the chip takes you (its arrow says so). */
		content?: Snippet;
		go?: () => void;
	}
</script>

<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import Icon from '#lib/components/Icon.svelte';
	import Popup, { openPopup } from '#lib/components/Popup.svelte';

	/**
	 * What the next message uses, as one line of chips. Each chip opens its group, one at a time: under the line on
	 * wide screens, as a sheet on phones. Open groups close when `closeKey` changes (a message was sent). `action` is a
	 * chip that does something instead of opening a group, such as Apply recipe…; it comes first, where the group it
	 * stands in for appears once it has something in it.
	 */
	interface Props {
		label: string;
		sections: ContextSection[];
		action?: { label: string; onclick: () => void };
		closeKey: unknown;
		disabled: boolean;
	}

	let { label, sections, action, closeKey, disabled }: Props = $props();

	const uid = $props.id();
	const phone = new MediaQuery('max-width: 50rem');

	/** The group opened under the line, and the closeKey it was opened at. */
	let chosen = $state<{ key: string; at: unknown } | null>(null);
	const open = $derived(chosen && chosen.at === closeKey && sections.some((s) => s.key === chosen?.key) ? chosen.key : null);
	const shown = $derived(sections.find((s) => s.key === open && s.content));
	/** The group whose sheet is open on a phone. */
	let sheet = $state<string | null>(null);

	function toggle(key: string) {
		chosen = open === key ? null : { key, at: closeKey };
	}
</script>

{#snippet lead(s: ContextSection)}
	{#if s.thumbs?.length}
		<span class="stack" aria-hidden="true">
			{#each s.thumbs as src, i (i)}
				{#if src}<img {src} alt="" />{:else}<span class="blank"></span>{/if}
			{/each}
		</span>
	{:else if s.icon}
		<Icon name={s.icon} size={14} />
	{/if}
{/snippet}

{#if sections.length || action}
	<div class="context" role="group" aria-label={label}>
		<span class="line">
			{#if action}
				<button class="ctx" type="button" {disabled} onclick={action.onclick}><Icon name="recipe" size={14} /><span class="text">{action.label}</span></button>
			{/if}
			{#each sections as s (s.key)}
				{@const expanded = phone.current ? sheet === s.key : open === s.key}
				{#if s.go}
					<button class="ctx" type="button" {disabled} onclick={s.go}>
						{@render lead(s)}<span class={['text', { on: s.on }]}>{s.label}</span><Icon name="arrow" size={14} />
					</button>
				{:else if phone.current}
					<button class={['ctx', { expanded }]} type="button" aria-haspopup="dialog" {disabled} onclick={() => openPopup(`${uid}-${s.key}`)}>
						{@render lead(s)}<span class="text">{s.label}</span><Icon name="down" size={14} />
					</button>
				{:else}
					<button
						class={['ctx', { expanded }]}
						type="button"
						aria-expanded={expanded}
						aria-controls={expanded ? `${uid}-section` : undefined}
						{disabled}
						onclick={() => toggle(s.key)}
					>
						{@render lead(s)}<span class="text">{s.label}</span><Icon name={expanded ? 'up' : 'down'} size={14} />
					</button>
				{/if}
			{/each}
		</span>
		{#if !phone.current && shown?.content}
			<div class="section" id="{uid}-section" role="region" aria-label={shown.title}>{@render shown.content()}</div>
		{/if}
	</div>
	{#if phone.current}
		{#each sections as s (s.key)}
			{#if s.content}
				<Popup id="{uid}-{s.key}" label={s.title} ontoggle={(o) => (sheet = o ? s.key : sheet === s.key ? null : sheet)}>{@render s.content()}</Popup>
			{/if}
		{/each}
	{/if}
{/if}

<style>
	.context {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	/* Each chip names what its group holds; the chevron at the end opens it, as everywhere in the message box. */
	.ctx {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		min-height: 32px;
		max-width: 100%;
		padding: 0 var(--s-2);
		font: 500 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 999px;
		cursor: pointer;
	}
	.ctx :global(svg) {
		flex: none;
		color: var(--text-2);
	}
	/* Overlapping round thumbnails, each ringed in the chip's colour so the edges read. */
	.stack {
		display: inline-flex;
		flex: none;
		margin-left: calc(-1 * var(--s-1));
	}
	.stack > * {
		width: 22px;
		height: 22px;
		object-fit: cover;
		background: var(--surface-2);
		border: 2px solid var(--surface);
		border-radius: 999px;
	}
	.stack > * + * {
		margin-left: -8px;
	}
	.ctx.expanded .stack > * {
		border-color: var(--accent-soft);
	}
	.text {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	/* References switched on: green, so it shows at a glance that they go with the next message. */
	.text.on {
		color: var(--ok);
	}
	.ctx.expanded {
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	.ctx:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.ctx:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.section {
		display: grid;
		gap: var(--s-3);
		padding: var(--s-3);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
	}
</style>
