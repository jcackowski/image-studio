<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { formatUsd } from '#lib/client/api.ts';
	import { forgetImages, libUrl } from '#lib/client/library-image.ts';
	import { Composer } from '#lib/client/composer.svelte.ts';
	import { isEmptyDraft, loadDraft, saveDraft } from '#lib/client/drafts.ts';
	import { MIME, sniffImage } from '#lib/data/library.ts';
	import { outputBaseName } from '#lib/slug.ts';
	import * as api from '#lib/data/api.ts';
	import { isImageFile, makePreview } from '#lib/client/images.ts';
	import Sidebar from '#lib/components/Sidebar.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import WorkspaceActions from '#lib/components/WorkspaceActions.svelte';
	import Toasts from '#lib/components/Toasts.svelte';
	import { Toasts as ToastStore } from '#lib/client/toasts.svelte.ts';
	import ResizeHandle from '#lib/components/ResizeHandle.svelte';
	import { clampWidth, readWidth, writeWidth } from '#lib/client/panel-width.ts';
	import ModelPicker from '#lib/components/ModelPicker.svelte';
	import References from '#lib/components/References.svelte';
	import Ticket from '#lib/components/Ticket.svelte';
	import ResultCollection from '#lib/components/ResultCollection.svelte';
	import LayoutToggle from '#lib/components/LayoutToggle.svelte';
	import FallbackDialog from '#lib/components/FallbackDialog.svelte';
	import HistoryDialog from '#lib/components/HistoryDialog.svelte';
	import WorkspaceDialog from '#lib/components/WorkspaceDialog.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Progress from '#lib/components/Progress.svelte';
	import UsageView from '#lib/components/UsageView.svelte';
	import { applyRefine, keepsLayout, orderPins, stripReferenceLines } from '#lib/prompt.ts';
	import { resultKey } from '#lib/series.ts';
	import { ASPECT_INFO, CLEANUP_CHAIN, DEFAULT_PINS } from '#lib/config.ts';
	import { ASPECTS } from '#lib/types.ts';
	import type { Aspect, CleanupModelInfo, CleanupResult, ClientRef, Draft, DraftReference, GenerateResult, LibraryItem, ModelInfo, OutputSidecar, RefInfo, TrashedResult, UnsavedResult, Workspace } from '#lib/types.ts';
	interface Props {
		/** Name of the connected library folder, shown in the sidebar. */
		folderName: string;
		/** Opens the folder and key settings. */
		onsettings: () => void;
	}

	let { folderName, onsettings }: Props = $props();

	let models = $state<ModelInfo[]>([]);
	let chain = $state<string[]>([]);
	let cleanupModels = $state<CleanupModelInfo[]>([]);
	let items = $state<LibraryItem[]>([]);
	/** The workspace that Studio, Library and Trash act on. */
	let workspace = $state('default');
	/** Every workspace that isn't trashed, Default first. */
	let workspaces = $state<Workspace[]>([{ id: 'default', name: 'Default', sourceDir: 'source' }]);
	const currentWorkspace = $derived(workspaces.find((w) => w.id === workspace) ?? workspaces[0]);
	/** The model tried first for cleanup in this workspace; the free chain's first model by default. */
	const cleanupChoice = $derived(currentWorkspace.cleanupModel ?? CLEANUP_CHAIN[0]);
	const cleanupChoiceInfo = $derived(cleanupModels.find((m) => m.id === cleanupChoice));
	const cleanupIsFree = $derived(cleanupChoiceInfo ? cleanupChoiceInfo.free : cleanupChoice.endsWith(':free'));
	/** Trashed results across every workspace, for All trash. */
	let allTrash = $state<TrashedResult[]>([]);
	/** The open New workspace or Rename dialog. */
	let wsDialog = $state<'create' | 'rename' | null>(null);
	/** Trashed workspaces, for All trash. */
	let trashedWorkspaces = $state<{ workspace: Workspace; results: number }[]>([]);
	/** The Usage view's workspace filter (null: all); kept while switching views, reset on reload. */
	let usageWorkspace = $state<string | null>(null);
	/** The open warning: deleting the current workspace, or deleting a trashed one forever. */
	let wsConfirm = $state<{ kind: 'trash' | 'forever'; workspace: Workspace; results: number } | null>(null);
	let sourceFiles = $state<{ name: string; path: string }[]>([]);
	let sourceDir = $state('source');
	/** Set while the Library, Trash or a switch is loading or changing files; separate from each workspace's own task. */
	let libBusy = $state(true);
	let sendButton = $state<HTMLButtonElement>();
	let ideaArea = $state<HTMLTextAreaElement>();

	// ---------- Each workspace's Studio ----------

	/** One Composer per workspace opened in this visit, with its work in progress and its running task. */
	const composers = new SvelteMap<string, Composer>();

	// ---------- Resizable sidebar and rail (wide screens) ----------

	const SIDEBAR_WIDTH_KEY = 'sidebar-width';
	const RAIL_WIDTH_KEY = 'rail-width';
	/** Pixels per rem, read on mount, for the rem-based limits. */
	let rem = $state(16);
	let viewportWidth = $state(1440);
	/** Widths the user dragged to, or null for the default. */
	let sideWidth = $state<number | null>(null);
	let railWidth = $state<number | null>(null);
	const sideLimits = $derived({ min: Math.round(15 * rem), max: Math.round(24 * rem) });
	const railLimits = $derived({ min: Math.round(20 * rem), max: Math.round(40 * rem) });
	/** The widths on screen, matching the defaults in tokens.css when nothing was dragged. */
	const sideNow = $derived(sideWidth ?? sideLimits.min);
	const railNow = $derived(railWidth ?? clampWidth(viewportWidth * 0.26, 20 * rem, 28 * rem));

	function loadPanelWidths() {
		rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
		const side = readWidth(storage(), SIDEBAR_WIDTH_KEY);
		const rail = readWidth(storage(), RAIL_WIDTH_KEY);
		sideWidth = side === null ? null : clampWidth(side, sideLimits.min, sideLimits.max);
		railWidth = rail === null ? null : clampWidth(rail, railLimits.min, railLimits.max);
	}

	function storage(): Storage | null {
		try {
			return localStorage;
		} catch {
			return null;
		}
	}

	/** The Composer for a workspace, made on first use from its saved draft. */
	const toasts = new ToastStore();

	function composerFor(id: string): Composer {
		let c = composers.get(id);
		if (c) return c;
		c = new Composer(id);
		const composer = c;
		// Messages show as toasts, one status and one error per workspace; another workspace's are named.
		composer.onmessage = (kind, text) => {
			const shown = text && composer.workspace !== workspace ? `${workspaces.find((w) => w.id === composer.workspace)?.name ?? 'Another workspace'}: ${text}` : text;
			toasts.set(`${composer.workspace}:${kind}`, kind, shown, () => composer.working);
		};
		const store = storage();
		const saved = store && loadDraft(store, id);
		if (saved) {
			c.restore(saved);
			rebuildPreviews(c);
		}
		if (!c.target && chain.length) c.target = chain[0];
		composers.set(id, c);
		return c;
	}

	/** The current workspace's Composer. Set together with `workspace` by useWorkspace. */
	let cur = $state<Composer>(composerFor('default'));

	function useWorkspace(id: string) {
		workspace = id;
		cur = composerFor(id);
	}

	/** Previews of restored references, made again from their files. References whose file is gone are dropped. */
	async function rebuildPreviews(c: Composer) {
		const missing: string[] = [];
		for (const r of c.refs) {
			if (r.preview) continue;
			try {
				const preview = await makePreview(await api.readImage(r.path));
				c.refs = c.refs.map((x) => (x.id === r.id ? { ...x, preview } : x));
			} catch {
				missing.push(r.label);
			}
		}
		if (missing.length) {
			c.refs = c.refs.filter((r) => r.preview);
			c.status = `Removed ${missing.join(', ')}: the reference file is no longer in the library folder.`;
		}
		if (c.draft) await refreshPreview(c, true);
	}

	// Drafts are saved to browser storage a moment after they change, per workspace.
	const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
	$effect(() => {
		for (const c of composers.values()) {
			const snap = c.snapshot();
			untrack(() => {
				clearTimeout(saveTimers.get(c.workspace));
				saveTimers.set(
					c.workspace,
					setTimeout(() => {
						const store = storage();
						if (!store) return;
						try {
							if (isEmptyDraft(snap)) store.removeItem(`draft:${c.workspace}`);
							else saveDraft(store, c.workspace, snap);
						} catch {
							// Storage can be full or unavailable; the draft still lives in this page.
						}
					}, 400)
				);
			});
		}
	});

	/** Workspaces with a cleanup or generation running, and what it is, for the sidebar marker. */
	const working = $derived(
		new Map([...composers.values()].filter((c) => c.working).map((c) => [c.workspace, c.busy === 'generate' ? 'generating' : 'cleaning up']))
	);
	const anyTaskRunning = $derived([...composers.values()].some((c) => c.busy !== ''));

	// ---------- Trash ----------

	let historyFor = $state<LibraryItem | null>(null);
	let deleteTarget = $state<LibraryItem | null>(null);
	let deleteDialog = $state<HTMLDialogElement>();
	let deleteReturnFocus: HTMLElement | null = null;
	let trash = $state<{ results: number; files: number; bytes: number; items: OutputSidecar[] }>({ results: 0, files: 0, bytes: 0, items: [] });
	let emptyDialog = $state<HTMLDialogElement>();
	let emptyButton = $state<HTMLButtonElement>();
	let confirmEmpty = $state(false);
	let forgetTarget = $state<LibraryItem | null>(null);
	let forgetDialog = $state<HTMLDialogElement>();

	/** Trashed results shaped like Library items (no series: their links may point at missing results). */
	const trashItems = $derived<LibraryItem[]>(
		trash.items.map((s) => ({ ...s, refs: [], rootId: s.id, seq: 1, parentSeq: null, seriesSize: 1, seriesCost: s.costUsd ?? 0, seriesTokens: s.tokens ?? 0 }))
	);

	/** All trash, shaped like Library items, with each result's workspace name. */
	const allTrashItems = $derived<LibraryItem[]>(
		allTrash.map((s) => ({ ...s, refs: [], rootId: s.id, seq: 1, parentSeq: null, seriesSize: 1, seriesCost: s.costUsd ?? 0, seriesTokens: s.tokens ?? 0 }))
	);
	const workspaceNames = $derived(
		new Map([
			...allTrash.map((s) => [s.workspace!, s.workspaceName] as const),
			...trashedWorkspaces.map((t) => [t.workspace.id, `${t.workspace.name} (deleted workspace)`] as const)
		])
	);

	/** This workspace's Trash and All trash. */
	async function loadTrash() {
		const ws = workspace;
		try {
			const [t, all, gone] = await Promise.all([api.trash(ws), api.allTrash(), api.listTrashedWorkspaces()]);
			allTrash = all;
			trashedWorkspaces = gone;
			if (ws === workspace) trash = t;
		} catch {
			// The Trash views show what they last loaded; the rest of the app is unaffected.
		}
	}

	// ---------- Workspaces ----------

	const WORKSPACE_KEY = 'workspace';

	/** Reloads the workspace list, keeping the current one if it still exists, otherwise Default. */
	async function loadWorkspaces() {
		const { workspaces: all, skipped } = await api.workspaces();
		workspaces = all.filter((w) => !w.trashedAt);
		if (!workspaces.some((w) => w.id === workspace)) useWorkspace('default');
		if (skipped.length) cur.fail(`Couldn't read ${skipped.join(', ')}. Results from that workspace show in Default until the file is fixed.`);
	}

	function rememberWorkspace(id: string) {
		try {
			localStorage.setItem(WORKSPACE_KEY, id);
		} catch {
			// Storage can be unavailable; the workspace still applies for this visit.
		}
	}

	/** Makes another workspace current. A task running in the old one keeps going and finishes there. */
	async function switchWorkspace(id: string) {
		if (libBusy || id === workspace) return;
		useWorkspace(id);
		rememberWorkspace(id);
		toTop();
		historyFor = null;
		sourceFiles = [];
		sourceDir = currentWorkspace.sourceDir;
		libBusy = true;
		try {
			await Promise.all([reloadLibrary(), loadTrash()]);
			cur.status = `Switched to ${currentWorkspace.name}.`;
		} catch (e) {
			cur.fail((e as Error).message);
		} finally {
			libBusy = false;
		}
	}

	async function saveWorkspaceName(name: string) {
		if (wsDialog === 'create') {
			const w = await api.createWorkspace(name);
			await loadWorkspaces();
			await switchWorkspace(w.id);
			cur.status = `Created ${w.name}. Its source artwork folder is ${w.sourceDir}.`;
		} else {
			const w = await api.renameWorkspace(workspace, name);
			await loadWorkspaces();
			cur.status = `Renamed to ${w.name}.`;
		}
	}

	/** Opens the warning for deleting the current workspace; Default and a workspace with a task running are refused. */
	function askDeleteWorkspace() {
		const c = cur;
		if (workspace === 'default') {
			c.fail("Default can't be deleted: there must always be one workspace.");
			return;
		}
		if (c.working) {
			c.fail(`Wait for the ${c.busy === 'generate' ? 'image' : 'cleanup'} running in ${currentWorkspace.name} to finish before deleting it.`);
			return;
		}
		wsConfirm = { kind: 'trash', workspace: currentWorkspace, results: items.length };
	}

	/** Moves the current workspace and its results to the trash, clears its draft, and goes to Default. */
	async function trashWorkspaceNow(w: Workspace) {
		const { results } = await api.trashWorkspace(w.id);
		const old = composers.get(w.id);
		if (old) discardUnsaved(old);
		composers.delete(w.id);
		clearTimeout(saveTimers.get(w.id));
		try {
			localStorage.removeItem(`draft:${w.id}`);
		} catch {
			// Storage can be unavailable; then there was no saved draft either.
		}
		libBusy = true;
		try {
			await loadWorkspaces();
			rememberWorkspace(workspace);
			await Promise.all([reloadLibrary(), loadTrash()]);
		} finally {
			libBusy = false;
		}
		cur.status = `Deleted "${w.name}" and moved its ${results} result${results === 1 ? '' : 's'} to the trash. Restore it from All trash.`;
		cur.error = '';
	}

	async function restoreWorkspaceNow(w: Workspace) {
		const c = cur;
		libBusy = true;
		c.error = '';
		try {
			const { results } = await api.restoreWorkspace(w.id);
			await loadWorkspaces();
			await Promise.all([reloadLibrary(), loadTrash()]);
			c.status = `Restored "${w.name}" with ${results} result${results === 1 ? '' : 's'}.`;
		} catch (e) {
			c.fail(`Could not restore "${w.name}": ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}

	/** Deletes a trashed workspace and its results for good; its source folder stays on disk. */
	async function deleteWorkspaceForeverNow(w: Workspace) {
		const { results, sourceDir: dir } = await api.deleteWorkspaceForever(w.id);
		libBusy = true;
		try {
			await loadWorkspaces();
			await loadTrash();
		} finally {
			libBusy = false;
		}
		cur.status = `Permanently deleted "${w.name}" and its ${results} result${results === 1 ? '' : 's'}. Its source folder, ${dir}, was left in your library folder.`;
		cur.error = '';
	}

	// Grid or list, remembered per view in this browser.
	let libraryLayout = $state<'grid' | 'list'>('grid');
	let trashLayout = $state<'grid' | 'list'>('grid');

	function readLayout(key: string): 'grid' | 'list' {
		try {
			return localStorage.getItem(key) === 'list' ? 'list' : 'grid';
		} catch {
			return 'grid';
		}
	}

	function saveLayout(key: string, value: 'grid' | 'list') {
		try {
			localStorage.setItem(key, value);
		} catch {
			// Storage can be unavailable; the choice still applies for this visit.
		}
	}

	/** Restores or deletes a trashed result in its own workspace, which in All trash may not be the current one. */
	async function postTrashAction(action: 'restore' | 'delete', item: LibraryItem): Promise<string | null> {
		const ws = item.workspace ?? workspace;
		let restoredWorkspace: string | null = null;
		if (action === 'restore') ({ restoredWorkspace } = await api.restoreResult(ws, item.id));
		else await api.deleteForever(ws, item.id);
		// A result restored from the old trash/ folder moved, and a deleted one is gone, so their shown copies go.
		forgetImages([...item.files, ...item.files.map((f) => f.replace(/^trash\//, ''))]);
		return restoredWorkspace;
	}

	async function restore(item: LibraryItem) {
		const c = cur;
		libBusy = true;
		c.error = '';
		const home = item.workspace && item.workspace !== workspace ? ` of ${workspaces.find((w) => w.id === item.workspace)?.name ?? 'its workspace'}` : '';
		try {
			const restoredWorkspace = await postTrashAction('restore', item);
			if (restoredWorkspace) await loadWorkspaces();
			await Promise.all([reloadLibrary(), loadTrash()]);
			c.status = restoredWorkspace
				? `Restored "${restoredWorkspace}", which was in the trash, so ${item.title ? `"${item.title}"` : 'the result'} could go back to its Library. Its other results are still in its Trash.`
				: `Restored ${item.title ? `"${item.title}"` : 'the result'} to the Library${home}.`;
			await tick();
			mainEl?.focus();
		} catch (e) {
			c.fail(`Could not restore: ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}

	async function askDeleteForever(item: LibraryItem) {
		deleteReturnFocus = document.activeElement as HTMLElement | null;
		forgetTarget = item;
		await tick();
		forgetDialog?.showModal();
		forgetDialog?.querySelector<HTMLButtonElement>('[data-cancel]')?.focus();
	}

	async function deleteForeverNow() {
		const item = forgetTarget;
		const c = cur;
		forgetDialog?.close();
		if (!item) return;
		libBusy = true;
		c.error = '';
		try {
			await postTrashAction('delete', item);
			await loadTrash();
			c.status = `Permanently deleted ${item.title ? `"${item.title}"` : 'the result'}.`;
			await tick();
			mainEl?.focus();
		} catch (e) {
			c.fail(`Could not delete: ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}

	function formatBytes(n: number): string {
		if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
		return `${(n / (1024 * 1024)).toFixed(1)} MB`;
	}

	async function askEmptyTrash() {
		confirmEmpty = true;
		await tick();
		emptyDialog?.showModal();
		// Start on Cancel so pressing Enter right away can't delete anything.
		emptyDialog?.querySelector<HTMLButtonElement>('[data-cancel]')?.focus();
	}

	async function emptyTrashNow() {
		const c = cur;
		emptyDialog?.close();
		libBusy = true;
		c.error = '';
		try {
			const gone = trash.items.flatMap((t) => t.files);
			const body = await api.emptyTrash(c.workspace);
			forgetImages(gone);
			c.status = `Permanently deleted ${body.results} result${body.results === 1 ? '' : 's'} from the trash.`;
			await loadTrash();
		} catch (e) {
			c.fail(`Could not empty the trash: ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}

	/** What emptying All trash will delete, while its warning is open. */
	let emptyAll = $state<{ results: number; files: number; bytes: number; workspaces: string[] } | null>(null);

	async function askEmptyAllTrash() {
		try {
			emptyAll = await api.allTrashSummary();
		} catch (e) {
			cur.fail(`Could not read the trash: ${(e as Error).message}`);
		}
	}

	/** Empties All trash; a thrown error stays in the warning. */
	async function emptyAllTrashNow() {
		const c = cur;
		const gone = allTrash.flatMap((t) => t.files);
		libBusy = true;
		try {
			const body = await api.emptyAllTrash();
			forgetImages(gone);
			const n = body.workspaces.length;
			c.status = `Permanently deleted ${body.results} result${body.results === 1 ? '' : 's'}${n ? ` and ${n} deleted workspace${n === 1 ? '' : 's'}` : ''} from the trash.`;
			c.error = '';
			await loadWorkspaces();
			await loadTrash();
		} finally {
			libBusy = false;
		}
	}

	// Seconds elapsed while the current workspace's cleanup or generation runs, for the progress indicators.
	let now = $state(Date.now());
	$effect(() => {
		if (!cur.working) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});
	const elapsed = $derived(cur.startedAt === null ? 0 : Math.max(0, Math.floor((now - cur.startedAt) / 1000)));

	const ticketProgress = $derived(
		cur.busy === 'generate' ? { label: 'Generating', seconds: elapsed } : cur.busy === 'cleanup' && cur.draft ? { label: 'Revising prompt', seconds: elapsed } : null
	);

	const model = $derived(models.find((m) => m.id === cur.target));
	const maxRefs = $derived(model?.supported_parameters.input_references?.type === 'range' ? model.supported_parameters.input_references.max : 0);
	const aspectValues = $derived(enumValues('aspect_ratio'));
	const resolutionValues = $derived(enumValues('resolution'));
	const roles = $derived(new Map<string, DraftReference>((cur.draft?.references ?? []).map((r) => [r.id, r])));
	/** The current workspace's Studio is busy, or the Library is changing. */
	const isBusy = $derived(cur.busy !== '' || libBusy);

	// Buttons are disabled while busy, which drops keyboard focus to <body>. When the work ends,
	// put focus back on the control that started it, unless something else has taken focus since.
	let focusBeforeBusy: HTMLElement | null = null;
	let focusFor: Composer | null = null;
	$effect.pre(() => {
		const c = cur;
		const busyNow = isBusy;
		// A switch to another workspace isn't the end of a task.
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

	function enumValues(name: string, modelId = cur.target): string[] {
		const spec = models.find((m) => m.id === modelId)?.supported_parameters[name];
		return spec?.type === 'enum' ? spec.values.map(String) : [];
	}

	// ---------- Views (Studio / Library), kept in the URL hash ----------

	let view = $state<'studio' | 'library' | 'trash' | 'usage' | 'alltrash'>('studio');
	let mainEl = $state<HTMLElement>();

	function readHash() {
		const views = { '#library': 'library', '#trash': 'trash', '#usage': 'usage', '#all-trash': 'alltrash' } as const;
		view = views[location.hash as keyof typeof views] ?? 'studio';
	}

	async function onHashChange() {
		readHash();
		cur.status = '';
		cur.error = '';
		await tick();
		toTop();
		mainEl?.focus({ preventScroll: true });
	}

	/** A new page starts at its top. On phones the whole page scrolls; wider layouts scroll each column. */
	function toTop() {
		window.scrollTo(0, 0);
	}

	onMount(async () => {
		loadPanelWidths();
		readHash();
		libraryLayout = readLayout('layout:library');
		trashLayout = readLayout('layout:trash');
		try {
			useWorkspace(localStorage.getItem(WORKSPACE_KEY) ?? 'default');
		} catch {
			// Storage can be unavailable; Default is used.
		}
		const failures: string[] = [];
		try {
			await loadWorkspaces();
		} catch (e) {
			useWorkspace('default');
			failures.push((e as Error).message);
		}
		sourceDir = currentWorkspace.sourceDir;
		// The library comes from the folder and the models from OpenRouter; offline, the library still shows.
		const [m, lib, cm] = await Promise.allSettled([api.models(), api.library(workspace), api.cleanupModels()]);
		if (lib.status === 'fulfilled') items = lib.value.items;
		// Without the cleanup list the picker shows only the free chain; cleanup itself still works.
		if (cm.status === 'fulfilled') cleanupModels = cm.value;
		if (m.status === 'fulfilled') {
			models = [...m.value.models].sort((a, b) => a.name.localeCompare(b.name));
			chain = m.value.chain;
			for (const c of composers.values()) if (!c.target) c.target = chain[0];
		}
		failures.push(...[m, lib].filter((r) => r.status === 'rejected').map((r) => ((r as PromiseRejectedResult).reason as Error).message));
		if (failures.length) cur.fail(failures.join(' '));
		loadTrash();
		libBusy = false;
	});

	/** Reloads the current workspace's Library, unless the workspace changed while it loaded. */
	async function reloadLibrary() {
		const ws = workspace;
		const next = (await api.library(ws)).items;
		if (ws === workspace) items = next;
	}

	/** After a task saves a result, the Library on screen is reloaded only if it's that task's workspace. */
	async function reloadLibraryFor(c: Composer) {
		if (c.workspace === workspace) await reloadLibrary();
	}

	// ---------- References ----------

	function addRef(c: Composer, info: RefInfo, preview: string, label: string) {
		if (c.refs.some((r) => r.id === info.id)) return;
		c.refs = [...c.refs, { id: info.id, path: info.path, preview, label }];
	}

	async function addFiles(files: File[]) {
		const c = cur;
		const images = files.filter(isImageFile);
		const skipped = files.length - images.length;
		if (images.length === 0) {
			c.fail('Those files are not PNG, JPEG, WebP or GIF images.');
			return;
		}
		c.busy = 'upload';
		c.error = '';
		c.status = `Adding ${images.length} image${images.length === 1 ? '' : 's'}…`;
		try {
			for (const file of images) {
				const info = await api.addRefFile(file);
				addRef(c, info, await makePreview(file), file.name);
			}
			c.status = `Added ${images.length} image${images.length === 1 ? '' : 's'}.${skipped ? ` Skipped ${skipped} file${skipped === 1 ? '' : 's'} that were not images.` : ''}`;
			await refreshPreview(c);
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
		}
	}

	// The source folder list is always shown, so it follows the current workspace.
	$effect(() => {
		workspace;
		untrack(() => loadSource());
	});

	/** Lists the current workspace's source folder; also run when the window regains focus, after adding files in Explorer. */
	async function loadSource() {
		const ws = workspace;
		try {
			const r = await api.sourceFiles(ws);
			if (ws === workspace) ({ dir: sourceDir, files: sourceFiles } = r);
		} catch (e) {
			cur.fail((e as Error).message);
		}
	}

	async function addSource(name: string) {
		const c = cur;
		c.busy = 'upload';
		c.error = '';
		try {
			const info = await api.addSourceRef(c.workspace, name);
			const blob = await api.readImage(info.path);
			addRef(c, info, await makePreview(blob), name);
			c.status = `Added ${name}.`;
			await refreshPreview(c);
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
		}
	}

	async function moveRef(i: number, by: -1 | 1) {
		const c = cur;
		const next = [...c.refs];
		[next[i], next[i + by]] = [next[i + by], next[i]];
		c.refs = next;
		c.status = `Moved image to position ${i + by + 1}.`;
		await refreshPreview(c);
	}

	async function removeRef(i: number) {
		const c = cur;
		const label = c.refs[i].label;
		c.refs = c.refs.filter((_, k) => k !== i);
		c.status = `Removed ${label}.`;
		await refreshPreview(c);
	}

	function onPaste(e: ClipboardEvent) {
		const files = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
		if (files.length === 0) return;
		e.preventDefault();
		addFiles(files);
	}

	// ---------- Cleanup ----------

	async function runCleanup(extra: { instructions?: string; previous?: Draft } = {}) {
		const c = cur;
		if (!c.idea.trim() && c.refs.length === 0) {
			c.fail('Type an idea or add at least one reference first.');
			return;
		}
		c.busy = 'cleanup';
		c.startedAt = Date.now();
		c.error = '';
		c.cleanupFailure = null;
		c.status = extra.instructions ? 'Revising the prompt…' : 'Cleaning up your idea…';
		try {
			// References restored from a saved draft may still be waiting for their previews.
			for (const r of c.refs.filter((x) => !x.preview)) {
				const preview = await makePreview(await api.readImage(r.path));
				c.refs = c.refs.map((x) => (x.id === r.id ? { ...x, preview } : x));
			}
			const rs = c.refining ? c.refineState : null;
			const chosen = cleanupChoice;
			const res: CleanupResult = await api.cleanup({
				idea: c.idea,
				refs: c.refs.map((r) => ({ id: r.id, preview: r.preview })),
				targetModel: c.target,
				cleanupModel: chosen,
				...(rs ? { refine: { ref: rs.id, pins: rs.pins } } : {}),
				...extra
			});
			if (!res.ok) {
				c.cleanupFailure = { message: res.message, attempts: res.attempts };
				c.status = '';
				c.error = `${res.message} No image was paid for.`;
				return;
			}
			c.draft = rs ? applyRefine(res.draft, rs.id, rs.seq, rs.pins) : res.draft;
			c.cleanupModel = res.model;
			c.override = null;
			const ready = res.cached ? 'Prompt ready (same input as before, so the saved draft was reused).' : 'Prompt ready. Check the work ticket.';
			c.status = res.model !== chosen ? `${chosen} didn't answer, so ${res.model} wrote the prompt. ${ready}` : ready;
			await refreshPreview(c, true);
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
			c.startedAt = null;
		}
	}

	function useAsIs() {
		const c = cur;
		c.draft = { prompt: c.idea.trim(), references: c.refs.map((r) => ({ id: r.id, role: 'other', note: '' })), suggested: {}, questions: [] };
		c.cleanupModel = null;
		c.override = null;
		c.cleanupFailure = null;
		c.error = '';
		c.status = 'Using your text as the prompt.';
		refreshPreview(c, true);
	}

	function revise(instructions: string) {
		const c = cur;
		if (!c.draft) return;
		runCleanup({ instructions, previous: { ...c.draft, prompt: c.override !== null ? stripReferenceLines(c.override) : c.draft.prompt } });
	}

	// ---------- Review ----------

	function requestBody(c: Composer) {
		return {
			idea: c.idea,
			draft: $state.snapshot(c.draft)!,
			ui: { ...(c.aspect ? { aspect_ratio: c.aspect } : {}), ...(c.resolution ? { resolution: c.resolution } : {}) },
			...(c.override !== null ? { promptOverride: c.override } : {}),
			refIds: c.refs.map((r) => r.id),
			cleanupModel: c.cleanupModel,
			model: c.target,
			parentId: c.refining ? resultKey(c.refining) : null,
			workspace: c.workspace
		};
	}

	async function refreshPreview(c: Composer, alreadyBusy = false) {
		if (!c.draft) return;
		const prev = c.busy;
		if (!alreadyBusy) c.busy = 'preview';
		try {
			c.preview = await api.preview(requestBody(c));
		} catch (e) {
			c.preview = null;
			c.fail(`Could not prepare the request: ${(e as Error).message}`);
		} finally {
			if (!alreadyBusy) c.busy = prev === 'preview' ? '' : prev;
		}
	}

	async function onSettingChange() {
		await refreshPreview(cur);
	}

	function refsLabel(m: ModelInfo): string {
		const spec = m.supported_parameters.input_references;
		const max = spec?.type === 'range' ? spec.max : 0;
		return max ? `${max} refs` : 'no refs';
	}

	/** Dollars per million tokens, as OpenRouter lists them per token. */
	function priceLabel(m: CleanupModelInfo): string {
		if (m.free) return 'Free';
		const perM = (usd: number) => `$${+(usd * 1e6).toFixed(2)}`;
		return `${perM(m.pricing.prompt)} in, ${perM(m.pricing.completion)} out per million tokens`;
	}

	/** The free chain is always offered, even when the full list couldn't be loaded; so is a saved choice no longer listed. */
	const cleanupOptions = $derived.by(() => {
		const known = new Set(cleanupModels.map((m) => m.id));
		const extra = [...CLEANUP_CHAIN, cleanupChoice]
			.filter((id, i, all) => !known.has(id) && all.indexOf(id) === i)
			.map((id) => ({ id, name: id, free: id.endsWith(':free'), pricing: { prompt: 0, completion: 0 } }));
		return [...cleanupModels, ...extra];
	});

	/** Shows the new choice at once, like the image model picker, and puts the old one back if saving fails. */
	async function setCleanupModel(id: string) {
		const c = cur;
		const before = workspaces;
		const chosen = id === CLEANUP_CHAIN[0] ? '' : id;
		workspaces = workspaces.map((w) => {
			if (w.id !== c.workspace) return w;
			const { cleanupModel: _old, ...rest } = w;
			return chosen ? { ...rest, cleanupModel: chosen } : rest;
		});
		try {
			await api.setWorkspaceCleanupModel(c.workspace, chosen);
			const name = cleanupOptions.find((m) => m.id === id)?.name ?? id;
			c.status = `Prompt cleanup in this workspace now starts with ${name}.`;
		} catch (e) {
			workspaces = before;
			c.fail((e as Error).message);
		}
	}

	async function onTargetChange() {
		const c = cur;
		const keep = (v: string, values: string[]) => (values.includes(v) ? v : '');
		c.aspect = keep(c.aspect, enumValues('aspect_ratio', c.target));
		c.resolution = keep(c.resolution, enumValues('resolution', c.target));
		await refreshPreview(c);
	}

	function saveEdit(text: string | null) {
		const c = cur;
		c.override = text;
		c.status = text === null ? 'Back to the cleaned-up prompt.' : 'Prompt edited. Send will use your text word for word.';
		refreshPreview(c);
	}

	// ---------- Generate ----------

	/** Sends the current workspace's ticket. The task keeps its Composer, so it finishes in that workspace after a switch. */
	async function send(modelId = cur.target, c = cur) {
		if (!c.draft) return;
		c.busy = 'generate';
		c.startedAt = Date.now();
		c.error = '';
		const name = models.find((m) => m.id === modelId)?.name ?? modelId;
		c.status = `Generating with ${name}. This can take a minute…`;
		try {
			const res: GenerateResult = await api.generate({ ...requestBody(c), model: modelId });
			const failures = res.attempts.map((a) => `${a.model}: ${a.error}`);
			if (res.kind === 'done') {
				await reloadLibraryFor(c);
				const used = res.sidecar.model.split('/').pop();
				const cost = res.sidecar.costUsd === null ? 'Cost not reported' : `Cost ${formatUsd(res.sidecar.costUsd)}`;
				c.status = `Saved ${res.sidecar.files.length} image${res.sidecar.files.length === 1 ? '' : 's'} from ${used}. ${cost}.${res.attempts.length ? ` ${res.attempts.length} model${res.attempts.length === 1 ? '' : 's'} failed first and were skipped.` : ''}`;
				await refreshPreview(c);
			} else if (res.kind === 'fallback') {
				c.status = '';
				c.fallback = { options: res.options, failures };
			} else if (res.kind === 'unsaved') {
				showUnsaved(c, res.unsaved, res.message);
			} else {
				c.fail(`${res.message}${failures.length ? ` (${failures.join(' | ')})` : ''}`);
			}
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
			c.startedAt = null;
		}
	}

	// ---------- A paid image that couldn't be saved ----------

	function showUnsaved(c: Composer, result: UnsavedResult, message: string) {
		discardUnsaved(c);
		const base = outputBaseName(result.meta.title, result.meta.model, new Date());
		const images = result.images.map((img, i) => {
			const ext = sniffImage(img.bytes) ?? 'png';
			const blob = new Blob([img.bytes as Uint8Array<ArrayBuffer>], { type: MIME[ext] });
			return { url: URL.createObjectURL(blob), name: result.images.length === 1 ? `${base}.${ext}` : `${base}-${i + 1}.${ext}` };
		});
		c.unsaved = { result, message, images };
		c.fail(message);
	}

	async function retrySave() {
		const c = cur;
		if (!c.unsaved) return;
		c.busy = 'generate';
		c.error = '';
		c.status = 'Saving the image again…';
		try {
			const sidecar = await api.saveUnsaved(c.unsaved.result);
			discardUnsaved(c);
			await reloadLibraryFor(c);
			c.status = `Saved ${sidecar.files.length} image${sidecar.files.length === 1 ? '' : 's'} to the library folder.`;
		} catch (e) {
			c.fail(`Still couldn't save it: ${(e as Error).message} You can download it instead.`);
		} finally {
			c.busy = '';
		}
	}

	function discardUnsaved(c: Composer = cur) {
		for (const img of c.unsaved?.images ?? []) URL.revokeObjectURL(img.url);
		c.unsaved = null;
	}

	function warnBeforeLeaving(e: BeforeUnloadEvent) {
		// The browser shows its own "Leave site?" prompt: a running task or an unsaved image would be lost.
		if ([...composers.values()].some((c) => c.working || c.unsaved)) e.preventDefault();
	}

	async function closeFallback() {
		cur.fallback = null;
		await tick();
		sendButton?.focus();
	}

	async function pickFallback(id: string) {
		const c = cur;
		c.fallback = null;
		c.target = id;
		await tick();
		sendButton?.focus();
		await send(id, c);
	}

	// ---------- Library ----------

	async function reuse(item: LibraryItem) {
		const c = cur;
		c.busy = 'loading';
		c.error = '';
		try {
			c.idea = item.idea;
			const loaded: ClientRef[] = [];
			for (const r of item.refs) {
				const blob = await api.readImage(r.path);
				loaded.push({ id: r.id, path: r.path, preview: await makePreview(blob), label: `Reference ${loaded.length + 1}` });
			}
			c.refs = loaded;
			if (models.some((m) => m.id === item.model)) c.target = item.model;
			c.aspect = item.settings.aspect_ratio ?? '';
			c.resolution = item.settings.resolution ?? '';
			c.draft = null;
			c.preview = null;
			c.override = null;
			c.refining = null;
			c.refineState = null;
			c.reviseSignal = 0;
			c.status = 'Loaded the idea, references and settings. Clean up to make a new work ticket.';
			if (view !== 'studio') history.pushState(null, '', '#studio');
			view = 'studio';
			await tick();
			ideaArea?.focus();
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
		}
	}

	/** Loads a result as the image to edit, keeps its prompt and settings, and asks what should change. */
	async function refine(item: LibraryItem) {
		const c = cur;
		c.busy = 'loading';
		c.error = '';
		try {
			const out = await api.addOutputRef(c.workspace, item.files[0]);
			const outBlob = await api.readImage(item.files[0], item.sha256?.[0]);
			const loaded: ClientRef[] = [{ id: out.id, path: out.path, preview: await makePreview(outBlob), label: `Result #${item.seq}` }];
			for (const r of item.refs) {
				if (r.id === out.id) continue;
				const blob = await api.readImage(r.path);
				loaded.push({ id: r.id, path: r.path, preview: await makePreview(blob), label: `Reference ${loaded.length}` });
			}
			c.refs = loaded;
			c.idea = item.idea;
			if (models.some((m) => m.id === item.model)) c.target = item.model;
			c.aspect = item.settings.aspect_ratio ?? '';
			c.resolution = item.settings.resolution ?? '';
			// Pins carry over while you keep refining one series; another series starts from the defaults.
			const pins = c.refineState?.seriesId === item.rootId ? c.refineState.pins : [...DEFAULT_PINS];
			c.refineState = { id: out.id, seq: item.seq, seriesId: item.rootId, pins };
			c.draft = applyRefine(
				{
					...(item.title ? { title: item.title } : {}),
					prompt: stripReferenceLines(item.prompt),
					references: loaded.map((r) => ({ id: r.id, role: 'other' as const, note: '' })),
					suggested: {},
					questions: []
				},
				out.id,
				item.seq,
				pins
			);
			c.cleanupModel = item.cleanupModel;
			c.override = null;
			c.cleanupFailure = null;
			c.refining = item;
			c.status = `Refining result #${item.seq}. Say what should change, or Send to try it again as is.`;
			if (view !== 'studio') history.pushState(null, '', '#studio');
			view = 'studio';
			await refreshPreview(c, true);
			c.reviseSignal += 1;
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
		}
	}

	function stopRefining() {
		cur.refining = null;
		cur.refineState = null;
		cur.status = 'No longer refining. New results start their own series.';
	}

	async function togglePin(aspect: Aspect) {
		const c = cur;
		const rs = c.refineState;
		if (!rs) return;
		const pinned = rs.pins.includes(aspect);
		const pins = orderPins(pinned ? rs.pins.filter((a) => a !== aspect) : [...rs.pins, aspect]);
		c.refineState = { ...rs, pins };
		if (c.draft) c.draft = applyRefine(c.draft, rs.id, rs.seq, pins);
		const label = ASPECT_INFO[aspect].label;
		const parts = [pinned ? `${label} unpinned.` : `${label} pinned.`];
		if (!pinned && c.draft) parts.push(`Revise the prompt to describe it in detail${cleanupIsFree ? ' (free)' : ''}.`);
		if (c.override !== null) parts.push("Your edited prompt is used as typed, so its Keep and Image lines weren't changed.");
		c.status = parts.join(' ');
		await refreshPreview(c);
	}

	async function askDelete(item: LibraryItem) {
		deleteReturnFocus = document.activeElement as HTMLElement | null;
		deleteTarget = item;
		await tick();
		deleteDialog?.showModal();
	}

	async function confirmDelete() {
		const item = deleteTarget;
		const c = cur;
		deleteDialog?.close();
		if (!item) return;
		libBusy = true;
		c.error = '';
		try {
			await api.trashResult(c.workspace, item.id);
			forgetImages(item.files);
			if (c.refining?.id === item.id) {
				c.refining = null;
				c.refineState = null;
			}
			await Promise.all([reloadLibrary(), loadTrash()]);
			c.status = 'Moved to the Trash. Restore it from the Trash view.';
			await tick();
			mainEl?.focus();
		} catch (e) {
			c.fail(`Could not delete: ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}
</script>

<svelte:window onpaste={onPaste} onhashchange={onHashChange} onbeforeunload={warnBeforeLeaving} onfocus={() => view === 'studio' && loadSource()} bind:innerWidth={viewportWidth} />

<div
	class="shell"
	class:library={view !== 'studio'}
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
		oncommit={() => writeWidth(storage(), SIDEBAR_WIDTH_KEY, sideNow)}
	/>
	{#if view === 'studio'}
		<ResizeHandle
			label="Resize work ticket"
			controls="ticket-rail"
			edge="right"
			width={railNow}
			min={railLimits.min}
			max={railLimits.max}
			onresize={(px) => (railWidth = px)}
			oncommit={() => writeWidth(storage(), RAIL_WIDTH_KEY, railNow)}
		/>
	{/if}
	<div class="side" id="sidebar-panel">
		<Sidebar
			{view}
			libraryCount={items.length}
			trashCount={trash.results}
			allTrashCount={allTrash.length}
			{workspaces}
			current={workspace}
			switchDisabled={libBusy}
			{working}
			onswitch={switchWorkspace}
			oncreate={() => (wsDialog = 'create')}
			onrename={() => (wsDialog = 'rename')}
			ondelete={askDeleteWorkspace}
			{folderName}
			settingsDisabled={anyTaskRunning || libBusy}
			{onsettings}
		/>
	</div>

	<div class="center">
		<main class="main" bind:this={mainEl} tabindex="-1" aria-labelledby="view-h">
			<header class="view-head">
				<div class="view-head-grid">
					<h1 id="view-h">
						{#if view === 'studio' || view === 'library' || view === 'trash'}<span class="ws-crumb">{currentWorkspace.name}<span aria-hidden="true">&nbsp;/</span><span class="visually-hidden"> workspace, </span></span>{/if}{({ studio: 'Studio', library: 'Library', trash: 'Trash', usage: 'Usage', alltrash: 'All trash' })[view]}
					</h1>
					{#if view === 'studio' || view === 'library'}
						<div class="head-actions">
							<WorkspaceActions
								name={currentWorkspace.name}
								isDefault={workspace === 'default'}
								disabled={libBusy}
								onrename={() => (wsDialog = 'rename')}
								ondelete={askDeleteWorkspace}
							/>
						</div>
					{/if}
				</div>
			</header>

			{#if view === 'studio'}
				{#if cur.unsaved}
					<section class="panel unsaved" aria-labelledby="unsaved-h">
						<h2 id="unsaved-h" class="panel-title">Not saved yet</h2>
						<div class="unsaved-body">
							{#each cur.unsaved.images as img (img.url)}
								<img src={img.url} alt={cur.unsaved.result.meta.prompt} />
							{/each}
							<p class="hint">
								This image was paid for{cur.unsaved.result.meta.costUsd !== null ? ` (${formatUsd(cur.unsaved.result.meta.costUsd)})` : ''} but isn't in your library folder. It stays here until you save or download it, or leave this page.
							</p>
						</div>
						<div class="row">
							<button class="btn primary" type="button" disabled={isBusy} onclick={retrySave}>Try saving again</button>
							{#each cur.unsaved.images as img, i (img.url)}
								<a class="btn" href={img.url} download={img.name}>Download{cur.unsaved.images.length > 1 ? ` image ${i + 1}` : ''}</a>
							{/each}
							<button class="btn" type="button" disabled={isBusy} onclick={() => discardUnsaved()}>Discard</button>
						</div>
					</section>
				{/if}
				{#if cur.refining}
					<section class="panel refining" aria-label="Refining">
						<img src={libUrl(cur.refining.files[0], cur.refining.sha256?.[0])} alt="" />
						<p>
							<strong>Refining result #{cur.refining.seq}{cur.refining.title ? `: ${cur.refining.title}` : ''}</strong>
							<span class="hint">
								Series so far: {cur.refining.seriesSize} image{cur.refining.seriesSize === 1 ? '' : 's'}, <span class="mono">{formatUsd(cur.refining.seriesCost)}</span>{#if cur.refining.seriesTokens}, <span class="mono">{cur.refining.seriesTokens.toLocaleString()}</span> tokens{/if}. New images join it as versions refined from #{cur.refining.seq}.
							</span>
						</p>
						<button class="btn small" type="button" disabled={isBusy} onclick={stopRefining}>Stop refining</button>
						{#if cur.refineState}
							{@const pins = cur.refineState.pins}
							<div class="pins" role="group" aria-labelledby="pins-h" aria-describedby="pins-mode">
								<span class="pins-h" id="pins-h">Keep from #{cur.refineState.seq}</span>
								<span class="pin-list">
									{#each ASPECTS as a (a)}
										<button class="pin" type="button" aria-pressed={pins.includes(a)} title={ASPECT_INFO[a].hint} disabled={isBusy} onclick={() => togglePin(a)}>
											{#if pins.includes(a)}<Icon name="pin" size={14} />{/if}{ASPECT_INFO[a].label}
										</button>
									{/each}
								</span>
								<span class="hint" id="pins-mode">
									{#if keepsLayout(pins)}
										Composition, camera and setting are pinned, so #{cur.refineState.seq} is edited in place.
									{:else if pins.length}
										A new picture that keeps the pinned parts; everything else follows your instructions.
									{:else}
										Nothing pinned: #{cur.refineState.seq} is only a loose reference.
									{/if}
								</span>
							</div>
						{/if}
					</section>
				{/if}
				<section class="panel settings" aria-label="Model settings">
					<div class="field model">
						<label for="model">Image model</label>
						<ModelPicker
							id="model"
							{models}
							{chain}
							bind:value={cur.target}
							detail={refsLabel}
							chainHeading="Nano Banana chain (auto fallback)"
							placeholder="Search 70+ image models"
							listLabel="Show all image models"
							disabled={isBusy || models.length === 0}
							onchange={onTargetChange}
						/>
					</div>
					<label class="field" for="aspect">
						Aspect
						<span class="select">
							<select id="aspect" bind:value={cur.aspect} disabled={isBusy || aspectValues.length === 0} onchange={onSettingChange}>
								<option value="">{aspectValues.length ? 'Auto' : 'Not offered'}</option>
								{#each aspectValues as v (v)}<option value={v}>{v}</option>{/each}
							</select>
							<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
						</span>
					</label>
					<label class="field" for="resolution">
						Resolution
						<span class="select">
							<select id="resolution" bind:value={cur.resolution} disabled={isBusy || resolutionValues.length === 0} onchange={onSettingChange}>
								<option value="">{resolutionValues.length ? 'Auto' : 'Not offered'}</option>
								{#each resolutionValues as v (v)}<option value={v}>{v}</option>{/each}
							</select>
							<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
						</span>
					</label>
					{#if cur.target && !chain.includes(cur.target)}
						<p class="hint wide">This model is outside the Nano Banana chain, so it is tried on its own with no automatic fallback.</p>
					{/if}
					<div class="field model cleanup-field">
						<label for="cleanup-model">Prompt cleanup model</label>
						<ModelPicker
							id="cleanup-model"
							models={cleanupOptions}
							chain={CLEANUP_CHAIN}
							value={cleanupChoice}
							detail={priceLabel}
							chainHeading="Free chain (fallback when your choice fails)"
							placeholder="Search models that read images"
							listLabel="Show all prompt cleanup models"
							disabled={isBusy}
							onchange={setCleanupModel}
						/>
					</div>
					<p class="hint cleanup-hint">
						{#if cleanupIsFree}
							Free. Used for this workspace; the free chain takes over if it fails.
						{:else}
							Paid: {cleanupChoiceInfo ? priceLabel(cleanupChoiceInfo) : 'price unknown'}. Each cleanup is logged in Usage; the free chain takes over if it fails.
						{/if}
					</p>
				</section>

				<section class="panel" aria-labelledby="idea-h">
					<div class="panel-head">
						<h2 id="idea-h" class="panel-title">Your idea</h2>
						<span class="hint">Rough is fine; the cleanup model writes the full prompt.</span>
					</div>
					<label class="visually-hidden" for="idea">Your idea</label>
					<textarea id="idea" bind:this={ideaArea} bind:value={cur.idea} rows="4" placeholder="e.g. a red fox curled up in snow at dusk, woodblock print style"></textarea>
					<div class="row">
						<button class="btn primary" type="button" disabled={isBusy} onclick={() => runCleanup()}>
							{#if cur.busy === 'cleanup'}<Progress label={cur.draft ? 'Revising prompt' : 'Cleaning up'} seconds={elapsed} />{:else}Clean up prompt{/if}
						</button>
						{#if cur.busy === 'cleanup'}<span class="hint">Cleanup usually takes 5 to 30 seconds.</span>{/if}
					</div>

					{#if cur.cleanupFailure}
						<div class="failure">
							<p>The free cleanup models could not write a prompt. You can send your own text instead.</p>
							<details>
								<summary>What went wrong</summary>
								<ul>
									{#each cur.cleanupFailure.attempts as a (a.model)}<li><span class="mono">{a.model}</span>: {a.error}</li>{/each}
								</ul>
							</details>
							<div class="row">
								<button class="btn" type="button" disabled={!cur.idea.trim()} onclick={useAsIs}>Use my text as-is</button>
								<button class="btn" type="button" onclick={() => runCleanup()}>Try again</button>
							</div>
						</div>
					{/if}
				</section>

				<References
					refs={cur.refs}
					{roles}
					{maxRefs}
					{sourceFiles}
					{sourceDir}
					{folderName}
					busy={isBusy}
					onfiles={addFiles}
					onsource={addSource}
					onmove={moveRef}
					onremove={removeRef}
				/>
			{:else if view === 'usage'}
				<UsageView bind:workspace={usageWorkspace} />
			{:else if view === 'alltrash'}
				{#if allTrash.length || trashedWorkspaces.length}
					<div class="panel empty-bar">
						<p class="hint">Emptying all trash permanently deletes every result below and every deleted workspace. Source folders stay in your library folder.</p>
						<button class="btn small danger" type="button" disabled={isBusy} onclick={askEmptyAllTrash}>Empty trash</button>
					</div>
				{/if}
				{#if trashedWorkspaces.length}
					<section class="panel" aria-labelledby="gone-ws-h">
						<h2 id="gone-ws-h" class="panel-title">Deleted workspaces</h2>
						<ul class="gone-ws">
							{#each trashedWorkspaces as t (t.workspace.id)}
								<li>
									<p>
										<strong>{t.workspace.name}</strong>
										<span class="hint">Deleted {new Date(t.workspace.trashedAt!).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, {t.results} result{t.results === 1 ? '' : 's'}</span>
									</p>
									<div class="row">
										<button class="btn small accent" type="button" disabled={isBusy} onclick={() => restoreWorkspaceNow(t.workspace)}>Restore workspace<span class="visually-hidden"> {t.workspace.name}</span></button>
										<button class="btn small danger" type="button" disabled={isBusy} onclick={() => (wsConfirm = { kind: 'forever', workspace: t.workspace, results: t.results })}>Delete forever<span class="visually-hidden"> {t.workspace.name}</span></button>
									</div>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
				<section class="panel" aria-label="Deleted results in every workspace">
					<div class="panel-head">
						<p class="hint">
							{#if allTrash.length === 0}Nothing is in the trash in any workspace.{:else}{allTrash.length} deleted result{allTrash.length === 1 ? '' : 's'} across every workspace, most recently deleted first. Restore puts a result back in its own workspace.{/if}
						</p>
						{#if allTrash.length > 0}
							<LayoutToggle name="alltrash-layout" value={trashLayout} onchange={(v) => { trashLayout = v; saveLayout('layout:trash', v); }} />
						{/if}
					</div>
					{#if allTrashItems.length}
						<ResultCollection items={allTrashItems} busy={isBusy} layout={trashLayout} large {workspaceNames} onrestore={restore} ondeleteforever={askDeleteForever} />
					{/if}
				</section>
			{:else if view === 'trash'}
				{#if trash.files > 0}
					<div class="panel empty-bar">
						<p class="hint">Emptying the trash permanently deletes these results and their images from your library folder. Other workspaces' trash is left alone.</p>
						<button class="btn small danger" type="button" bind:this={emptyButton} disabled={isBusy} onclick={askEmptyTrash}>Empty trash</button>
					</div>
				{/if}
				<section class="panel" aria-label="Deleted results">
					<div class="panel-head">
						<p class="hint">
							{#if trash.results === 0}The trash is empty. Results you delete from the Library land here until you restore them or empty the trash.{:else}{trash.results} deleted result{trash.results === 1 ? '' : 's'}, {formatBytes(trash.bytes)}, most recently deleted first.{/if}
						</p>
						{#if trash.results > 0}
							<LayoutToggle name="trash-layout" value={trashLayout} onchange={(v) => { trashLayout = v; saveLayout('layout:trash', v); }} />
						{/if}
					</div>
					{#if trashItems.length}
						<ResultCollection items={trashItems} busy={isBusy} layout={trashLayout} large onrestore={restore} ondeleteforever={askDeleteForever} />
					{/if}
				</section>
			{:else}
				<section class="panel" aria-label="All results">
					<div class="panel-head">
						<p class="hint">
							{#if items.length === 0}Nothing saved yet. Images you make in Studio appear here with their settings and cost.{:else}{items.length} result{items.length === 1 ? '' : 's'}, newest first. Select an image to open it full size.{/if}
						</p>
						{#if items.length}
							<LayoutToggle name="library-layout" value={libraryLayout} onchange={(v) => { libraryLayout = v; saveLayout('layout:library', v); }} />
						{/if}
					</div>
					{#if items.length}
						<ResultCollection {items} busy={isBusy} layout={libraryLayout} large onrefine={refine} onreuse={reuse} onhistory={(i) => (historyFor = i)} ondelete={askDelete} />
					{/if}
				</section>
			{/if}
		</main>

		{#if view === 'studio'}
			<aside class="rail" id="ticket-rail" aria-label="Work ticket">
				{#if cur.draft}
					<Ticket
						progress={ticketProgress}
						reviseSignal={cur.reviseSignal}
						draft={cur.draft}
						preview={cur.preview}
						ticketNo={items.length + 1}
						cleanupModel={cur.cleanupModel}
						seriesCost={cur.refining ? cur.refining.seriesCost : null}
						busy={isBusy}
						{maxRefs}
						refCount={cur.refs.length}
						override={cur.override}
						bind:sendButton
						onsend={() => send()}
						onsaveedit={saveEdit}
						onrevise={revise}
					/>
				{:else}
					<div class="ticket-empty">
						<h2>Work ticket</h2>
						<p>Clean up your idea to fill in a ticket. You'll see the exact prompt, settings and cost here before anything is sent.</p>
					</div>
				{/if}
			</aside>

			<section class="panel recent" aria-labelledby="recent-h">
				<div class="panel-head">
					<h2 id="recent-h" class="panel-title">Recent results</h2>
					{#if items.length > 6}<a class="more" href="#library">View all {items.length} in Library</a>{/if}
				</div>
				{#if items.length === 0}
					<p class="hint">Images you make appear here, newest first.</p>
				{:else}
					<ResultCollection items={items.slice(0, 6)} busy={isBusy} onrefine={refine} onreuse={reuse} onhistory={(i) => (historyFor = i)} />
				{/if}
			</section>
		{/if}
	</div>
</div>

<Toasts {toasts} />

{#if wsDialog}
	<WorkspaceDialog
		mode={wsDialog}
		initial={wsDialog === 'rename' ? currentWorkspace.name : ''}
		onsave={saveWorkspaceName}
		onclose={() => (wsDialog = null)}
	/>
{/if}

{#if wsConfirm}
	{@const w = wsConfirm.workspace}
	{@const n = wsConfirm.results}
	<ConfirmDialog
		title={wsConfirm.kind === 'trash' ? `Delete workspace "${w.name}"?` : `Delete "${w.name}" forever?`}
		message={wsConfirm.kind === 'trash'
			? `The workspace and its ${n} result${n === 1 ? '' : 's'} move to the trash. You can restore them together from All trash.`
			: `Its ${n} result${n === 1 ? '' : 's'} are deleted from disk and its name becomes free. This can't be undone. Its source folder, ${w.sourceDir}, stays in your library folder.`}
		confirmLabel={wsConfirm.kind === 'trash' ? 'Delete workspace' : 'Delete forever'}
		onconfirm={() => (wsConfirm!.kind === 'trash' ? trashWorkspaceNow(w) : deleteWorkspaceForeverNow(w))}
		onclose={() => (wsConfirm = null)}
	/>
{/if}

{#if emptyAll}
	{@const a = emptyAll}
	{@const n = a.workspaces.length}
	<ConfirmDialog
		title="Permanently delete all trash?"
		details={[
			...(a.results ? [`${a.results} deleted result${a.results === 1 ? '' : 's'} across every workspace (${a.files} file${a.files === 1 ? '' : 's'}, ${formatBytes(a.bytes)})`] : []),
			...(n ? [`${n} deleted workspace${n === 1 ? '' : 's'}: ${a.workspaces.join(', ')}`] : [])
		]}
		message={`These are deleted from disk. This can't be undone.${n ? ' Source folders of deleted workspaces stay in your library folder.' : ''} What they cost stays in the Usage view.`}
		confirmLabel="Delete permanently"
		onconfirm={emptyAllTrashNow}
		onclose={() => (emptyAll = null)}
	/>
{/if}

{#if cur.fallback}
	<FallbackDialog options={cur.fallback.options} failures={cur.fallback.failures} onpick={pickFallback} onclose={closeFallback} />
{/if}

{#if historyFor}
	<HistoryDialog
		series={items.filter((i) => i.rootId === historyFor!.rootId)}
		current={historyFor.id}
		busy={isBusy}
		onrefine={refine}
		onclose={() => (historyFor = null)}
	/>
{/if}

{#if deleteTarget}
	<dialog
		class="confirm"
		bind:this={deleteDialog}
		aria-labelledby="del-h"
		onclose={() => {
			deleteTarget = null;
			deleteReturnFocus?.focus();
		}}
	>
		<h2 id="del-h">Delete this result?</h2>
		<div class="del-body">
			<img src={libUrl(deleteTarget.files[0], deleteTarget.sha256?.[0])} alt={deleteTarget.prompt} />
			<p>
				The image and its record move to the Trash, where you can restore them.
				{#if deleteTarget.seriesSize > 1}Other versions in its series are kept.{/if}
			</p>
		</div>
		<div class="row">
			<button class="btn danger" type="button" onclick={confirmDelete}>Move to trash</button>
			<button class="btn" type="button" onclick={() => deleteDialog?.close()}>Cancel</button>
		</div>
	</dialog>
{/if}

{#if forgetTarget}
	<dialog
		class="confirm"
		bind:this={forgetDialog}
		aria-labelledby="forget-h"
		onclose={() => {
			forgetTarget = null;
			deleteReturnFocus?.focus();
		}}
	>
		<h2 id="forget-h">Delete this result forever?</h2>
		<div class="del-body">
			<img src={libUrl(forgetTarget.files[0], forgetTarget.sha256?.[0])} alt={forgetTarget.prompt} />
			<p>Its image and record are deleted from disk. This can't be undone. What it cost stays in the Usage view.</p>
		</div>
		<div class="row">
			<button class="btn danger" type="button" onclick={deleteForeverNow}>Delete forever</button>
			<button class="btn" type="button" data-cancel onclick={() => forgetDialog?.close()}>Cancel</button>
		</div>
	</dialog>
{/if}

{#if confirmEmpty}
	<dialog
		class="confirm"
		bind:this={emptyDialog}
		aria-labelledby="empty-h"
		onclose={() => {
			confirmEmpty = false;
			emptyButton?.focus();
		}}
	>
		<h2 id="empty-h">Permanently delete the trash?</h2>
		<p>
			{trash.results} result{trash.results === 1 ? '' : 's'} ({trash.files} files, {formatBytes(trash.bytes)}) will be deleted from disk. This can't be undone.
		</p>
		<div class="row">
			<button class="btn danger" type="button" onclick={emptyTrashNow}>Delete permanently</button>
			<button class="btn" type="button" data-cancel onclick={() => emptyDialog?.close()}>Cancel</button>
		</div>
	</dialog>
{/if}

<style>
	/*
	 * App shell: sidebar | main | rail, each column scrolling on its own.
	 * The rail sits in the DOM between the composer and Recent results, so Tab reaches the ticket
	 * before the results at every width. On wide screens it is pinned over the empty third column.
	 */
	.shell {
		/* The column widths in use; on wide screens a dragged width replaces the default. */
		--side-now: var(--sidebar-w);
		--rail-now: var(--rail-w);
		display: grid;
		grid-template-columns: var(--side-now) minmax(0, 1fr) var(--rail-now);
		height: 100vh;
		height: 100dvh;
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
	.center,
	.rail {
		/* Positioned so absolutely placed children (screen-reader-only labels) stay inside each column. */
		position: relative;
		min-width: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.side {
		border-right: 1px solid var(--grid);
	}
	.center {
		background: var(--surface);
	}
	.rail {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		width: var(--rail-now);
		border-left: 1px solid var(--grid);
		padding: var(--s-4);
		background: var(--bg);
	}
	.main:focus {
		outline: none;
	}
	.main:focus-visible {
		outline: var(--focus-ring);
		outline-offset: -2px;
	}

	@media (max-width: 75rem) {
		.shell {
			grid-template-columns: var(--sidebar-icons-w) minmax(0, 1fr) var(--rail-w);
		}
		.shell.library {
			grid-template-columns: var(--sidebar-icons-w) minmax(0, 1fr);
		}
	}

	/* Phone: top bar, then compose, ticket, recent results in one scrolling column */
	@media (max-width: 50rem) {
		.shell,
		.shell.library {
			display: flex;
			flex-direction: column;
			height: auto;
			min-height: 100dvh;
		}
		.side,
		.rail {
			overflow: visible;
		}
		.side {
			position: sticky;
			top: 0;
			z-index: 5;
			border-right: 0;
		}
		.center {
			display: contents;
		}
		.main {
			background: var(--surface);
		}
		.rail {
			position: relative;
			width: auto;
			border-left: 0;
			border-bottom: 1px solid var(--grid);
		}
		.recent {
			background: var(--surface);
		}
	}

	/*
	 * Heading, then the workspace's Rename and Delete pinned to the right.
	 * When the heading bar is narrow, the buttons get their own row under the heading.
	 */
	.view-head {
		container-type: inline-size;
		padding: var(--s-3) var(--s-5);
		border-bottom: 1px solid var(--grid);
	}
	.view-head-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'title actions';
		align-items: center;
		gap: var(--s-4);
		min-height: calc(3.5rem - 2 * var(--s-3));
	}
	.view-head h1 {
		grid-area: title;
		align-self: start;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	/* Level with the heading's first line, however many lines a long name wraps to. */
	.head-actions {
		grid-area: actions;
		align-self: start;
		display: flex;
		gap: 2px;
		font-size: var(--step-1);
		margin-top: calc((1lh - var(--target-main)) / 2);
	}
	@container (max-width: 30rem) {
		.view-head-grid {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas:
				'title'
				'actions';
			row-gap: 0;
		}
		/* The first icon lines up with the heading text. */
		.head-actions {
			margin: var(--s-1) 0 0 calc((16px - var(--target-main)) / 2);
		}
	}
	h1 {
		font-size: var(--step-1);
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.settings {
		grid-template-columns: minmax(0, 2fr) repeat(2, minmax(0, 1fr));
		gap: var(--s-3);
	}
	.settings .wide {
		grid-column: 1 / -1;
	}
	/* Selects draw the same chevron, in the same place, as the Image model picker's trigger. */
	.select {
		position: relative;
		display: block;
	}
	.select select {
		appearance: none;
		padding-right: 2.5rem;
		cursor: pointer;
	}
	.select select:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.chevron {
		position: absolute;
		top: 50%;
		right: 4px;
		translate: 0 -50%;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		color: var(--text-2);
		rotate: 90deg;
		pointer-events: none;
	}
	.select:has(select:disabled) .chevron {
		opacity: 0.5;
	}
	@media (max-width: 36rem) {
		.settings {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
		.settings .model {
			grid-column: 1 / -1;
		}
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-3);
	}
	.failure {
		display: grid;
		gap: var(--s-3);
		padding: var(--s-4);
		border: 1px solid var(--danger);
		border-radius: var(--r-control);
	}
	.failure ul {
		font-size: var(--step--1);
		overflow-wrap: anywhere;
	}
	.more {
		font-size: var(--step--1);
		color: var(--accent);
	}
	.ticket-empty {
		display: grid;
		gap: var(--s-2);
		padding: var(--s-4);
		border: 1px dashed var(--control);
		border-radius: 8px;
		color: var(--text-2);
		font-size: var(--step--1);
	}
	.ticket-empty h2 {
		font-size: var(--step-0);
		font-weight: 600;
		color: var(--text);
	}

	.confirm {
		width: min(28rem, calc(100vw - 2rem));
		padding: var(--s-5);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
	}
	.confirm h2 {
		font-size: var(--step-1);
		margin-bottom: var(--s-2);
	}
	.confirm p {
		margin-bottom: var(--s-4);
	}
	.head-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-2);
	}
	.del-body {
		display: grid;
		grid-template-columns: 5rem minmax(0, 1fr);
		gap: var(--s-3);
		align-items: start;
	}
	.del-body img {
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	.refining {
		grid-template-columns: 3.5rem minmax(0, 1fr) auto;
		align-items: center;
		background: var(--accent-soft);
	}
	.refining img {
		width: 3.5rem;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: var(--r-thumb);
	}
	.refining p {
		display: grid;
		gap: 2px;
	}
	.pins {
		grid-column: 1 / -1;
		display: grid;
		gap: var(--s-1);
		min-width: 0;
	}
	.pins-h {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.pin-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	.pin {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 28px;
		padding: 0 var(--s-2);
		font: 500 var(--step--1) / 1 var(--font-ui);
		color: var(--text-2);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 999px;
		cursor: pointer;
	}
	.pin[aria-pressed='true'] {
		color: var(--accent-text);
		background: var(--accent);
		border-color: var(--accent);
	}
	.pin:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.pin:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.cleanup-field {
		grid-column: 1 / -1;
	}
	.cleanup-hint {
		grid-column: 1 / -1;
		margin-top: calc(-1 * var(--s-2));
	}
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
	.gone-ws {
		list-style: none;
		margin: var(--s-3) 0 0;
		padding: 0;
		display: grid;
		gap: var(--s-3);
	}
	.gone-ws li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2) var(--s-4);
		padding: var(--s-3);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.gone-ws p {
		display: grid;
		gap: 2px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.accent {
		color: var(--accent);
		border-color: var(--accent);
	}
	.ws-crumb {
		margin-right: 0.3em;
		color: var(--text-2);
		font-weight: 500;
	}
	.confirm::backdrop {
		background: rgb(5 10 20 / 0.55);
	}
	.unsaved {
		background: var(--ticket);
	}
	.unsaved-body {
		display: grid;
		grid-template-columns: 6rem minmax(0, 1fr);
		gap: var(--s-3);
		align-items: start;
	}
	.unsaved-body img {
		width: 6rem;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: var(--r-thumb);
	}
	.unsaved-body .hint {
		margin: 0;
		line-height: var(--leading);
	}
	.unsaved .row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
	.unsaved a.btn {
		text-decoration: none;
	}
</style>
