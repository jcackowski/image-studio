<script lang="ts" module>
	/** The image the next message works on, or null for a new image (the first message, or a new shot). */
	export interface WorkingImage {
		seq: number;
		thumb: string | null;
		mode: 'editing' | 'redrawing';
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
		/** Kept aspects and where each comes from: `#4` for the image, or a recipe's name. */
		keep: { label: string; source: string }[];
		/** References that will be sent, in send order, with their "Image N" number. */
		refs: { badge: number; label: string }[];
		/** References left out because they are past the model's limit. */
		dropped: { label: string }[];
		disabled: boolean;
		/** Makes an image the one the next message works on. */
		onwork: (uid: string) => void;
		/** Starts a new shot; the button shows only when this is given. */
		onnewshot?: () => void;
	}
</script>

<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import Icon from '#lib/components/Icon.svelte';

	/**
	 * The top of the message box: what the next message works on, Change to pick another image, and New shot;
	 * then what is kept and which references go with it, in brief.
	 */
	let { working, groups, current, keep, refs, dropped, disabled, onwork, onnewshot }: Props = $props();

	const hasItems = $derived(groups.some((g) => g.items.length > 0));

	const uid = $props.id();

	/** Kept aspects grouped by source, in the order the sources first appear: "Subject · Lighting (#4)". */
	const keepGroups = $derived.by(() => {
		const groups: { source: string; labels: string[] }[] = [];
		for (const k of keep) {
			const g = groups.find((x) => x.source === k.source);
			if (g) g.labels.push(k.label);
			else groups.push({ source: k.source, labels: [k.label] });
		}
		return groups;
	});
</script>

<div class="working" role="group" aria-labelledby="{uid}-h">
	<div class="top">
		<p class="what" id="{uid}-what">
			<span class="lead" id="{uid}-h">Working on</span>
			{#if working}
				<span class="thumb">{#if working.thumb}<img src={working.thumb} alt="" />{/if}</span>
				<span class="name"><span class="mono seq">#{working.seq}</span><span class="mode"><span aria-hidden="true">·</span> {working.mode}</span></span>
			{:else}
				<span class="thumb new"><Icon name="plus" size={14} /></span>
				<span class="name">New image</span>
			{/if}
		</p>
		{#if hasItems || onnewshot}
			<span class="actions">
				{#if hasItems}
					<DropdownMenu.Root>
						<DropdownMenu.Trigger class="btn small" {disabled} aria-describedby="{uid}-what">
							Change<span class="visually-hidden"> working image</span><Icon name="down" size={14} />
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal>
							<DropdownMenu.Content class="work-menu" align="end" sideOffset={4}>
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
				{/if}
				{#if onnewshot}
					<button class="btn small" type="button" {disabled} onclick={onnewshot}><Icon name="plus" size={14} />New shot</button>
				{/if}
			</span>
		{/if}
	</div>

	{#if keep.length || working}
		<p class="line">
			<span class="key">Keep</span>
			{#if keep.length}
				{#each keepGroups as g (g.source)}
					<span class="group">{#each g.labels as label, i (i)}{#if i}<span class="sep" aria-hidden="true"> · </span>{/if}<span>{label}</span>{/each}
						<span class="source">({g.source})</span></span>
				{/each}
			{:else}
				<span class="none">Nothing kept</span>
			{/if}
		</p>
	{/if}

	{#if refs.length}
		<p class="line">
			<span class="key">References</span>
			{#each refs as r (r.badge)}
				<span class="ref"><span class="badge">Image {r.badge}</span> <span class="label" title={r.label}>{r.label}</span></span>
			{/each}
		</p>
	{/if}

	{#if dropped.length}
		<p class="line">
			<span class="key">Not sent</span>
			{#each dropped as d, i (i)}
				<span class="ref"><span class="label gone" title={d.label}>{d.label}</span></span>
			{/each}
			<span class="none">over the model's limit</span>
		</p>
	{/if}
</div>

<style>
	.working {
		display: grid;
		gap: var(--s-1);
		min-width: 0;
		font-size: var(--step--1);
	}
	p {
		margin: 0;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-3);
		margin-bottom: var(--s-1);
	}
	.what {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-width: 0;
	}
	.lead {
		flex: none;
		font-weight: 600;
		color: var(--text-2);
	}
	.thumb {
		display: grid;
		place-items: center;
		flex: none;
		width: 36px;
		height: 36px;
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
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
		margin-left: auto;
	}
	.actions :global(.btn) {
		min-height: 32px;
		gap: var(--s-1);
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px var(--s-2);
		min-width: 0;
		color: var(--text);
		line-height: 1.4;
	}
	.key {
		font-weight: 600;
		color: var(--text-2);
	}
	.group {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.sep,
	.source,
	.none {
		color: var(--text-2);
	}
	.ref {
		display: inline-flex;
		align-items: baseline;
		gap: var(--s-1);
		min-width: 0;
		max-width: 100%;
	}
	.badge {
		flex: none;
		padding: 0 var(--s-1);
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text-2);
		border: 1px solid var(--grid);
		border-radius: var(--r-thumb);
	}
	/* Long labels are cut short on screen; the full label stays in the text for screen readers and in the tooltip. */
	.label {
		display: inline-block;
		min-width: 0;
		max-width: 16ch;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		vertical-align: bottom;
	}
	.gone {
		color: var(--text-2);
		text-decoration: line-through;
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
