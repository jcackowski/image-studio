<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { SvelteSet } from 'svelte/reactivity';
	import { ContextMenu, DropdownMenu } from 'bits-ui';
	import { plural } from '#lib/client/format.ts';
	import { routes } from '#lib/client/routes.ts';
	import { rangeTo } from '#lib/client/select-range.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import NameDialog from '#lib/components/NameDialog.svelte';
	import MoveDialog from '#lib/components/MoveDialog.svelte';
	import LayoutToggle from '#lib/components/LayoutToggle.svelte';
	import WorkspaceActions from '#lib/components/WorkspaceActions.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { renameCard, startFromRecipe } from '#lib/components/Session/session-actions.ts';
	import RecipePickDialog from './RecipePickDialog.svelte';
	import SessionCollection from './SessionCollection.svelte';
	import { MAX_TITLE_LENGTH } from '#lib/session-changes.ts';
	import type { SessionCard, Workspace } from '#lib/types.ts';

	/** The current workspace's sessions, most recently changed first, with New session and New session from recipe. Ticking some brings up the buttons that move or delete them; each has a menu of its own. */
	const studio = getStudio();

	let pickingRecipe = $state(false);
	const isDefault = $derived(studio.workspace === 'default');

	/**
	 * The sessions ticked, for this workspace only, and the last one clicked, where a Shift+click range starts. `mode`
	 * keeps selecting on with none ticked, for touch, where the checkboxes otherwise don't show.
	 */
	let selection = $state.raw<{ workspace: string; ids: SvelteSet<string>; mode: boolean; last: string | null } | null>(null);
	const here = $derived(selection?.workspace === studio.workspace ? selection : null);
	const picked = $derived(studio.cards.filter((card) => here?.ids.has(card.session.id)));
	const selecting = $derived(studio.cards.length > 0 && (picked.length > 0 || !!here?.mode));
	/** The sessions an open dialog moves or deletes, and the one it renames. */
	let moving = $state.raw<SessionCard[] | null>(null);
	let deleting = $state.raw<SessionCard[] | null>(null);
	let renaming = $state.raw<SessionCard | null>(null);
	let panel = $state<HTMLElement>();
	/** New session and its arrow, whose menu lines up with both. */
	let start = $state<HTMLElement>();

	/** Ticks these sessions, replacing any ticked before. */
	function select(ids: Iterable<string>, mode: boolean) {
		selection = { workspace: studio.workspace, ids: new SvelteSet(ids), mode, last: null };
	}

	/** Ends selecting. When focus was on a button that goes with it, it moves to a session. */
	async function stopSelecting() {
		selection = null;
		await tick();
		if (document.activeElement === document.body) panel?.querySelector<HTMLElement>('a.item')?.focus();
	}

	/** Ticks a session or lets it go. With Shift, every one from the last clicked to it becomes as that one is. */
	function toggle(id: string, range: boolean) {
		if (!here) select([], false);
		const s = here!;
		const from = range && s.last !== null && picked.length ? s.last : null;
		const ids = from ? rangeTo(studio.cards.map((card) => card.session.id), from, id) : [id];
		const on = from ? s.ids.has(from) : !s.ids.has(id);
		for (const x of ids) {
			if (on) s.ids.add(x);
			else s.ids.delete(x);
		}
		s.last = id;
	}

	/** After moving or deleting ticked sessions, those that couldn't go stay ticked. One acted on by itself leaves the ticks alone. */
	function settle(cards: SessionCard[], stayed: string[]) {
		if (!cards.some((card) => here?.ids.has(card.session.id))) return;
		if (stayed.length) select(stayed, false);
		else selection = null;
	}

	const nameOf = (cards: SessionCard[]) => (cards.length === 1 ? `"${cards[0].session.title || 'Untitled session'}"` : plural(cards.length, 'session'));
	const selectAll = () => select(studio.cards.map((card) => card.session.id), true);

	/** Escape ends selecting, unless it is closing a dialog or menu. */
	function onkeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !selecting || studio.libBusy || e.defaultPrevented) return;
		if (document.querySelector('dialog[open], [role="menu"]')) return;
		void stopSelecting();
	}
</script>

<svelte:window {onkeydown} />

<View heading="Library" crumb="text" description={studio.currentWorkspace.description}>
	{#snippet actions()}
		<WorkspaceActions
			name={studio.currentWorkspace.name}
			{isDefault}
			disabled={studio.libBusy}
			ondetails={() => (studio.wsDialog = 'details')}
			ondelete={() => studio.askDeleteWorkspace()}
		/>
	{/snippet}
	{#snippet phoneHead()}
		<Tip text="Menu"><button class="bar-button" type="button" data-track="menu" onclick={() => studio.openMenu()}><Icon name="menu" /><span class="visually-hidden">Menu</span></button></Tip>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger class="bar-title" disabled={studio.libBusy}>
				<span class="bar-title-text">{studio.currentWorkspace.name}</span><Icon name="down" size={16} /><span class="visually-hidden">, workspace actions</span>
			</DropdownMenu.Trigger>
			<DropdownMenu.Portal>
				<DropdownMenu.Content class="menu-content" align="start" sideOffset={4} collisionPadding={8}>
					<DropdownMenu.Item class="menu-item" onSelect={() => (studio.wsDialog = 'details')}><Icon name="edit" size={16} /><span class="menu-name">Workspace details</span></DropdownMenu.Item>
					{#if studio.cards.length}<DropdownMenu.Item class="menu-item" onSelect={() => select([], true)}><Icon name="checked" size={16} /><span class="menu-name">Select sessions</span></DropdownMenu.Item>{/if}
					<!-- Default stays selectable so the reason is read, and choosing it says so again. -->
					<DropdownMenu.Item class={isDefault ? 'menu-item unavailable' : 'menu-item'} aria-disabled={isDefault ? 'true' : undefined} onSelect={() => studio.askDeleteWorkspace()}>
						<Icon name="trash" size={16} />
						<span class="menu-name">Delete workspace</span>
						{#if isDefault}<span class="menu-meta">Unavailable: there must always be one workspace</span>{/if}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Portal>
		</DropdownMenu.Root>
	{/snippet}
	<section class="panel" aria-label="Sessions" bind:this={panel}>
		<div class="panel-head">
			<span class={['split', 'start', { selecting }]} bind:this={start}>
				<a class="btn primary split-main" href={routes.newSession} data-track="new_session"><Icon name="plus" size={16} />New session</a>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger disabled={studio.libBusy}>
						{#snippet child({ props })}
							<Tip text="Other ways to start"><button {...props} class="btn primary split-toggle" data-track="new_session_options" aria-label="Other ways to start a session"><Icon name="down" size={16} /></button></Tip>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<DropdownMenu.Content class="menu-content" customAnchor={start} align="start" sideOffset={4} collisionPadding={8}>
							<DropdownMenu.Item class="menu-item" data-track="new_session_recipe" onSelect={() => (pickingRecipe = true)}><Icon name="recipe" size={16} /><span class="menu-name">New session from recipe…</span></DropdownMenu.Item>
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
			</span>
			{#if selecting}
				<span class="row side" role="group" aria-label="Ticked sessions">
					<span class="count" role="status">{picked.length} selected</span>
					<IconButton icon="move" label="Move to…" track="move_sessions" disabled={studio.libBusy || !picked.length} onclick={() => (moving = picked)} />
					<IconButton icon="trash" label="Delete…" track="delete_sessions" tone="delete" disabled={studio.libBusy || !picked.length} onclick={() => (deleting = picked)} />
					<IconButton icon="checklist" label="Select all" disabled={studio.libBusy} onclick={selectAll} />
					<IconButton icon="check" label="Done selecting" disabled={studio.libBusy} onclick={stopSelecting} />
				</span>
			{:else if studio.cards.length}
				<span class="row side">
					<!-- Only for touch on wide screens: a mouse and the keyboard have the checkboxes, and phones the title's menu. -->
					<button class="btn touch-select" type="button" data-track="select_sessions" disabled={studio.libBusy} onclick={() => select([], true)}>Select</button>
					<LayoutToggle name="library-layout" value={studio.libraryLayout} onchange={(v) => studio.setLayout('library', v)} />
				</span>
			{/if}
		</div>
		{#if studio.cards.length}
			<p class="hint">
				{plural(studio.cards.length, 'session')}, most recently changed first.
				{#if selecting}Tick the ones to move or delete.{:else}Open one to keep working on its image<span class="mouse-hint">, or tick some to move or delete them</span>.{/if}
			</p>
			<SessionCollection cards={studio.cards} layout={studio.libraryLayout} working={studio.workingSessions} ticked={here?.ids} {selecting} ontick={toggle} disabled={studio.libBusy} {menu} />
		{:else if !studio.libBusy}
			<div class="empty-library">
				<p><strong>No sessions in {studio.currentWorkspace.name} yet.</strong></p>
				<p class="hint">A session is one image you work on: describe it, then refine it message by message. Start one with New session.</p>
			</div>
		{/if}
	</section>
</View>

{#snippet item(icon: 'arrow' | 'external' | 'edit' | 'move' | 'checked' | 'checklist' | 'check' | 'trash', name: string, onSelect: () => void, track?: string)}
	<ContextMenu.Item class={['menu-item', { 'menu-danger': icon === 'trash' }]} data-track={track} {onSelect}><Icon name={icon} size={16} /><span class="menu-name">{name}</span></ContextMenu.Item>
{/snippet}

{#snippet menu(card: SessionCard)}
	{@const id = card.session.id}
	{#if picked.length > 1 && here?.ids.has(id)}
		{@render item('move', `Move ${plural(picked.length, 'session')} to…`, () => (moving = picked), 'move_sessions')}
		{@render item('checklist', 'Select all', selectAll)}
		{@render item('check', 'Done selecting', stopSelecting)}
		<ContextMenu.Separator class="menu-sep" />
		{@render item('trash', `Delete ${plural(picked.length, 'session')}…`, () => (deleting = picked), 'delete_sessions')}
	{:else}
		{@render item('arrow', 'Open', () => goto(routes.session(id)), 'open_session')}
		{@render item('external', 'Open in new tab', () => window.open(routes.session(id), '_blank', 'noopener'), 'open_session_tab')}
		{@render item('edit', 'Rename…', () => (renaming = card), 'rename_session')}
		{@render item('move', 'Move to…', () => (moving = [card]), 'move_session')}
		{#if !here?.ids.has(id)}{@render item('checked', 'Select', () => toggle(id, false))}{/if}
		<ContextMenu.Separator class="menu-sep" />
		{@render item('trash', 'Delete…', () => (deleting = [card]), 'delete_session')}
	{/if}
{/snippet}

{#if renaming}
	{@const card = renaming}
	<NameDialog
		heading="Rename session"
		hint={`Up to ${MAX_TITLE_LENGTH} characters. New images are named after it.`}
		maxLength={MAX_TITLE_LENGTH}
		initial={card.session.title}
		onsave={(title) => renameCard(studio, card, title)}
		onclose={() => (renaming = null)}
	/>
{/if}

{#if deleting}
	{@const cards = deleting}
	{@const images = plural(cards.reduce((n, card) => n + card.images, 0), 'image')}
	<ConfirmDialog
		title={cards.length === 1 ? `Delete session ${nameOf(cards)}?` : `Delete ${nameOf(cards)}?`}
		message={cards.length === 1
			? `The session and its ${images} move to the trash. You can restore them together from Trash.`
			: `The sessions and their ${images} move to the trash. You can restore each session with its images from Trash.`}
		confirmLabel={cards.length === 1 ? 'Delete session' : `Delete ${nameOf(cards)}`}
		onconfirm={async () => settle(cards, await studio.trashSessions(cards))}
		onclose={() => (deleting = null)}
	/>
{/if}

{#if moving}
	{@const cards = moving}
	<MoveDialog
		what={nameOf(cards)}
		workspaces={studio.workspaces.filter((w) => w.id !== studio.workspace)}
		oncreate={(name) => studio.addWorkspace(name)}
		onmove={async (to: Workspace) => settle(cards, await studio.moveSessions(cards, to))}
		onclose={() => (moving = null)}
	/>
{/if}

{#if pickingRecipe}
	<RecipePickDialog recipes={studio.recipes} workspaceName={studio.currentWorkspace.name} onpick={(r) => startFromRecipe(studio, r)} onclose={() => (pickingRecipe = false)} />
{/if}

<style>
	:global(.menu-item.unavailable .menu-name) {
		color: var(--text-2);
	}
	/* As tall with the layout switch as with the selection's buttons, so ticking a session moves nothing. */
	.side {
		min-height: var(--target-main);
	}
	/*
	 * Where New session and the layout switch fit on one row but New session and the selection's buttons don't (most
	 * phones), those buttons take the whole row, so ticking still moves nothing. Narrower, both have two rows.
	 */
	.panel {
		container-type: inline-size;
	}
	@container (min-width: 20.4rem) and (max-width: 28rem) {
		.start.selecting {
			display: none;
		}
	}
	.touch-select,
	.mouse-hint {
		display: none;
	}
	@media (hover: hover) and (pointer: fine) {
		.mouse-hint {
			display: inline;
		}
	}
	@media (min-width: 50.01rem) and (not ((hover: hover) and (pointer: fine))) {
		.touch-select {
			display: inline-flex;
		}
	}
	.count {
		font-variant-numeric: tabular-nums;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.empty-library {
		display: grid;
		gap: var(--s-2);
		padding: var(--s-5);
		border: 1px dashed var(--control);
		border-radius: 8px;
	}
	.empty-library p {
		margin: 0;
		max-width: 60ch;
	}
</style>
