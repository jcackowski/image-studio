<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ContextMenu } from 'bits-ui';
	import { formatDateTime, formatUsd, plural } from '#lib/client/format.ts';
	import { isDamaged, thumbUrl } from '#lib/client/library-image.ts';
	import { nearTracker } from '#lib/client/near.svelte.ts';
	import { routes } from '#lib/client/routes.ts';
	import type { SessionCard } from '#lib/types.ts';

	/**
	 * A workspace's sessions as a grid of tiles or a list of rows; each opens its session and has a checkbox over its picture's
	 * corner: shown on hover or focus with a mouse, and on every one while selecting, when a click anywhere ticks it.
	 * Right-click, the menu key (Shift+F10) or a long press opens a session's menu.
	 */
	interface Props {
		cards: SessionCard[];
		layout?: 'grid' | 'list';
		/** Sessions with a task running, and what it is ("generating"). */
		working?: Map<string, string>;
		/** The ticked sessions' ids. */
		ticked?: ReadonlySet<string>;
		/** Whether a click on a tile ticks it instead of opening it. */
		selecting?: boolean;
		/** Ticks a session or lets it go; `range` when Shift was held. */
		ontick: (id: string, range: boolean) => void;
		disabled?: boolean;
		/** The items of a session's menu. */
		menu: Snippet<[SessionCard]>;
	}

	let { cards, layout = 'grid', working = new Map(), ticked = new Set(), selecting = false, ontick, disabled = false, menu }: Props = $props();

	const { near, whenNear } = nearTracker();
	const uid = $props.id();
	/** Whether Shift was held for the click that is changing a checkbox; the change event doesn't say. */
	let shift = false;

	function change(e: Event & { currentTarget: HTMLInputElement }, id: string) {
		ontick(id, shift);
		shift = false;
		// A range can leave the box as it was, where the browser has already turned it over.
		e.currentTarget.checked = ticked.has(id);
	}

	/** The session the menu is for: the last one pressed. Null between sessions, where the browser's own menu opens. */
	let menuFor = $state<string | null>(null);
	const menuCard = $derived(cards.find((card) => card.session.id === menuFor));
	let list = $state<HTMLElement>();
	/** Whether a finger is down on the list. */
	let touching = false;

	const aim = (e: Event) => (menuFor = (e.target as Element).closest<HTMLElement>('li[data-id]')?.dataset.id ?? null);

	function press(e: PointerEvent) {
		touching = e.pointerType !== 'mouse';
		aim(e);
	}

	/** Opened by a long press: lifting the finger is not also a tap on the session. */
	function opened(open: boolean) {
		if (!open || !touching) return;
		const swallow = (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
		};
		window.addEventListener('click', swallow, { capture: true, once: true });
		// The lift may send no click; the next press must not lose its own.
		window.addEventListener('pointerdown', () => window.removeEventListener('click', swallow, { capture: true }), { capture: true, once: true });
	}

	/** Focus goes back to the menu's session, so a dialog opened from the menu returns there too. */
	function refocus() {
		const li = [...(list?.children ?? [])].find((el) => (el as HTMLElement).dataset.id === menuFor);
		(li?.querySelector<HTMLElement>('a.item') ?? li?.querySelector('input'))?.focus();
	}

	const count = (n: number) => (n === 0 ? 'No images yet' : plural(n, 'image'));
</script>

{#snippet body(card: SessionCard)}
	{@const s = card.session}
	{@const cover = card.cover}
	{@const url = cover && near.has(s.id) ? thumbUrl(cover.files[0], cover.sha256[0]) : undefined}
	<span class="thumb" aria-hidden="true">
		{#if url}<img src={url} alt="" />{:else if cover && isDamaged(cover.files[0])}<span class="damaged">Damaged</span>{/if}
	</span>
	<span class="info">
		<span class="title">{s.title || 'Untitled session'}</span>
		<span class="row">
			<span>{count(card.images)}</span>
			{#if card.images}<span class="mono cost">{formatUsd(card.cost)}</span>{/if}
		</span>
		<span class="when">
			{#if working.has(s.id)}<span class="working">{working.get(s.id)}</span>{:else}Updated {formatDateTime(s.updatedAt)}{/if}
		</span>
	</span>
{/snippet}

<ContextMenu.Root onOpenChange={opened}>
	<ContextMenu.Trigger disabled={disabled || !menuFor}>
		{#snippet child({ props: { disabled: _disabled, tabindex: _tabindex, ...props } })}
			<ul
				{...props}
				class={layout}
				bind:this={list}
				onpointerdowncapture={press}
				onpointerupcapture={() => (touching = false)}
				onpointercancelcapture={() => (touching = false)}
				oncontextmenucapture={aim}
			>
				{#each cards as card (card.session.id)}
					{@const id = card.session.id}
					<li data-id={id} class={{ selecting }} {@attach whenNear(id)}>
						<label class="tick">
							<input
								type="checkbox"
								id="{uid}-{id}"
								aria-label="Select {card.session.title || 'Untitled session'}"
								checked={ticked.has(id)}
								{disabled}
								onclick={(e) => (shift = e.shiftKey)}
								onchange={(e) => change(e, id)}
							/>
						</label>
						{#if selecting}
							<label class={['item', 'pick', { picked: ticked.has(id), disabled }]} for="{uid}-{id}">{@render body(card)}</label>
						{:else}
							<a class="item" href={routes.session(id)} data-track="open_session">{@render body(card)}</a>
						{/if}
					</li>
				{/each}
			</ul>
		{/snippet}
	</ContextMenu.Trigger>
	<ContextMenu.Portal>
		<ContextMenu.Content
			class="menu-content"
			side="bottom"
			collisionPadding={8}
			aria-label="Actions for {menuCard?.session.title || 'Untitled session'}"
			onCloseAutoFocus={(e) => {
				e.preventDefault();
				if (!document.querySelector('dialog[open]')) refocus();
			}}
		>
			{#if menuCard}{@render menu(menuCard)}{/if}
		</ContextMenu.Content>
	</ContextMenu.Portal>
</ContextMenu.Root>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		position: relative;
		display: grid;
		min-width: 0;
	}
	.item {
		display: grid;
		gap: var(--s-2);
		align-content: start;
		min-width: 0;
		color: var(--text);
		text-decoration: none;
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	/* A long press opens the session's menu, not the browser's preview or a text selection. */
	@media (hover: none) {
		.item {
			-webkit-touch-callout: none;
			user-select: none;
		}
	}
	.item:hover {
		border-color: var(--accent);
	}
	.item:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: var(--s-4);
	}
	.grid .item {
		padding: var(--s-2);
	}

	.list {
		display: grid;
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		overflow: hidden;
	}
	.list li + li {
		border-top: 1px solid var(--grid);
	}
	.list .item {
		grid-template-columns: 4rem minmax(0, 1fr);
		gap: var(--s-4);
		align-items: center;
		padding: var(--s-2) var(--s-3);
		border: 0;
		border-radius: 0;
	}
	.list .item:hover {
		background: var(--surface-2);
	}
	.list .item:focus-visible {
		outline-offset: -2px;
	}
	@media (min-width: 60.01rem) {
		.list .info {
			grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1.4fr);
			align-items: baseline;
			gap: var(--s-4);
		}
		.list .row {
			justify-content: flex-start;
		}
	}

	/* Selecting: the whole tile ticks its checkbox. A Shift+click would otherwise select its text. */
	.pick {
		cursor: pointer;
		user-select: none;
	}
	.pick.picked,
	.list .picked:hover {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.pick.disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	/* Over the picture's corner, on a plate of its own so it shows on any image and moves nothing. */
	.tick {
		position: absolute;
		top: var(--s-3);
		left: var(--s-3);
		z-index: 1;
		display: none;
		place-items: center;
		width: var(--target-min);
		height: var(--target-min);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-thumb);
		cursor: pointer;
	}
	.list .tick {
		top: var(--s-1);
		left: var(--s-1);
	}
	.selecting .tick {
		display: grid;
	}
	@media (hover: hover) and (pointer: fine) {
		.tick {
			display: grid;
			opacity: 0;
		}
		li:hover .tick,
		li:focus-within .tick,
		.selecting .tick {
			opacity: 1;
		}
	}
	.tick input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--accent);
		cursor: inherit;
	}

	.thumb {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}
	.damaged {
		display: grid;
		place-items: center;
		height: 100%;
		font-size: var(--step--2);
		border: 1px dashed var(--danger);
		border-radius: var(--r-thumb);
	}
	.info {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.title {
		font-size: var(--step--1);
		font-weight: 600;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.row {
		display: flex;
		justify-content: space-between;
		gap: var(--s-3);
		font-size: var(--step--2);
		color: var(--text-2);
	}
	.cost {
		color: var(--text);
	}
	.when {
		font-size: var(--step--2);
		color: var(--text-2);
	}
	.working {
		color: var(--accent);
		font-weight: 600;
	}
</style>
