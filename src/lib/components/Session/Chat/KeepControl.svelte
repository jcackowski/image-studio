<script lang="ts" module>
	import type { Aspect, KeepEntry, KeepSource, SessionRecipe } from '#lib/types.ts';

	export interface Props {
		/** The session's Keep list. */
		keep: KeepEntry[];
		/** The image the next message works on, or null before the first image and for a new shot. */
		working: { seq: number } | null;
		recipes: SessionRecipe[];
		disabled: boolean;
		/** Keeps an aspect from the working image, or stops keeping it (an aspect no recipe offers). */
		ontoggle: (aspect: Aspect) => void;
		/** Sets an aspect's source; null turns it off. */
		onset: (aspect: Aspect, source: KeepSource | null) => void;
		/** Stops keeping an aspect from one source, for subject from several recipes. */
		onremove: (aspect: Aspect, source: KeepSource) => void;
	}
</script>

<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import { ASPECT_INFO } from '#lib/config.ts';
	import { fromImage } from '#lib/keep.ts';
	import { keepsLayout } from '#lib/prompt.ts';
	import { ASPECTS } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { getPortal } from '#lib/client/portal.ts';

	/**
	 * What the next image keeps, one chip per aspect. An aspect that only the image can keep is a pin toggle, as it
	 * always was; an aspect a recipe that is on also covers opens a menu of its sources (this image, each recipe,
	 * off). Subject can be kept from several recipes at once, one per character.
	 */
	let { keep, working, recipes, disabled, ontoggle, onset, onremove }: Props = $props();

	const uid = $props.id();
	const portal = getPortal();
	const IMAGE: KeepSource = { kind: 'image' };

	const pins = $derived(fromImage(keep));
	/** True when a recipe keeps at least one aspect. */
	const recipeKeeps = $derived(keep.some((e) => e.from.kind === 'recipe'));
	const rows = $derived(
		ASPECTS.map((aspect) => {
			const offered = recipes.filter((r) => r.always.some((l) => l.aspect === aspect && l.detail.trim() !== ''));
			const sources = keep.filter((e) => e.aspect === aspect).map((e) => e.from);
			return { aspect, offered, sources, multi: aspect === 'subject' && offered.length > 1 };
		}).filter((r) => working || r.offered.length > 0)
	);
	const withRecipes = $derived(rows.some((r) => r.offered.length > 0));

	function sourceName(s: KeepSource): string {
		if (s.kind === 'image') return working ? `#${working.seq}` : 'the image';
		return recipes.find((r) => r.id === s.id)?.name ?? 'a recipe';
	}

	const keyOf = (s: KeepSource | undefined) => (!s ? 'off' : s.kind === 'image' ? 'image' : `recipe:${s.id}`);

	function pick(aspect: Aspect, value: string) {
		if (value === 'off') onset(aspect, null);
		else if (value === 'image') onset(aspect, IMAGE);
		else if (value.startsWith('recipe:')) onset(aspect, { kind: 'recipe', id: value.slice('recipe:'.length) });
	}

	function check(aspect: Aspect, source: KeepSource, on: boolean) {
		if (on) onset(aspect, source);
		else onremove(aspect, source);
	}
</script>

{#if rows.length}
	<div class="keep" role="group" aria-labelledby="{uid}-h" aria-describedby="{uid}-mode">
		<!-- In a panel (a sheet on phones) the panel's title says it already; screen readers still get the group's name. -->
		<span class={['keep-h', { 'visually-hidden': portal }]} id="{uid}-h">{withRecipes || !working ? 'Keep for the next image' : `Keep from #${working.seq}`}</span>
		<span class="chip-list">
			{#each rows as row (row.aspect)}
				{@const info = ASPECT_INFO[row.aspect]}
				{#if row.offered.length === 0}
					<!-- Only the image can keep it: a pin, pressed while kept. -->
					<button class="chip" type="button" aria-pressed={pins.includes(row.aspect)} title={info.hint} {disabled} onclick={() => ontoggle(row.aspect)}>
						{#if pins.includes(row.aspect)}<Icon name="pin" size={14} />{/if}{info.label}
					</button>
				{:else}
					{@const kept = row.sources.length > 0}
					<DropdownMenu.Root>
						<DropdownMenu.Trigger class={['chip', 'source-chip', { kept }]} {disabled} title={info.hint}>
							{#if kept}<Icon name="pin" size={14} />{/if}<span>{info.label}:</span>
							<span class="source">{kept ? row.sources.map(sourceName).join(' + ') : 'off'}</span>
							<span class="visually-hidden">, change where it is kept from</span>
							<Icon name="down" size={14} />
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal to={portal?.el ?? 'body'}>
							<DropdownMenu.Content class="keep-menu" align="start" sideOffset={4}>
								{#if row.multi}
									<DropdownMenu.Group>
										<DropdownMenu.GroupHeading class="keep-menu-h">Keep {info.label.toLowerCase()} from</DropdownMenu.GroupHeading>
										{#if working}
											<DropdownMenu.CheckboxItem class="keep-menu-item" checked={row.sources.some((s) => s.kind === 'image')} onCheckedChange={(on) => check(row.aspect, IMAGE, on)}>
												{#snippet children({ checked })}
													<span class={['keep-menu-mark', 'box', { checked }]} aria-hidden="true"></span>
													<span class="keep-menu-text"><span>This image <span class="mono">#{working.seq}</span></span><span class="keep-menu-meta">instead of the recipes</span></span>
												{/snippet}
											</DropdownMenu.CheckboxItem>
										{/if}
										{#each row.offered as r (r.id)}
											<DropdownMenu.CheckboxItem
												class="keep-menu-item"
												checked={row.sources.some((s) => s.kind === 'recipe' && s.id === r.id)}
												onCheckedChange={(on) => check(row.aspect, { kind: 'recipe', id: r.id }, on)}
											>
												{#snippet children({ checked })}
													<span class={['keep-menu-mark', 'box', { checked }]} aria-hidden="true"></span>
													<span class="keep-menu-text"><span>{r.name}</span><span class="keep-menu-meta">recipe, v{r.version}</span></span>
												{/snippet}
											</DropdownMenu.CheckboxItem>
										{/each}
										<DropdownMenu.Item class="keep-menu-item" onSelect={() => onset(row.aspect, null)}>
											<span class="keep-menu-mark none" aria-hidden="true"></span>
											<span class="keep-menu-text">Off</span>
										</DropdownMenu.Item>
									</DropdownMenu.Group>
								{:else}
									<DropdownMenu.RadioGroup value={keyOf(row.sources[0])} onValueChange={(v) => pick(row.aspect, v)}>
										<DropdownMenu.GroupHeading class="keep-menu-h">Keep {info.label.toLowerCase()} from</DropdownMenu.GroupHeading>
										{#each row.offered as r (r.id)}
											<DropdownMenu.RadioItem class="keep-menu-item" value="recipe:{r.id}">
												{#snippet children({ checked })}
													<span class={['keep-menu-mark', { checked }]} aria-hidden="true"></span>
													<span class="keep-menu-text"><span>{r.name}</span><span class="keep-menu-meta">recipe, v{r.version}</span></span>
												{/snippet}
											</DropdownMenu.RadioItem>
										{/each}
										{#if working}
											<DropdownMenu.RadioItem class="keep-menu-item" value="image">
												{#snippet children({ checked })}
													<span class={['keep-menu-mark', { checked }]} aria-hidden="true"></span>
													<span class="keep-menu-text"><span>This image <span class="mono">#{working.seq}</span></span></span>
												{/snippet}
											</DropdownMenu.RadioItem>
										{/if}
										<DropdownMenu.RadioItem class="keep-menu-item" value="off">
											{#snippet children({ checked })}
												<span class={['keep-menu-mark', { checked }]} aria-hidden="true"></span>
												<span class="keep-menu-text">Off</span>
											{/snippet}
										</DropdownMenu.RadioItem>
									</DropdownMenu.RadioGroup>
								{/if}
							</DropdownMenu.Content>
						</DropdownMenu.Portal>
					</DropdownMenu.Root>
				{/if}
			{/each}
		</span>
		<span class="hint" id="{uid}-mode">
			{#if !working}
				No image to keep from yet, so only recipes can keep aspects. Their lines go with the message.
			{:else if keepsLayout(pins)}
				Composition, camera and setting are pinned, so #{working.seq} is edited in place.
			{:else if pins.length}
				A new picture that keeps the pinned parts; everything else follows your message.
			{:else if recipeKeeps}
				Nothing pinned from #{working.seq}, so it is only a loose reference; the recipe lines still go with the message.
			{:else}
				Nothing pinned: #{working.seq} is only a loose reference.
			{/if}
		</span>
	</div>
{/if}

<style>
	.keep {
		display: grid;
		gap: var(--s-1);
		min-width: 0;
	}
	.keep-h {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.chip-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	.chip-list :global(.chip) {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 28px;
		max-width: 100%;
		padding: 0 var(--s-2);
		font: 500 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text-2);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 999px;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	/* Kept is light blue, so Send stays the message box's only solid accent. */
	.chip-list :global(.chip[aria-pressed='true']),
	.chip-list :global(.source-chip.kept) {
		color: var(--text);
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	.chip-list :global(.source-chip .source) {
		font-weight: 600;
	}
	.chip-list :global(.chip:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.chip-list :global(.chip:disabled) {
		cursor: not-allowed;
		opacity: 0.6;
	}

	/* The sources menu renders in a portal, so these rules are global. */
	:global(.keep-menu) {
		z-index: 50;
		min-width: 13rem;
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
	:global(.keep-menu-h) {
		padding: var(--s-1) var(--s-2) var(--s-2);
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text-2);
	}
	:global(.keep-menu-item) {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-height: 40px;
		padding: var(--s-1) var(--s-2);
		font-size: var(--step--1);
		border-radius: 4px;
		cursor: pointer;
		user-select: none;
	}
	:global(.keep-menu-item[data-highlighted]) {
		background: var(--accent-soft);
	}
	:global(.keep-menu-item[data-highlighted]:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: -2px;
	}
	/* A ring for one source, a box where several can be ticked; filled when chosen, so the mark is its shape, not only its colour. */
	:global(.keep-menu-mark) {
		flex: none;
		width: 14px;
		height: 14px;
		border: 1.5px solid var(--control);
		border-radius: 999px;
	}
	:global(.keep-menu-mark.box) {
		border-radius: 3px;
	}
	:global(.keep-menu-mark.none) {
		border-color: transparent;
	}
	:global(.keep-menu-mark.checked) {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 3px var(--surface);
		background: var(--accent);
	}
	:global(.keep-menu-item[data-highlighted] .keep-menu-mark.checked) {
		box-shadow: inset 0 0 0 3px var(--accent-soft);
	}
	:global(.keep-menu-text) {
		display: grid;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	:global(.keep-menu-meta) {
		font-size: var(--step--2);
		color: var(--text-2);
	}
</style>
