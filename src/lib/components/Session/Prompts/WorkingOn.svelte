<script lang="ts" module>
	/** The image the next message works on, or null for a new image (the first message, or a new shot). */
	export interface WorkingImage {
		seq: number;
		thumb: string | null;
		/** 'editing', 'marked edits', or 'restyling with <recipe>'. */
		mode: string;
	}

	/** An image in the Change list. */
	export interface WorkItem {
		uid: string;
		seq: number;
		parentSeq: number | null;
		thumb: string | null;
	}

	/** A group of the Change list: one shot, or every image when the session has one shot. */
	export interface WorkGroup {
		heading: string;
		/** Newest first. */
		items: WorkItem[];
	}

	export interface Props {
		working: WorkingImage | null;
		/** The session's images in groups, in the order listed. */
		groups: WorkGroup[];
		/** The uid of the working image, marked in the Change list. */
		current: string | null;
		disabled: boolean;
		/** The button that shows or hides the message box, at the end of the row. */
		toggle: Snippet;
		/** Makes an image the one the next message works on. */
		onwork: (uid: string) => void;
		/** Starts a new shot; the button shows only when this is given. */
		onnewshot?: () => void;
		/** The new image's shape, which opens its choice; shown in New shot's place while the row says New image. */
		shape?: Snippet;
		/** A CSS anchor name for the row, so a panel opened from it can sit above it, as wide as it. */
		anchor?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { DropdownMenu } from 'bits-ui';
	import Icon from '#lib/components/Icon.svelte';

	/**
	 * The message box's heading row: what the next message works on (its thumbnail, number and how it is changed:
	 * edited, marked edits or restyled; or a new image), which opens the Change list of the session's images; New shot,
	 * or for a new image its shape; then the Hide button. While the box is hidden, its collapsed bar (MessageBox) takes this row's place.
	 */
	let { working, groups, current, disabled, onwork, onnewshot, shape, anchor, toggle }: Props = $props();

	const hasItems = $derived(groups.some((g) => g.items.length > 0));

	const uid = $props.id();
</script>

<div class="head" role="group" aria-labelledby="{uid}-what" style:anchor-name={anchor}>
	<div class="row">
		{#if hasItems}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger class="what trigger" {disabled}>
					{@render state()}<Icon name="down" size={14} /><span class="visually-hidden">, change the working image</span>
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content class="work-menu" align="start" sideOffset={4}>
						{#each groups as group, g (g)}
							{#if g}<DropdownMenu.Separator class="work-menu-sep" />{/if}
							<DropdownMenu.RadioGroup value={group.items.some((i) => i.uid === current) ? (current ?? '') : ''} onValueChange={(v) => v && onwork(v)}>
								<DropdownMenu.GroupHeading class="work-menu-h">{group.heading}</DropdownMenu.GroupHeading>
								{#each group.items as item (item.uid)}
									<DropdownMenu.RadioItem class="work-menu-item" value={item.uid}>
										{#snippet children({ checked })}
											<span class={['work-menu-dot', { checked }]} aria-hidden="true"></span>
											<span class="work-menu-thumb">{#if item.thumb}<img src={item.thumb} alt="" />{/if}</span>
											<span class="work-menu-text">
												<span class="mono work-menu-seq">#{item.seq}</span>
												{#if item.parentSeq !== null}<span class="work-menu-from">from #{item.parentSeq}</span>{/if}
											</span>
											{#if checked}<span class="work-menu-tag">Working on</span>{/if}
										{/snippet}
									</DropdownMenu.RadioItem>
								{/each}
							</DropdownMenu.RadioGroup>
						{/each}
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		{:else}
			<p class="what">{@render state()}</p>
		{/if}
		{#if onnewshot}
			<span class="actions">
				<button class="btn small" type="button" {disabled} onclick={onnewshot}><Icon name="plus" size={14} />New<span class="shot-word"> shot</span></button>
			</span>
		{:else if !working && shape}
			<span class="actions">{@render shape()}</span>
		{/if}
		<span class="toggle">{@render toggle()}</span>
	</div>
</div>

{#snippet state()}
	{#if working}
		<span class="thumb">{#if working.thumb}<img src={working.thumb} alt="" />{/if}</span>
		<span class="name" id="{uid}-what"
			><span class="visually-hidden">Working on </span><span class="mono seq">#{working.seq}</span><span class="mode"><span aria-hidden="true">·</span> {working.mode}</span></span
		>
	{:else}
		<span class="thumb new"><Icon name="plus" size={14} /></span>
		<span class="name" id="{uid}-what">New image</span>
	{/if}
{/snippet}

<style>
	/* One row: what is worked on, Change and New shot, the show/hide button. */
	.head {
		container-type: inline-size;
		font-size: var(--step--1);
	}
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		grid-template-areas: 'what actions toggle';
		align-items: center;
		gap: var(--s-2);
	}
	p {
		margin: 0;
	}
	.row > :global(.what) {
		grid-area: what;
		display: flex;
		align-items: center;
		justify-self: start;
		gap: var(--s-2);
		min-width: 0;
		max-width: 100%;
		margin: 0;
	}
	/* The working image opens the Change list: a quiet button that shows its edge on hover and focus. */
	.row > :global(.trigger) {
		padding: 2px var(--s-2) 2px 2px;
		font: inherit;
		color: var(--text-2);
		background: none;
		border: 1px solid transparent;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.row > :global(.trigger:hover:not(:disabled)),
	.row > :global(.trigger[data-state='open']) {
		border-color: var(--control);
		background: var(--surface);
	}
	.row > :global(.trigger:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.row > :global(.trigger:disabled) {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.row > :global(.trigger svg) {
		flex: none;
	}
	.thumb {
		display: grid;
		place-items: center;
		flex: none;
		width: 32px;
		height: 32px;
		color: var(--text-2);
		background: var(--surface-2);
		border: 1px solid var(--grid);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.thumb.new {
		background: transparent;
		border: 1px dashed var(--control);
	}
	.name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		font-size: var(--step-0);
		font-weight: 600;
		color: var(--text);
		white-space: nowrap;
	}
	.mode {
		font-size: var(--step--1);
		font-weight: 400;
		color: var(--text-2);
		margin-left: var(--s-1);
	}
	/* Narrow phones: the mode would be cut short, so it is left to screen readers; the image's number stays. */
	@media (max-width: 25rem) {
		.mode {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
	}
	.actions {
		grid-area: actions;
		display: flex;
		gap: var(--s-2);
	}
	.actions :global(.btn) {
		min-height: 32px;
		gap: var(--s-1);
	}
	.toggle {
		grid-area: toggle;
		display: flex;
	}
	/* Narrow: New shot reads New, so the row stays one line; its name for screen readers is still New shot. */
	@container (max-width: 19rem) {
		.shot-word {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: pre;
		}
	}

	/* The Change list renders in a portal, so these rules are global. */
	:global(.work-menu) {
		z-index: 50;
		min-width: 14rem;
		max-width: calc(100vw - 2rem);
		max-height: min(24rem, var(--bits-dropdown-menu-content-available-height, 24rem));
		overflow-y: auto;
		padding: var(--s-1);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
		box-shadow: 0 12px 32px rgb(5 10 20 / 0.18);
	}
	:global(.work-menu-h) {
		padding: var(--s-1) var(--s-2) var(--s-2);
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text-2);
	}
	:global(.work-menu-sep) {
		height: 1px;
		margin: var(--s-1) 0;
		background: var(--grid);
	}
	:global(.work-menu-item) {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-height: 48px;
		padding: var(--s-1) var(--s-2);
		border-radius: 4px;
		cursor: pointer;
		user-select: none;
	}
	:global(.work-menu-item[data-highlighted]) {
		background: var(--accent-soft);
	}
	:global(.work-menu-item[data-highlighted]:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: -2px;
	}
	/* A ring, filled for the working image: the mark is its shape, not only its colour. */
	:global(.work-menu-dot) {
		flex: none;
		width: 14px;
		height: 14px;
		border: 1.5px solid var(--control);
		border-radius: 999px;
	}
	:global(.work-menu-dot.checked) {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 3px var(--surface);
		background: var(--accent);
	}
	:global(.work-menu-item[data-highlighted] .work-menu-dot.checked) {
		box-shadow: inset 0 0 0 3px var(--accent-soft);
	}
	:global(.work-menu-thumb) {
		flex: none;
		width: 40px;
		height: 40px;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	:global(.work-menu-thumb img) {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	:global(.work-menu-text) {
		display: grid;
		flex: 1 1 auto;
		min-width: 0;
	}
	:global(.work-menu-seq) {
		font-size: var(--step--1);
		font-weight: 600;
	}
	:global(.work-menu-from) {
		font-size: var(--step--2);
		color: var(--text-2);
	}
	:global(.work-menu-tag) {
		flex: none;
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--accent);
	}
	:global(.work-menu-item[data-highlighted] .work-menu-tag) {
		color: var(--text);
	}
</style>
