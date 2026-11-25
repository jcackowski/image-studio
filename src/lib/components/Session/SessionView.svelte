<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { plural } from '#lib/client/format.ts';
	import { isImageFile } from '#lib/client/images.ts';
	import { Clock } from '#lib/client/clock.svelte.ts';
	import { MAX_TITLE_LENGTH } from '#lib/data/sessions.ts';
	import { MAX_NAME_LENGTH } from '#lib/data/workspaces.ts';
	import { resultKey } from '#lib/series.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import HeadButton from '#lib/components/HeadButton.svelte';
	import NameDialog from '#lib/components/NameDialog.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import Chat from './Chat/index.ts';
	import FallbackDialog from './FallbackDialog.svelte';
	import ImageDialog from './ImageDialog.svelte';
	import References from './References.svelte';
	import SessionPickDialog from './SessionPickDialog.svelte';
	import SessionStage from './SessionStage.svelte';
	import UnsavedPanel from './UnsavedPanel.svelte';
	import * as act from './session-actions.ts';
	import type { SessionItem } from '#lib/types.ts';

	/** One session: its current image, history and references, and the chat in the rail. */
	interface Props {
		/** The session's id, or null for a new one. */
		id: string | null;
	}

	let { id }: Props = $props();

	const studio = getStudio();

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
	const current = $derived(c ? studio.currentItem(c) : null);
	/** True when you picked the current image with its eye button, rather than it simply being the latest. */
	const picked = $derived(!!c?.session?.currentResult && c.items.some((i) => resultKey(i) === c.session!.currentResult));
	const model = $derived(studio.models.find((m) => m.id === c?.target));
	const maxRefs = $derived(model?.supported_parameters.input_references?.type === 'range' ? model.supported_parameters.input_references.max : 0);

	// Seconds elapsed while the session's task runs, for the progress indicators. The clock only ticks while a task has started.
	const clock = new Clock();
	const elapsed = $derived(c?.startedAt == null ? 0 : Math.max(0, Math.floor((clock.now - c.startedAt) / 1000)));

	/** The open dialogs. */
	let renaming = $state(false);
	/** The board reference being renamed, by its place on the board. */
	let renamingRef = $state<number | null>(null);
	let trashAsk = $state<{ kind: 'session' } | { kind: 'image'; item: SessionItem } | null>(null);
	let viewing = $state<SessionItem | null>(null);
	let pickFor = $state<SessionItem | null>(null);

	function onPaste(e: ClipboardEvent) {
		if (!c) return;
		const files = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
		if (files.length === 0) return;
		e.preventDefault();
		act.addFiles(studio, c, files, { autoName: true });
	}

	async function useElsewhere(item: SessionItem) {
		await studio.reloadCards();
		pickFor = item;
	}

	function showFrame(uid: string) {
		const el = document.getElementById(`frame-${uid}`);
		el?.scrollIntoView({ block: 'center' });
		el?.focus({ preventScroll: true });
	}
</script>

<svelte:window onpaste={onPaste} onfocus={() => studio.loadSource()} />

{#if c}
	<View heading={c.title} crumb="link">
		{#snippet actions()}
			{#if c.session}
				<HeadButton icon="edit" label="Rename this session" disabled={studio.isBusy} onclick={() => (renaming = true)} />
				<HeadButton icon="trash" label="Delete this session" disabled={studio.isBusy} onclick={() => (trashAsk = { kind: 'session' })} />
			{/if}
		{/snippet}

		{#if c.unsaved}
			<UnsavedPanel unsaved={c.unsaved} busy={studio.isBusy} onretry={() => act.retrySave(studio, c)} ondiscard={() => studio.discardUnsaved(c)} />
		{/if}

		<SessionStage
			items={c.items}
			{current}
			{picked}
			busy={studio.isBusy}
			oncontinue={(item) => act.setCurrent(studio, c, item)}
			onlatest={() => act.setCurrent(studio, c, null)}
			onuseelsewhere={useElsewhere}
			ondelete={(item) => (trashAsk = { kind: 'image', item })}
			onopen={(item) => (viewing = item)}
		>
			<References
				refs={c.refs}
				{maxRefs}
				sourceFiles={studio.sourceFiles}
				sourceDir={studio.sourceDir}
				folderName={studio.folderName}
				busy={studio.isBusy}
				onfiles={(files) => act.addFiles(studio, c, files)}
				onsource={(name) => act.addSource(studio, c, name)}
				onresult={(key) => {
					const item = c.items.find((i) => resultKey(i) === key);
					if (item) act.addResultRef(studio, c, item);
				}}
				onrename={(i) => (renamingRef = i)}
				onremove={(i) => act.removeRef(studio, c, i)}
			/>
		</SessionStage>
	</View>

	<aside class="rail" id="chat-rail" aria-label="Chat">
		<Chat {c} {current} {maxRefs} {elapsed} onshowframe={showFrame} />
	</aside>

	{#if renaming && c.session}
		<NameDialog
			heading="Rename session"
			hint={`Up to ${MAX_TITLE_LENGTH} characters. New images are named after it.`}
			maxLength={MAX_TITLE_LENGTH}
			initial={c.session.title}
			onsave={(title) => act.renameSession(studio, c, title)}
			onclose={() => (renaming = false)}
		/>
	{/if}

	{#if renamingRef !== null && c.refs[renamingRef]}
		{@const i = renamingRef}
		<NameDialog
			heading="Rename reference"
			hint={`Up to ${MAX_NAME_LENGTH} characters, saved in kebab case (red-fox-sketch). Prompts name the image by it.`}
			maxLength={MAX_NAME_LENGTH}
			initial={c.refs[i].label}
			onsave={(name) => act.renameRef(studio, c, i, name)}
			onclose={() => (renamingRef = null)}
		/>
	{/if}

	{#if trashAsk}
		{@const ask = trashAsk}
		<ConfirmDialog
			title={ask.kind === 'session' ? `Delete session "${c.session?.title || 'Untitled session'}"?` : `Delete image #${ask.item.seq}?`}
			message={ask.kind === 'session'
				? `The session and its ${plural(c.items.length, 'image')} move to the trash. You can restore them together from Trash.`
				: `It moves to the trash and leaves this session's history. You can restore it from Trash.${picked && current && resultKey(current) === resultKey(ask.item) ? ' The latest image becomes the one you refine.' : ''}`}
			confirmLabel={ask.kind === 'session' ? 'Delete session' : 'Delete image'}
			onconfirm={() => (ask.kind === 'session' ? act.trashSession(studio, c) : act.trashImage(studio, c, ask.item))}
			onclose={() => (trashAsk = null)}
		/>
	{/if}

	{#if viewing}
		<ImageDialog item={viewing} onclose={() => (viewing = null)} />
	{/if}

	{#if pickFor && c.session}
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
		top: 0;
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
