<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { DropdownMenu } from 'bits-ui';
	import { routes } from '#lib/client/routes.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import Popup, { closePopup, openPopup } from '#lib/components/Popup.svelte';
	import { plural } from '#lib/client/format.ts';
	import { isImageFile } from '#lib/client/images.ts';
	import { Clock } from '#lib/client/clock.svelte.ts';
	import { MAX_TITLE_LENGTH } from '#lib/data/sessions.ts';
	import { MAX_NAME_LENGTH } from '#lib/data/workspaces.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import HeadButton from '#lib/components/HeadButton.svelte';
	import MoveDialog from '#lib/components/MoveDialog.svelte';
	import NameDialog from '#lib/components/NameDialog.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import Prompts from './Prompts/index.ts';
	import HeldPanel from './HeldPanel.svelte';
	import FallbackDialog from './FallbackDialog.svelte';
	import MarkDialog from './MarkDialog/index.ts';
	import { spendOf } from '#lib/client/session-spend.svelte.ts';
	import SaveRecipeDialog from './SaveRecipeDialog/index.ts';
	import References from './References.svelte';
	import SessionPickDialog from './SessionPickDialog.svelte';
	import SessionStage from './SessionStage.svelte';
	import UnsavedPanel from './UnsavedPanel.svelte';
	import { libUrl, thumbUrl } from '#lib/client/library-image.ts';
	import { resultAlt } from '#lib/prompt.ts';
	import * as act from './session-actions.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import type { ChatMessageEntry, SessionItem } from '#lib/types.ts';

	/**
	 * One session: its current image, its outputs and references, and its prompts in the rail. On phones the image fills the
	 * screen under a bar of its own (back, the title's menu, the main menu), with the message box docked below it and a
	 * bar of Outputs, References and Prompts, each opening a sheet over the image.
	 */
	interface Props {
		/** The session's id, or null for a new one. */
		id: string | null;
	}

	let { id }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();
	const phone = new MediaQuery('max-width: 50rem');
	const sheet = (name: 'outputs' | 'refs' | 'prompts') => `${uid}-${name}`;
	/** Closes a phone sheet, when one is open. */
	const closeSheet = (name: 'outputs' | 'refs' | 'prompts') => closePopup(sheet(name));

	// The address names the session; opening it loads its file (or reuses its open copy) once the studio is ready.
	// An effect because it follows the URL, which changes without this component remounting (a new session getting
	// its own address, or moving between sessions), and the load is asynchronous. It only depends on `id` and `ready`.
	$effect(() => {
		const want = id;
		if (!studio.ready) return;
		untrack(async () => {
			const c = await studio.openSession(want);
			if (c) await act.refreshPreview(studio, c);
		});
	});
	onDestroy(() => studio.closeSession());

	const c = $derived(studio.cur);
	/** The image the next message works on. */
	const current = $derived(c ? studio.workingItem(c) : null);
	/**
	 * The image being viewed on the stage instead of the working one, in this visit. It lapses when the session
	 * changes or the working image does (a new image, Work on), so the stage then shows the working image again.
	 */
	let view = $state<{ c: Composer; uid: string; working: string | null } | null>(null);
	/** The image on the stage. */
	const shown = $derived.by(() => {
		if (!c) return null;
		if (view && view.c === c && view.working === (current?.uid ?? null)) return c.items.find((i) => i.uid === view?.uid) ?? current;
		return current;
	});
	/** The shots the user opened or closed in Outputs, by shot id, in this visit; it lapses when the session changes. */
	let shotPicks = $state<{ c: Composer; open: Record<string, boolean> } | null>(null);
	const shotChoices = $derived(shotPicks && shotPicks.c === c ? shotPicks.open : {});
	const maxRefs = $derived(c ? studio.maxRefs(c.session.target) : 0);
	/** What the next message sends, for the "Image N" badges on the board. */
	const next = $derived(c ? studio.messagePlan(c) : null);
	const badges = $derived(Object.fromEntries((next?.sent ?? []).filter((r) => r.source === 'board').map((r) => [r.id, r.badge])));
	// Seconds elapsed while the session's task runs, for the progress indicators. The clock only ticks while a task has started.
	const clock = new Clock();
	const elapsed = $derived(c?.startedAt == null ? 0 : Math.max(0, Math.floor((clock.now - c.startedAt) / 1000)));

	/** The open dialogs. */
	let renaming = $state(false);
	let savingRecipe = $state(false);
	let moving = $state(false);
	/** The board reference being renamed, by its place on the board. */
	let renamingRef = $state<number | null>(null);

	let trashAsk = $state<{ kind: 'session' } | { kind: 'image'; item: SessionItem } | null>(null);
	let pickFor = $state<SessionItem | null>(null);

	function onPaste(e: ClipboardEvent) {
		if (!c || c.cleaning) return;
		const files = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
		if (files.length === 0) return;
		e.preventDefault();
		act.addFiles(studio, c, files, { autoName: true });
	}

	async function useElsewhere(item: SessionItem) {
		await studio.reloadCards();
		pickFor = item;
	}

	/**
	 * Shows an image on the stage (null: the working image again) and moves focus there, so the arrow keys step on
	 * from it. On phones the sheet it was chosen in closes, so the stage is in view.
	 */
	async function viewImage(item: SessionItem | null) {
		if (!c) return;
		view = item && item.uid !== current?.uid ? { c, uid: item.uid, working: current?.uid ?? null } : null;
		if (phone.current) {
			closeSheet('outputs');
			closeSheet('prompts');
		}
		await tick();
		const el = document.querySelector<HTMLElement>('[data-stage]');
		el?.scrollIntoView({ block: 'nearest' });
		el?.focus({ preventScroll: true });
	}

	function pickShot(shot: string, open: boolean) {
		if (c) shotPicks = { c, open: { ...shotChoices, [shot]: open } };
	}

	/** Works on an image; on phones the sheet it was chosen in closes, so the image is in view. */
	function workOn(item: SessionItem) {
		if (!c) return;
		act.workOn(studio, c, item);
		if (phone.current) {
			closeSheet('outputs');
			closeSheet('prompts');
		}
	}

	/** The message box, in the rail or docked on phones. */
	let promptBox = $state<{ showRetried: () => Promise<void> }>();

	/**
	 * Puts a message back to try again: marks on their image, or its text in the message box, which opens. On phones
	 * the sheet closes so the image or the box is in view.
	 */
	async function tryAgain(m: ChatMessageEntry) {
		if (!c) return;
		if (phone.current) closeSheet('prompts');
		await act.tryAgain(studio, c, m);
		if (c.retried) await promptBox?.showRetried();
	}

	const messages = $derived(c ? c.chat.filter((e) => e.kind === 'message').length : 0);
	/** The board's references sent with messages, for the phone bar's References item. */
	const boardOn = $derived(c ? c.boardRefs.filter((r) => !c.session.refsOff.includes(r.id)) : []);
	/** The References board on wide screens, which the message box's references chip shows. */
	let boardPanel = $state<{ reveal: () => Promise<void> }>();
</script>

<svelte:window onpaste={onPaste} />

{#if c}
	<View heading={c.title} crumb="link" fill={phone.current}>
		{#snippet actions()}
			{#if c.saved}
				<HeadButton track="save_recipe" icon="recipe" label="Save as recipe" text="Save as recipe" disabled={studio.isBusy} onclick={() => (savingRecipe = true)} />
				<HeadButton track="rename_session" icon="edit" label="Rename this session" text="Rename" disabled={studio.isBusy} onclick={() => (renaming = true)} />
				<HeadButton track="move_session" icon="folder" label="Move this session to another workspace" text="Move" disabled={studio.isBusy} onclick={() => (moving = true)} />
				<HeadButton track="delete_session" icon="trash" label="Delete this session" text="Delete" disabled={studio.isBusy} onclick={() => (trashAsk = { kind: 'session' })} />
			{/if}
		{/snippet}

		{#snippet phoneHead()}
			<Tip text="Back to the Library"><a class="bar-button" href={routes.library}><Icon name="left" /><span class="visually-hidden">Back to the Library</span></a></Tip>
			{#if c.saved}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger class="bar-title" disabled={studio.isBusy}>
						<span class="bar-title-text">{c.title}</span><Icon name="down" size={16} /><span class="visually-hidden">, session actions</span>
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<DropdownMenu.Content class="menu-content" align="start" sideOffset={4} collisionPadding={8}>
							<DropdownMenu.Item class="menu-item" onSelect={() => (renaming = true)}><Icon name="edit" size={16} /><span class="menu-name">Rename</span></DropdownMenu.Item>
							<DropdownMenu.Item class="menu-item" onSelect={() => (savingRecipe = true)}><Icon name="recipe" size={16} /><span class="menu-name">Save as recipe</span></DropdownMenu.Item>
							<DropdownMenu.Item class="menu-item" onSelect={() => (moving = true)}><Icon name="folder" size={16} /><span class="menu-name">Move to workspace…</span></DropdownMenu.Item>
							<DropdownMenu.Item class="menu-item" onSelect={() => (trashAsk = { kind: 'session' })}><Icon name="trash" size={16} /><span class="menu-name">Delete session</span></DropdownMenu.Item>
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
			{:else}
				<span class="bar-title"><span class="bar-title-text">{c.title}</span></span>
			{/if}
		{/snippet}

		{#if c.held}
			<HeldPanel held={c.held} busy={studio.isBusy} ondiscard={() => act.discardHeldAnswers(studio, c)} />
		{/if}
		{#if c.unsaved}
			<UnsavedPanel unsaved={c.unsaved} busy={studio.isBusy} onretry={() => act.retrySave(studio, c)} ondiscard={() => studio.discardUnsaved(c)} />
		{/if}

		{#if phone.current}
			<div class="phone">
				{@render stage('image')}
				<div class="dock">
					<div class="dock-box" id="prompts-rail">
						<Prompts bind:this={promptBox} {c} {current} {maxRefs} {elapsed} onview={viewImage} ontryagain={tryAgain} part="box" docked />
					</div>
					<nav class="tools" aria-label="Session panels">
						<button class="tool" type="button" aria-haspopup="dialog" data-track="sheet_outputs" onclick={() => openPopup(sheet('outputs'))} disabled={!c.items.length}>
							<Icon name="history" /><span class="tool-label">Outputs <span class="mono count">{c.items.length}</span></span>
						</button>
						<button class="tool" type="button" aria-haspopup="dialog" data-track="sheet_refs" onclick={() => openPopup(sheet('refs'))}>
							{#if boardOn.length}
								<span class="stack" aria-hidden="true">
									{#each boardOn.slice(0, 3) as r (r.id)}<img src={r.preview || thumbUrl(r.path, r.id)} alt="" />{/each}
								</span>
							{:else}
								<Icon name="studio" />
							{/if}
							<span class={['tool-label', { on: boardOn.length > 0 }]}>References <span class="mono count">{boardOn.length}/{c.boardRefs.length}</span></span>
						</button>
						<button class="tool" type="button" aria-haspopup="dialog" data-track="sheet_prompts" onclick={() => openPopup(sheet('prompts'))}>
							<Icon name="prompts" /><span class="tool-label">Prompts <span class="mono count">{messages}</span></span>
						</button>
					</nav>
				</div>
			</div>
		{:else}
			{@render stage('all')}
		{/if}
	</View>

	{#if phone.current}
		<Popup id={sheet('outputs')} label="Outputs" tall>{@render stage('outputs')}</Popup>
		<Popup id={sheet('refs')} label="References" tall>{@render board(true)}</Popup>
		<Popup id={sheet('prompts')} label="Prompts" tall atEnd><Prompts {c} {current} {maxRefs} {elapsed} onview={viewImage} ontryagain={tryAgain} part="messages" /></Popup>
	{:else}
		<aside class="rail" id="prompts-rail" aria-label="Prompts">
			<Prompts bind:this={promptBox} {c} {current} {maxRefs} {elapsed} onview={viewImage} ontryagain={tryAgain} onshowrefs={() => boardPanel?.reveal()} />
		</aside>
	{/if}

	{#snippet stage(part: 'all' | 'image' | 'outputs')}
		<SessionStage
			items={c.items}
			{current}
			{shown}
			busy={studio.isLocked}
			onworkon={workOn}
			onuseelsewhere={useElsewhere}
			ondelete={(item) => (trashAsk = { kind: 'image', item })}
			onview={viewImage}
			{shotChoices}
			onshot={pickShot}
			marked={c.marks.length}
			onmark={() => (c.marking = true)}
			onimport={(files) => act.importImage(studio, c, files)}
			spent={spendOf(c.session.id)}
			{part}
		>
			{@render board(false)}
		</SessionStage>
	{/snippet}

	{#snippet board(inSheet: boolean)}
		<References
			bind:this={boardPanel}
			refs={c.boardRefs}
			{maxRefs}
			busy={studio.isLocked}
			onfiles={(files) => act.addFiles(studio, c, files)}
			onresult={(key) => {
				const item = c.items.find((i) => i.uid === key);
				if (item) act.addResultRef(studio, c, item);
			}}
			onrename={(i) => (renamingRef = i)}
			onremove={(i) => act.removeRef(studio, c, i)}
			onrole={(i, role) => act.setRefRole(studio, c, c.session.references[i].id, role)}
			{badges}
			dropped={(next?.dropped ?? []).map((r) => r.id)}
			off={c.session.refsOff}
			ontoggle={(id) => act.toggleRef(studio, c, id)}
			{inSheet}
		/>
	{/snippet}

	{#if renaming && c.saved}
		<NameDialog
			heading="Rename session"
			hint={`Up to ${MAX_TITLE_LENGTH} characters. New images are named after it.`}
			maxLength={MAX_TITLE_LENGTH}
			initial={c.session.title}
			onsave={(title) => act.renameSession(studio, c, title)}
			onclose={() => (renaming = false)}
		/>
	{/if}

	{#if moving && c.saved}
		<MoveDialog
			what={`"${c.title}"`}
			workspaces={studio.workspaces.filter((w) => w.id !== c.workspace)}
			oncreate={(name) => studio.addWorkspace(name)}
			onmove={(w) => studio.moveOpenSession(c, w)}
			onclose={() => (moving = false)}
		/>
	{/if}

	{#if savingRecipe && c.saved}
		<SaveRecipeDialog {c} onclose={() => (savingRecipe = false)} />
	{/if}

	{#if renamingRef !== null && c.session.references[renamingRef]}
		{@const i = renamingRef}
		<NameDialog
			heading="Rename reference"
			hint={`Up to ${MAX_NAME_LENGTH} characters, saved in kebab case (red-fox-sketch). Prompts name the image by it.`}
			maxLength={MAX_NAME_LENGTH}
			initial={c.session.references[i].label}
			onsave={(name) => act.renameRef(studio, c, i, name)}
			onclose={() => (renamingRef = null)}
		/>
	{/if}

	{#if trashAsk}
		{@const ask = trashAsk}
		<ConfirmDialog
			title={ask.kind === 'session' ? `Delete session "${c.session.title || 'Untitled session'}"?` : `Delete image #${ask.item.seq}?`}
			message={ask.kind === 'session'
				? `The session and its ${plural(c.items.length, 'image')} move to the trash. You can restore them together from Trash.`
				: `It moves to the trash and leaves this session's Outputs. You can restore it from Trash.${current && current.uid === ask.item.uid ? ' The next message then works on the latest image left.' : ''}`}
			confirmLabel={ask.kind === 'session' ? 'Delete session' : 'Delete image'}
			onconfirm={() => (ask.kind === 'session' ? act.trashSession(studio, c) : act.trashImage(studio, c, ask.item))}
			onclose={() => (trashAsk = null)}
		/>
	{/if}

	{#if c.marking && current}
		{@const url = libUrl(current.files[0], current.sha256[0])}
		{#if url}
			<MarkDialog
				seq={current.seq}
				{url}
				alt={resultAlt(current)}
				marks={c.marks}
				onsave={(m) => act.setMarks(studio, c, m)}
				onclose={() => (c.marking = false)}
			/>
		{/if}
	{/if}

	{#if pickFor && c.saved}
		{@const item = pickFor}
		{@const label = `${c.title} #${item.seq}`}
		<SessionPickDialog
			{label}
			cards={studio.cards}
			exclude={c.session.id}
			onpick={(target) => act.putOnBoard(studio, item.files, label, target)}
			onthis={() => act.addResultRef(studio, c, item)}
			onclose={() => (pickFor = null)}
		/>
	{/if}

	{#if c.fallback}
		<FallbackDialog options={c.fallback.options} failures={c.fallback.failures} onpick={(modelId) => act.pickFallback(studio, c, modelId)} onclose={() => act.closeFallback(c)} />
	{/if}
{/if}

<style>
	/* On wide screens the rail is pinned over the shell grid's empty third column; on phones it follows the main column. */
	.rail {
		position: fixed;
		top: var(--banner-h, 0px);
		right: 0;
		bottom: 0;
		width: var(--rail-now);
		/* Positioned so absolutely placed children (screen-reader-only labels) stay inside it. */
		min-width: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		border-left: 1px solid var(--grid);
		padding: var(--s-4);
		background: var(--bg);
	}
	/* Phones: the image fills the room between the session bar and the dock, which stays at the bottom. */
	.phone {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
	}
	.dock {
		position: sticky;
		bottom: 0;
		z-index: 4;
		background: var(--ticket);
		box-shadow: 0 -8px 24px rgb(5 10 20 / 0.12);
	}
	/* While the message box is open its dimmed backdrop covers the page, the session bar included. */
	.dock:has(:global(.scrim)) {
		z-index: 6;
	}
	/* The image's buttons are out of reach under that backdrop, so they make way for a larger, uncovered image. */
	.phone:has(:global(.scrim)) :global(:is(.stage-bar, .stage-corner, .stage-check, .caption-row)) {
		display: none;
	}
	/* The message box's own edges reach out by this much, as in the rail. */
	.dock-box {
		padding: 0 var(--gutter) var(--s-4);
	}
	.tools {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		padding-bottom: env(safe-area-inset-bottom, 0px);
		background: var(--bg);
		border-top: 1px solid var(--grid);
	}
	.tool {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 2px;
		min-height: 56px;
		padding: var(--s-1);
		font: 500 var(--step--2) / 1.2 var(--font-ui);
		color: var(--text-2);
		background: none;
		border: 0;
		cursor: pointer;
	}
	.tool:hover:not(:disabled) {
		color: var(--text);
		background: var(--surface-2);
	}
	.tool:focus-visible {
		outline: var(--focus-ring);
		outline-offset: -2px;
	}
	.tool:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}
	.count {
		color: var(--text-2);
	}
	/* References switched on: the label is green, so it shows at a glance that they go with the next message. */
	.tool-label.on,
	.tool-label.on .count {
		color: var(--ok);
	}
	/* The hover background is too light for the green; the label takes the hover's text colour. */
	.tool:hover:not(:disabled) :is(.tool-label.on, .tool-label.on .count) {
		color: var(--text);
	}
	/* The sent references' pictures, overlapping, in place of the References icon. */
	.stack {
		display: inline-flex;
		height: 20px;
	}
	.stack img {
		width: 20px;
		height: 20px;
		object-fit: cover;
		border: 2px solid var(--bg);
		border-radius: 999px;
	}
	.stack img + img {
		margin-left: -7px;
	}
	@media (max-width: 50rem) {
		.rail {
			position: relative;
			overflow: visible;
			width: auto;
			border-left: 0;
			border-top: 1px solid var(--grid);
		}
	}
</style>
