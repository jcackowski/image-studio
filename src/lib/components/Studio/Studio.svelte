<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { endBoot } from '#lib/client/boot.ts';
	import { clampWidth, readWidth, writeWidth } from '#lib/client/panel-width.ts';
	import { prefStore } from '#lib/client/prefs.ts';
	import { setReportError } from '#lib/client/report-error.ts';
	import { viewOf } from '#lib/client/routes.ts';
	import { MAX_NAME_LENGTH } from '#lib/data/workspaces.ts';
	import { plural } from '#lib/client/format.ts';
	import { rereadFolder } from '#lib/data/api.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import NameDialog from '#lib/components/NameDialog.svelte';
	import ResizeHandle from '#lib/components/ResizeHandle.svelte';
	import Sidebar from '#lib/components/Sidebar/index.ts';
	import Toasts from '#lib/components/Toasts.svelte';
	import WorkspaceDetails from '#lib/components/WorkspaceDetails/index.ts';
	import { StudioState, setStudio } from './studio.svelte.ts';
	import UpdateBanner from './UpdateBanner/index.ts';
	import BackupBanner from './BackupBanner/index.ts';
	import { libraryBackup } from '#lib/client/backup.svelte.ts';
	import { getConnection } from '#lib/client/connection.ts';

	/** The app shell: sidebar, the current view (`children`, from the route) and, in a session, the prompts rail. */
	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	// One studio per connection: the layout remounts this component when another folder is connected.
	const studio = setStudio(new StudioState());
	setReportError((text) => studio.sayError(text));
	const view = $derived(viewOf(page.route.id));
	/** Only a library kept in browser storage needs reminding: it has no copy anywhere else. */
	const inBrowser = getConnection().place.kind === 'browser';

	/** The view has something to show: a session once it is open, the Library once its sessions are read, any other at once. */
	const showing = $derived(view === 'session' ? studio.cur !== null : view !== 'library' || studio.opened);
	// An effect because the loading mark it takes away is outside the app, in app.html.
	$effect(() => {
		if (showing) endBoot();
	});

	onMount(() => {
		loadPanelWidths();
		// The reminder reads the image records, so it waits until the library is open (and converted, if it needed it).
		void studio.init().then(() => (inBrowser ? libraryBackup.watch() : undefined));
		// A backup zip left in browser storage by an earlier visit, or by the library this studio replaced.
		if (libraryBackup.phase !== 'running') void libraryBackup.dismiss();
	});

	// ---------- Resizable sidebar and rail (wide screens) ----------

	const SIDEBAR_WIDTH_KEY = 'sidebar-width';
	const RAIL_WIDTH_KEY = 'rail-width';
	/** Pixels per rem, read on mount, for the rem-based limits. */
	let rem = $state(16);
	let viewportWidth = $state(1440);
	/** Widths the user dragged to, or null for the default. */
	let sideWidth = $state<number | null>(null);
	let railWidth = $state<number | null>(null);
	/** Height of the update banner above the shell, 0 when it isn't shown. */
	let bannerHeight = $state(0);
	const sideLimits = $derived({ min: Math.round(15 * rem), max: Math.round(24 * rem) });
	const railLimits = $derived({ min: Math.round(20 * rem), max: Math.round(40 * rem) });
	/** The widths on screen, matching the defaults in tokens.css when nothing was dragged. */
	const sideNow = $derived(sideWidth ?? sideLimits.min);
	const railNow = $derived(railWidth ?? clampWidth(viewportWidth * 0.26, 20 * rem, 28 * rem));

	function loadPanelWidths() {
		rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
		const side = readWidth(prefStore(), SIDEBAR_WIDTH_KEY);
		const rail = readWidth(prefStore(), RAIL_WIDTH_KEY);
		sideWidth = side === null ? null : clampWidth(side, sideLimits.min, sideLimits.max);
		railWidth = rail === null ? null : clampWidth(rail, railLimits.min, railLimits.max);
	}

	// ---------- Focus ----------

	// A new view starts at its top with focus on it, so keyboard and screen reader users land in the new content.
	// Moving within one view (a new session getting its address) leaves focus where it is. The recipe list and a
	// recipe's editor share a route but are different views, so moving between them moves focus too.
	afterNavigate((nav) => {
		const to = nav.to?.route.id ?? null;
		if (nav.type === 'enter' || (nav.from?.route.id === to && viewOf(to) !== 'recipes')) return;
		document.getElementById('main')?.focus({ preventScroll: true });
	});

	// Buttons are disabled while busy, which drops keyboard focus to <body>. When the work ends,
	// put focus back on the control that started it, unless something else has taken focus since.
	let focusBeforeBusy: HTMLElement | null = null;
	let focusFor: unknown = null;
	$effect.pre(() => {
		const c = studio.cur;
		const busyNow = studio.isBusy;
		// Opening another session isn't the end of a task.
		if (c !== focusFor) {
			focusFor = c;
			focusBeforeBusy = null;
			return;
		}
		if (busyNow && focusBeforeBusy === null) {
			const a = document.activeElement;
			focusBeforeBusy = a instanceof HTMLElement && a !== document.body ? a : null;
			return;
		}
		if (busyNow) return;
		const el = focusBeforeBusy;
		focusBeforeBusy = null;
		tick().then(() => {
			const lost = !document.activeElement || document.activeElement === document.body;
			if (lost && el?.isConnected && !(el as HTMLButtonElement).disabled) el.focus();
		});
	});

	// ---------- Leaving and dropping ----------

	function warnBeforeLeaving(e: BeforeUnloadEvent) {
		// The browser shows its own "Leave site?" prompt: a running task, an unsaved image or one held to line up would be lost.
		if ([...studio.composers.values()].some((c) => c.working || c.unsaved || c.held)) e.preventDefault();
	}

	/** A file dropped outside a drop area would replace the app with it; refuse it instead. Drop areas mark themselves. */
	function guardDrop(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		if (e.target instanceof Element && e.target.closest('[data-drop-zone]')) return;
		e.preventDefault();
		if (e.type === 'dragover') e.dataTransfer.dropEffect = 'none';
	}
</script>

<!-- Back from another window (Explorer, perhaps): files may have changed, so the next read goes to the folder. -->
<svelte:window onbeforeunload={warnBeforeLeaving} onfocus={() => rereadFolder()} ondragover={guardDrop} ondrop={guardDrop} bind:innerWidth={viewportWidth} />

<div bind:offsetHeight={bannerHeight}>
	<UpdateBanner />
	{#if inBrowser}<BackupBanner />{/if}
</div>

<!-- The rail and resize handles are pinned to the window, so they start below the banner too. -->
<div
	class={['shell', view !== 'session' && 'library']}
	style:--banner-h="{bannerHeight}px"
	style:--sidebar-user={sideWidth === null ? undefined : `${sideWidth}px`}
	style:--rail-user={railWidth === null ? undefined : `${railWidth}px`}
>
	<ResizeHandle
		label="Resize sidebar"
		controls="sidebar-panel"
		edge="left"
		width={sideNow}
		min={sideLimits.min}
		max={sideLimits.max}
		onresize={(px) => (sideWidth = px)}
		oncommit={() => writeWidth(prefStore(), SIDEBAR_WIDTH_KEY, sideNow)}
	/>
	{#if view === 'session'}
		<ResizeHandle
			label="Resize prompts"
			controls="prompts-rail"
			edge="right"
			width={railNow}
			min={railLimits.min}
			max={railLimits.max}
			onresize={(px) => (railWidth = px)}
			oncommit={() => writeWidth(prefStore(), RAIL_WIDTH_KEY, railNow)}
		/>
	{/if}
	<div class="side" id="sidebar-panel">
		<Sidebar {view} />
	</div>

	<div class="center">
		<svelte:boundary onerror={(e) => console.error(e)}>
			{@render children()}
			{#snippet failed(error, reset)}
				<main id="main" class="crashed" tabindex="-1">
					<h1>Something went wrong showing this view</h1>
					<p class="hint">{(error as Error)?.message ?? String(error)}</p>
					<p class="hint">Your files are unchanged. Try again, or pick another view in the sidebar.</p>
					<button class="btn" type="button" onclick={reset}>Try again</button>
				</main>
			{/snippet}
		</svelte:boundary>
	</div>
</div>

<Toasts toasts={studio.toasts} />

{#if studio.wsDialog === 'create'}
	<NameDialog
		heading="New workspace"
		hint={`Up to ${MAX_NAME_LENGTH} characters.`}
		maxLength={MAX_NAME_LENGTH}
		saveLabel="Create"
		onsave={(name) => studio.createWorkspace(name)}
		onclose={() => (studio.wsDialog = null)}
	/>
{:else if studio.wsDialog === 'details'}
	<WorkspaceDetails
		initial={studio.currentWorkspace}
		otherNames={studio.workspaces.filter((w) => w.id !== studio.workspace).map((w) => w.name)}
		onsave={(edit) => studio.updateWorkspace(edit)}
		onclose={() => (studio.wsDialog = null)}
	/>
{/if}

{#if studio.wsConfirm}
	{@const { kind, workspace: w, results } = studio.wsConfirm}
	<ConfirmDialog
		title={kind === 'trash' ? `Delete workspace "${w.name}"?` : `Delete "${w.name}" forever?`}
		message={kind === 'trash'
			? `The workspace and its ${plural(results, 'result')} move to the trash. You can restore them together from All trash.`
			: `Its ${plural(results, 'result')} are deleted from disk and its name becomes free. This can't be undone.`}
		confirmLabel={kind === 'trash' ? 'Delete workspace' : 'Delete forever'}
		onconfirm={() => (kind === 'trash' ? studio.trashWorkspace(w) : studio.deleteWorkspaceForever(w))}
		onclose={() => (studio.wsConfirm = null)}
	/>
{/if}

<style>
	/*
	 * App shell: sidebar | main | rail, each column scrolling on its own.
	 * In a session the prompts rail follows the main column in the DOM, so on phones it comes after the image,
	 * history and references. On wide screens it is pinned over the grid's empty third column.
	 */
	.shell {
		/* The column widths in use; on wide screens a dragged width replaces the default. */
		--side-now: var(--sidebar-w);
		--rail-now: var(--rail-w);
		display: grid;
		grid-template-columns: var(--side-now) minmax(0, 1fr) var(--rail-now);
		height: calc(100vh - var(--banner-h));
		height: calc(100dvh - var(--banner-h));
		background: var(--bg);
	}
	.shell.library {
		grid-template-columns: var(--side-now) minmax(0, 1fr);
	}
	@media (min-width: 75.01rem) {
		.shell {
			--side-now: var(--sidebar-user, var(--sidebar-w));
			--rail-now: var(--rail-user, var(--rail-w));
		}
	}
	.side,
	.center {
		/* Positioned so absolutely placed children (screen-reader-only labels) stay inside each column. */
		position: relative;
		min-width: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	/* The sidebar's parts switch to their icon layout by this column's width (a container query), so the
	   grid below is the only place that decides when the sidebar shrinks to icons. */
	.side {
		container: sidebar / inline-size;
		border-right: 1px solid var(--grid);
	}
	.center {
		background: var(--surface);
	}
	/* Where the columns scroll on their own, the centre's scrollbar is always shown, so content never shifts sideways when it starts to scroll. */
	@media (min-width: 50.01rem) {
		.center {
			overflow-y: scroll;
			/* A visible track, so the bar reads as part of the layout even when there's nothing to scroll. */
			scrollbar-color: var(--control) var(--surface-2);
		}
	}

	@media (max-width: 75rem) {
		.shell {
			grid-template-columns: var(--sidebar-icons-w) minmax(0, 1fr) var(--rail-w);
		}
		.shell.library {
			grid-template-columns: var(--sidebar-icons-w) minmax(0, 1fr);
		}
	}

	/* Phone: top bar, then the image, outputs, references and prompts in one scrolling column */
	@media (max-width: 50rem) {
		.shell,
		.shell.library {
			display: flex;
			flex-direction: column;
			height: auto;
			min-height: 100dvh;
		}
		.side {
			overflow: visible;
			position: sticky;
			top: 0;
			z-index: 5;
			border-right: 0;
		}
		.center {
			display: contents;
		}
	}

	.crashed {
		display: grid;
		gap: var(--s-3);
		justify-items: start;
		padding: var(--s-5) var(--gutter);
	}
	.crashed h1 {
		font-size: var(--step-1);
		font-weight: 600;
	}
	.crashed p {
		margin: 0;
	}
</style>
