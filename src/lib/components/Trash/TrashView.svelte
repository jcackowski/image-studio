<script lang="ts">
	import { tick } from 'svelte';
	import { formatBytes, formatDateTime, plural } from '#lib/client/format.ts';
	import { libUrl } from '#lib/client/library-image.ts';
	import { stripReferenceLines } from '#lib/prompt.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import LayoutToggle from '#lib/components/LayoutToggle.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import type { OutputSidecar, Recipe, TrashedSession } from '#lib/types.ts';
	import type { AllTrashSummary } from './trash.svelte.ts';
	import DeletedRecipes from './DeletedRecipes.svelte';
	import DeletedSessions from './DeletedSessions.svelte';
	import UnreadableFiles from './UnreadableFiles.svelte';
	import { BROKEN_DIR } from '#lib/data/api.ts';
	import ResultCollection from './ResultCollection.svelte';

	/**
	 * The current workspace's Trash, or (with `all`) All trash: files the app can't read, and deleted workspaces,
	 * sessions and results in every workspace. Restoring puts things back in their own workspace; deleting forever and emptying ask first.
	 */
	interface Props {
		all?: boolean;
	}

	let { all = false }: Props = $props();

	const studio = getStudio();
	const trash = studio.trash;

	const sessions = $derived(all ? trash.allSessions : trash.current.sessions);
	const results = $derived<OutputSidecar[]>(all ? trash.all : trash.current.items);
	const hasAnything = $derived(
		all ? trash.all.length > 0 || trash.workspaces.length > 0 || sessions.length > 0 || trash.recipes.length > 0 : trash.current.files > 0 || sessions.length > 0
	);

	/** The open warnings. */
	let forgetResult = $state<OutputSidecar | null>(null);
	let forgetSession = $state<TrashedSession | null>(null);
	let forgetRecipe = $state<Recipe | null>(null);
	let confirmEmpty = $state(false);
	let emptyAll = $state<AllTrashSummary | null>(null);

	/** The Restore button goes with what it restored, so focus moves to the view rather than being lost. */
	async function afterRestore(work: Promise<void>) {
		await work;
		await tick();
		document.getElementById('main')?.focus();
	}

	async function askEmpty() {
		if (!all) {
			confirmEmpty = true;
			return;
		}
		try {
			emptyAll = await trash.summarizeAll();
		} catch (e) {
			studio.sayError(`Could not read the trash: ${(e as Error).message}`);
		}
	}

	const emptyDetails = $derived.by(() => {
		const t = trash.current;
		const images = t.sessions.reduce((n, s) => n + s.images, 0);
		return [
			t.sessions.length ? `${plural(t.sessions.length, 'session')} with ${plural(images, 'image')}` : '',
			t.results || !t.sessions.length ? `${plural(t.results, 'result')} (${plural(t.files, 'file')}, ${formatBytes(t.bytes)})` : ''
		].filter(Boolean);
	});

	const summary = $derived.by(() => {
		if (all) {
			if (trash.all.length === 0) return sessions.length || trash.recipes.length ? 'No images were deleted on their own.' : 'Nothing is in the trash in any workspace.';
			return `${plural(trash.all.length, 'deleted result')} across every workspace, most recently deleted first. Restore puts a result back in its own workspace.`;
		}
		const t = trash.current;
		if (t.results === 0) return sessions.length ? 'No images were deleted on their own.' : 'The trash is empty.';
		return `${plural(t.results, 'deleted result')}, ${formatBytes(t.bytes)}, most recently deleted first.`;
	});
</script>

<View heading={all ? 'All trash' : 'Trash'} crumb={all ? 'none' : 'text'}>
	{#if hasAnything}
		<div class="panel empty-bar">
			<p class="hint">
				{all
					? 'Emptying all trash permanently deletes every session, result and recipe below and every deleted workspace. Source folders stay in your library folder.'
					: "Emptying the trash permanently deletes these sessions and results and their images from your library folder. Other workspaces' trash is left alone."}
			</p>
			<button class="btn small danger" type="button" disabled={studio.isBusy} onclick={askEmpty}>Empty trash</button>
		</div>
	{/if}

	{#if all && trash.unreadable.length}
		<UnreadableFiles files={trash.unreadable} dir={BROKEN_DIR} busy={studio.isBusy} onmove={(f) => afterRestore(trash.moveUnreadable(f))} />
	{/if}

	{#if all && trash.workspaces.length}
		<section class="panel" aria-labelledby="gone-ws-h">
			<h2 id="gone-ws-h" class="panel-title">Deleted workspaces</h2>
			<ul class="gone-list">
				{#each trash.workspaces as t (t.workspace.id)}
					<li>
						<p>
							<strong>{t.workspace.name}</strong>
							<span class="hint">Deleted {formatDateTime(t.workspace.trashedAt!)}, {plural(t.results, 'result')}</span>
						</p>
						<div class="row">
							<button class="btn small accent" type="button" disabled={studio.isBusy} onclick={() => afterRestore(studio.restoreWorkspace(t.workspace))}>Restore workspace<span class="visually-hidden"> {t.workspace.name}</span></button>
							<button class="btn small danger" type="button" disabled={studio.isBusy} onclick={() => (studio.wsConfirm = { kind: 'forever', workspace: t.workspace, results: t.results })}>Delete forever<span class="visually-hidden"> {t.workspace.name}</span></button>
						</div>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if all && trash.recipes.length}
		<DeletedRecipes recipes={trash.recipes} busy={studio.isBusy} onrestore={(r) => afterRestore(trash.restoreRecipe(r))} ondeleteforever={(r) => (forgetRecipe = r)} />
	{/if}

	{#if sessions.length}
		<DeletedSessions {sessions} showWorkspace={all} busy={studio.isBusy} onrestore={(t) => afterRestore(trash.restoreSession(t))} ondeleteforever={(t) => (forgetSession = t)} />
	{/if}

	<section class="panel" aria-label={all ? 'Deleted results in every workspace' : 'Deleted results'}>
		<div class="panel-head">
			<p class="hint">{summary}</p>
			{#if results.length}
				<LayoutToggle name={all ? 'alltrash-layout' : 'trash-layout'} value={studio.trashLayout} onchange={(v) => studio.setLayout('trash', v)} />
			{/if}
		</div>
		{#if results.length}
			<ResultCollection
				items={results}
				busy={studio.isBusy}
				layout={studio.trashLayout}
				large
				workspaceNames={all ? trash.workspaceNames : undefined}
				onrestore={(item) => afterRestore(trash.restore(item))}
				ondeleteforever={(item) => (forgetResult = item)}
			/>
		{/if}
	</section>
</View>

{#if forgetResult}
	{@const item = forgetResult}
	<ConfirmDialog
		title="Delete this result forever?"
		message="Its image and record are deleted from disk. This can't be undone. What it cost stays in the Usage view."
		confirmLabel="Delete forever"
		onconfirm={() => trash.deleteForever(item)}
		onclose={() => (forgetResult = null)}
	>
		{#snippet preview()}
			<img class="preview" src={libUrl(item.files[0], item.sha256[0])} alt={stripReferenceLines(item.prompt)} />
		{/snippet}
	</ConfirmDialog>
{/if}

{#if forgetSession}
	{@const t = forgetSession}
	<ConfirmDialog
		title={`Delete "${t.session.title || 'Untitled session'}" forever?`}
		message={`The session and its ${plural(t.images, 'image')} are deleted from disk. This can't be undone. What they cost stays in the Usage view.`}
		confirmLabel="Delete forever"
		onconfirm={() => trash.deleteSessionForever(t)}
		onclose={() => (forgetSession = null)}
	/>
{/if}

{#if forgetRecipe}
	{@const r = forgetRecipe}
	<ConfirmDialog
		title={`Delete "${r.name}" forever?`}
		message="The recipe's file and its versions are deleted from disk, and its name becomes free. This can't be undone. Sessions that used it keep their copy, and its reference images stay."
		confirmLabel="Delete forever"
		onconfirm={() => trash.deleteRecipeForever(r)}
		onclose={() => (forgetRecipe = null)}
	/>
{/if}

{#if confirmEmpty}
	<ConfirmDialog
		title="Permanently delete the trash?"
		message={`${emptyDetails.join(' and ')} will be deleted from disk. This can't be undone.`}
		confirmLabel="Delete permanently"
		onconfirm={() => trash.empty()}
		onclose={() => (confirmEmpty = false)}
	/>
{/if}

{#if emptyAll}
	{@const a = emptyAll}
	{@const n = a.workspaces.length}
	<ConfirmDialog
		title="Permanently delete all trash?"
		details={[
			...(a.sessions ? [`${plural(a.sessions, 'deleted session')} and their images`] : []),
			...(a.results ? [`${plural(a.results, 'deleted result')} across every workspace (${plural(a.files, 'file')}, ${formatBytes(a.bytes)})`] : []),
			...(a.recipes ? [`${plural(a.recipes, 'deleted recipe')} and their versions`] : []),
			...(n ? [`${plural(n, 'deleted workspace')}: ${a.workspaces.join(', ')}`] : [])
		]}
		message={`These are deleted from disk. This can't be undone.${n ? ' Source folders of deleted workspaces stay in your library folder.' : ''} What they cost stays in the Usage view.`}
		confirmLabel="Delete permanently"
		onconfirm={() => trash.emptyAll()}
		onclose={() => (emptyAll = null)}
	/>
{/if}

<style>
	/* Helper text on the left, the button on the right; when the row is narrow they stack, both left-aligned. */
	.empty-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-2) var(--s-4);
		padding-block: var(--s-3);
	}
	.empty-bar p {
		flex: 1 1 20rem;
		min-width: 0;
	}
	.preview {
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
</style>
