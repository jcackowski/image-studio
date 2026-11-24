<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { formatUsd } from '#lib/client/api.ts';
	import { forgetImages, libUrl } from '#lib/client/library-image.ts';
	import { Composer } from '#lib/client/composer.svelte.ts';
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
	import References from '#lib/components/References.svelte';
	import ResultCollection from '#lib/components/ResultCollection.svelte';
	import SessionCollection from '#lib/components/SessionCollection.svelte';
	import SessionStage from '#lib/components/SessionStage.svelte';
	import Chat from '#lib/components/Chat.svelte';
	import LayoutToggle from '#lib/components/LayoutToggle.svelte';
	import FallbackDialog from '#lib/components/FallbackDialog.svelte';
	import WorkspaceDialog from '#lib/components/WorkspaceDialog.svelte';
	import SessionPickDialog from '#lib/components/SessionPickDialog.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import ImageDialog from '#lib/components/ImageDialog.svelte';
	import UsageView from '#lib/components/UsageView.svelte';
	import { orderPins } from '#lib/prompt.ts';
	import { resultKey } from '#lib/series.ts';
	import { messageDraft } from '#lib/session-request.ts';
	import { ASPECT_INFO, CLEANUP_CHAIN, DEFAULT_PINS } from '#lib/config.ts';
	import type { Aspect, ChatMessage, CleanupModelInfo, CleanupResult, Draft, GenerateResult, KeepItem, LibraryItem, ModelInfo, OutputSidecar, RefInfo, SessionCard, SessionItem, TrashedResult, TrashedSession, UnsavedResult, Workspace } from '#lib/types.ts';
	interface Props {
		/** Name of the connected library folder, shown in the sidebar. */
		folderName: string;
		/** Opens the folder and key settings. */
		onsettings: () => void;
	}

	let { folderName, onsettings }: Props = $props();

	let models = $state<ModelInfo[]>([]);
	let chain = $state<string[]>([]);
	/** Models that can clean up a prompt, free and paid; empty when the list couldn't be loaded. */
	let cleanupModels = $state<CleanupModelInfo[]>([]);
	/** The current workspace's sessions, as the Library lists them. */
	let cards = $state<SessionCard[]>([]);
	/** The current workspace's live results, in sessions or not (for the delete warning). */
	let resultCount = $state(0);
	/** The workspace the Library, its sessions and Trash act on. */
	let workspace = $state('default');
	/** Every workspace that isn't trashed, Default first. */
	let workspaces = $state<Workspace[]>([{ id: 'default', name: 'Default', sourceDir: 'source' }]);
	const currentWorkspace = $derived(workspaces.find((w) => w.id === workspace) ?? workspaces[0]);
	/** Trashed results across every workspace, for All trash. */
	let allTrash = $state<TrashedResult[]>([]);
	/** The open New workspace, Rename workspace or Rename session dialog. */
	let wsDialog = $state<'create' | 'rename' | 'session' | null>(null);
	/** Trashed workspaces, for All trash. */
	let trashedWorkspaces = $state<{ workspace: Workspace; results: number }[]>([]);
	/** The Usage view's workspace filter (null: all); kept while switching views, reset on reload. */
	let usageWorkspace = $state<string | null>(null);
	/** The open warning: deleting the current workspace, or deleting a trashed one forever. */
	let wsConfirm = $state<{ kind: 'trash' | 'forever'; workspace: Workspace; results: number } | null>(null);
	let sourceFiles = $state<{ name: string; path: string }[]>([]);
	let sourceDir = $state('source');
	/** Set while the Library, Trash or a switch is loading or changing files; separate from each session's own task. */
	let libBusy = $state(true);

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

	// ---------- Messages ----------

	const toasts = new ToastStore();

	/** A message about the Library, Trash or workspaces rather than one session. */
	function say(text: string) {
		toasts.set('app:status', 'status', text);
	}
	function sayError(text: string) {
		toasts.set('app:error', 'error', text);
	}

	// ---------- Sessions ----------

	/** One Composer per session opened in this visit (keyed by session id, or new:<workspace> before its file exists). */
	const composers = new SvelteMap<string, Composer>();
	/** The open session, in the session view. */
	let cur = $state<Composer | null>(null);

	function makeComposer(ws: string): Composer {
		const c = new Composer(ws);
		// Messages show as toasts, one status and one error per session; another session's are named.
		c.onmessage = (kind, text) => {
			const shown = text && c !== cur ? `${c.title}: ${text}` : text;
			toasts.set(`${c.key}:${kind}`, kind, shown, () => c.working);
		};
		c.target = chain[0] ?? '';
		c.pins = [...DEFAULT_PINS];
		c.cleanupModel = workspaces.find((w) => w.id === ws)?.cleanupModel ?? CLEANUP_CHAIN[0];
		return c;
	}

	/** Sessions with a task running, by session id, and workspaces with one, for their markers. */
	const workingSessions = $derived(new Map([...composers.values()].filter((c) => c.working).map((c) => [c.key, c.busy === 'generate' ? 'generating' : 'cleaning up'])));
	const working = $derived(new Map([...composers.values()].filter((c) => c.working).map((c) => [c.workspace, c.busy === 'generate' ? 'generating' : 'cleaning up'])));
	const anyTaskRunning = $derived([...composers.values()].some((c) => c.busy !== ''));

	/** The image a session refines: the one you picked, else its latest. */
	function currentItem(c: Composer): SessionItem | null {
		return api.currentOf(c.session ?? { currentResult: null }, c.items);
	}
	const current = $derived(cur ? currentItem(cur) : null);
	/** True when you picked the current image with its eye button, rather than it simply being the latest. */
	const picked = $derived(!!cur?.session?.currentResult && cur.items.some((i) => resultKey(i) === cur!.session!.currentResult));

	/** Opens a session (or a new one, for null) in the current workspace; an unknown id goes back to the Library. */
	async function openSession(id: string | null) {
		if (id === null) {
			const key = `new:${workspace}`;
			let c = composers.get(key);
			if (!c) {
				c = makeComposer(workspace);
				composers.set(key, c);
			}
			cur = c;
			await refreshPreview(c);
			return;
		}
		const open = composers.get(id);
		if (open && open.workspace === workspace) {
			cur = open;
			return;
		}
		libBusy = true;
		try {
			const s = await api.getSession(workspace, id);
			const c = makeComposer(workspace);
			c.load(s, await api.sessionItems(workspace, id));
			if (!c.target) c.target = chain[0] ?? '';
			composers.set(id, c);
			cur = c;
			await refreshPreview(c);
		} catch (e) {
			cur = null;
			history.replaceState(null, '', '#library');
			view = 'library';
			sayError(`Couldn't open that session: ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}

	/** Writes a new session's file the first time it has something in it: a message or a reference. */
	async function ensureSession(c: Composer) {
		if (c.session) return;
		const s = await api.createSession(c.workspace, { ...c.fields(), ...(c.newTitle ? { title: c.newTitle, named: true } : {}) });
		c.newTitle = '';
		c.session = s;
		composers.delete(c.key);
		c.key = s.id;
		composers.set(s.id, c);
		if (cur === c && view === 'session') history.replaceState(null, '', `#session/${s.id}`);
		if (c.workspace === workspace) await reloadCards();
	}

	/** Saves the board, toggles, pins and settings to the session file. */
	async function persist(c: Composer) {
		if (!c.session) return;
		try {
			c.session = await api.updateSession(c.workspace, c.session.id, c.fields());
		} catch (e) {
			c.fail(`Couldn't save the session: ${(e as Error).message}`);
		}
	}

	async function reloadItems(c: Composer) {
		if (c.session) c.items = await api.sessionItems(c.workspace, c.session.id);
	}

	async function renameSessionNow(title: string) {
		const c = cur;
		if (!c?.session) return;
		c.session = await api.renameSession(c.workspace, c.session.id, title);
		await reloadCards();
		c.status = `Renamed to ${c.session.title}.`;
	}

	// ---------- Library ----------

	async function reloadCards() {
		const ws = workspace;
		const r = await api.sessionCards(ws);
		if (ws !== workspace) return;
		cards = r.cards;
		resultCount = r.results;
		if (r.skipped.length) sayError(`Couldn't read ${r.skipped.join(', ')}. Those sessions are left out until the files are fixed.`);
	}

	// ---------- Trash ----------

	let deleteReturnFocus: HTMLElement | null = null;
	let trash = $state<{ results: number; files: number; bytes: number; items: OutputSidecar[]; sessions: TrashedSession[] }>({ results: 0, files: 0, bytes: 0, items: [], sessions: [] });
	/** Deleted sessions in every live workspace, for All trash. */
	let allTrashSessions = $state<TrashedSession[]>([]);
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
			const [t, all, gone, sessions] = await Promise.all([api.trash(ws), api.allTrash(), api.listTrashedWorkspaces(), api.allTrashedSessions()]);
			allTrash = all;
			allTrashSessions = sessions;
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
		if (!workspaces.some((w) => w.id === workspace)) workspace = 'default';
		if (skipped.length) sayError(`Couldn't read ${skipped.join(', ')}. Results from that workspace show in Default until the file is fixed.`);
	}

	function rememberWorkspace(id: string) {
		try {
			localStorage.setItem(WORKSPACE_KEY, id);
		} catch {
			// Storage can be unavailable; the workspace still applies for this visit.
		}
	}

	/** Makes another workspace current and shows its Library. A task running elsewhere keeps going and finishes there. */
	async function switchWorkspace(id: string) {
		if (libBusy || id === workspace) return;
		workspace = id;
		rememberWorkspace(id);
		cur = null;
		if (view === 'session') {
			history.pushState(null, '', '#library');
			view = 'library';
		}
		toTop();
		sourceFiles = [];
		sourceDir = currentWorkspace.sourceDir;
		libBusy = true;
		try {
			await Promise.all([reloadCards(), loadTrash()]);
			say(`Switched to ${currentWorkspace.name}.`);
		} catch (e) {
			sayError((e as Error).message);
		} finally {
			libBusy = false;
		}
	}

	async function saveWorkspaceName(name: string) {
		if (wsDialog === 'create') {
			const w = await api.createWorkspace(name);
			await loadWorkspaces();
			await switchWorkspace(w.id);
			say(`Created ${w.name}. Its source artwork folder is ${w.sourceDir}.`);
		} else {
			const w = await api.renameWorkspace(workspace, name);
			await loadWorkspaces();
			say(`Renamed to ${w.name}.`);
		}
	}

	/** Opens the warning for deleting the current workspace; Default and a workspace with a task running are refused. */
	function askDeleteWorkspace() {
		if (workspace === 'default') {
			sayError("Default can't be deleted: there must always be one workspace.");
			return;
		}
		if (working.has(workspace)) {
			sayError(`Wait for the work running in ${currentWorkspace.name} to finish before deleting it.`);
			return;
		}
		wsConfirm = { kind: 'trash', workspace: currentWorkspace, results: resultCount };
	}

	/** Moves the current workspace and its results to the trash, drops its open sessions, and goes to Default. */
	async function trashWorkspaceNow(w: Workspace) {
		const { results } = await api.trashWorkspace(w.id);
		for (const [key, c] of [...composers]) {
			if (c.workspace !== w.id) continue;
			discardUnsaved(c);
			composers.delete(key);
		}
		cur = null;
		if (view === 'session') {
			history.pushState(null, '', '#library');
			view = 'library';
		}
		libBusy = true;
		try {
			await loadWorkspaces();
			rememberWorkspace(workspace);
			await Promise.all([reloadCards(), loadTrash()]);
		} finally {
			libBusy = false;
		}
		say(`Deleted "${w.name}" and moved its ${results} result${results === 1 ? '' : 's'} to the trash. Restore it from All trash.`);
	}

	async function restoreWorkspaceNow(w: Workspace) {
		libBusy = true;
		try {
			const { results } = await api.restoreWorkspace(w.id);
			await loadWorkspaces();
			await Promise.all([reloadCards(), loadTrash()]);
			say(`Restored "${w.name}" with ${results} result${results === 1 ? '' : 's'}.`);
		} catch (e) {
			sayError(`Could not restore "${w.name}": ${(e as Error).message}`);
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
		say(`Permanently deleted "${w.name}" and its ${results} result${results === 1 ? '' : 's'}. Its source folder, ${dir}, was left in your library folder.`);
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
		libBusy = true;
		const home = item.workspace && item.workspace !== workspace ? ` of ${workspaces.find((w) => w.id === item.workspace)?.name ?? 'its workspace'}` : '';
		try {
			const restoredWorkspace = await postTrashAction('restore', item);
			if (restoredWorkspace) await loadWorkspaces();
			await Promise.all([reloadCards(), loadTrash()]);
			for (const c of composers.values()) if (c.session && c.session.id === item.session) await reloadItems(c);
			say(
				restoredWorkspace
					? `Restored "${restoredWorkspace}", which was in the trash, so ${item.title ? `"${item.title}"` : 'the result'} could go back to its Library. Its other results are still in its Trash.`
					: `Restored ${item.title ? `"${item.title}"` : 'the result'} to the Library${home}.`
			);
			await tick();
			mainEl?.focus();
		} catch (e) {
			sayError(`Could not restore: ${(e as Error).message}`);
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
		forgetDialog?.close();
		if (!item) return;
		libBusy = true;
		try {
			await postTrashAction('delete', item);
			await loadTrash();
			say(`Permanently deleted ${item.title ? `"${item.title}"` : 'the result'}.`);
			await tick();
			mainEl?.focus();
		} catch (e) {
			sayError(`Could not delete: ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}

	const countOf = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

	// ---------- Deleting sessions and session images ----------

	/** The open warning before moving a session, or one of its images, to the trash. */
	let trashAsk = $state<{ kind: 'session'; c: Composer } | { kind: 'image'; item: SessionItem } | null>(null);
	/** The open warning before deleting a trashed session forever. */
	let forgetSession = $state<TrashedSession | null>(null);

	/** Moves the open session and its images to the trash together, forgets its open copy and goes to the Library. */
	async function trashSessionNow(c: Composer) {
		const s = c.session;
		if (!s) return;
		const { images } = await api.trashSession(s.workspace, s.id);
		composers.delete(s.id);
		if (cur === c) location.hash = '#library';
		await loadTrash();
		say(`Moved "${s.title || 'Untitled session'}" and its ${countOf(images, 'image')} to the trash. Restore it from Trash.`);
	}

	/** Moves one image of the open session to the trash; if you had picked it, the latest image becomes current. */
	async function trashImageNow(item: SessionItem) {
		const c = cur;
		if (!c?.session) return;
		await api.trashResult(c.workspace, item.id);
		if (c.session.currentResult === resultKey(item)) c.session = await api.updateSession(c.workspace, c.session.id, { currentResult: null });
		await reloadItems(c);
		await Promise.all([reloadCards(), loadTrash()]);
		c.status = `Moved image #${item.seq} to the trash.`;
		await refreshPreview(c);
	}

	async function restoreSessionNow(t: TrashedSession) {
		libBusy = true;
		try {
			await api.restoreSession(t.session.workspace, t.session.id);
			await Promise.all([reloadCards(), loadTrash()]);
			say(`Restored "${t.session.title || 'Untitled session'}" to the Library${t.session.workspace !== workspace ? ` of ${t.workspaceName}` : ''}.`);
			await tick();
			mainEl?.focus();
		} catch (e) {
			sayError(`Could not restore: ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}

	async function deleteSessionForeverNow(t: TrashedSession) {
		const { images } = await api.deleteSessionForever(t.session.workspace, t.session.id);
		if (t.cover) forgetImages(t.cover.files);
		await loadTrash();
		say(`Permanently deleted "${t.session.title || 'Untitled session'}" and its ${countOf(images, 'image')}.`);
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
		emptyDialog?.close();
		libBusy = true;
		try {
			const gone = trash.items.flatMap((t) => t.files);
			const body = await api.emptyTrash(workspace);
			forgetImages(gone);
			say(`Permanently deleted ${[body.sessions ? countOf(body.sessions, 'session') : '', body.results || !body.sessions ? countOf(body.results, 'result') : ''].filter(Boolean).join(' and ')} from the trash.`);
			await loadTrash();
		} catch (e) {
			sayError(`Could not empty the trash: ${(e as Error).message}`);
		} finally {
			libBusy = false;
		}
	}

	/** What emptying All trash will delete, while its warning is open. */
	let emptyAll = $state<{ results: number; files: number; bytes: number; workspaces: string[]; sessions: number } | null>(null);

	async function askEmptyAllTrash() {
		try {
			emptyAll = await api.allTrashSummary();
		} catch (e) {
			sayError(`Could not read the trash: ${(e as Error).message}`);
		}
	}

	/** Empties All trash; a thrown error stays in the warning. */
	async function emptyAllTrashNow() {
		const gone = allTrash.flatMap((t) => t.files);
		libBusy = true;
		try {
			const body = await api.emptyAllTrash();
			forgetImages(gone);
			const n = body.workspaces.length;
			say(`Permanently deleted ${countOf(body.results, 'result')}${body.sessions ? `, ${countOf(body.sessions, 'session')}` : ''}${n ? ` and ${countOf(n, 'deleted workspace')}` : ''} from the trash.`);
			await loadWorkspaces();
			await loadTrash();
		} finally {
			libBusy = false;
		}
	}

	// Seconds elapsed while the open session's generation runs, for the progress indicators.
	let now = $state(Date.now());
	$effect(() => {
		if (!cur?.working) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});
	const elapsed = $derived(cur?.startedAt == null ? 0 : Math.max(0, Math.floor((now - cur.startedAt) / 1000)));

	const model = $derived(models.find((m) => m.id === cur?.target));
	const maxRefs = $derived(model?.supported_parameters.input_references?.type === 'range' ? model.supported_parameters.input_references.max : 0);
	const aspectValues = $derived(enumValues('aspect_ratio', cur?.target ?? ''));
	const resolutionValues = $derived(enumValues('resolution', cur?.target ?? ''));
	/** The open session is busy, or the Library is changing. */
	const isBusy = $derived((cur?.busy ?? '') !== '' || libBusy);

	// Buttons are disabled while busy, which drops keyboard focus to <body>. When the work ends,
	// put focus back on the control that started it, unless something else has taken focus since.
	let focusBeforeBusy: HTMLElement | null = null;
	let focusFor: Composer | null = null;
	$effect.pre(() => {
		const c = cur;
		const busyNow = isBusy;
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

	function enumValues(name: string, modelId: string): string[] {
		const spec = models.find((m) => m.id === modelId)?.supported_parameters[name];
		return spec?.type === 'enum' ? spec.values.map(String) : [];
	}

	// ---------- Views, kept in the URL hash ----------

	type View = 'library' | 'session' | 'trash' | 'usage' | 'alltrash';
	let view = $state<View>('library');
	let mainEl = $state<HTMLElement>();

	/** The view the address names, and the session for #session/<id> (null for #new). */
	function readHash(): string | null {
		const h = location.hash;
		const views = { '#trash': 'trash', '#usage': 'usage', '#all-trash': 'alltrash' } as const;
		if (h === '#new') {
			view = 'session';
			return null;
		}
		const m = /^#session\/(s_[a-f0-9]{12})$/.exec(h);
		if (m) {
			view = 'session';
			return m[1];
		}
		view = views[h as keyof typeof views] ?? 'library';
		return null;
	}

	async function showView() {
		const id = readHash();
		if (view === 'session') await openSession(id);
		else cur = null;
		if (view === 'library') await reloadCards().catch((e) => sayError((e as Error).message));
	}

	async function onHashChange() {
		await showView();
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
		libraryLayout = readLayout('layout:library');
		trashLayout = readLayout('layout:trash');
		try {
			workspace = localStorage.getItem(WORKSPACE_KEY) ?? 'default';
		} catch {
			// Storage can be unavailable; Default is used.
		}
		const failures: string[] = [];
		try {
			await loadWorkspaces();
		} catch (e) {
			workspace = 'default';
			failures.push((e as Error).message);
		}
		sourceDir = currentWorkspace.sourceDir;
		// The library comes from the folder and the models from OpenRouter; offline, the library still shows.
		const [m, cm] = await Promise.allSettled([api.models(), api.cleanupModels()]);
		// Without the cleanup list the picker shows only the free chain; cleanup itself still works.
		if (cm.status === 'fulfilled') cleanupModels = cm.value;
		if (m.status === 'fulfilled') {
			models = [...m.value.models].sort((a, b) => a.name.localeCompare(b.name));
			chain = m.value.chain;
		} else failures.push((m.reason as Error).message);
		libBusy = false;
		await showView();
		if (view !== 'library') await reloadCards().catch((e) => failures.push((e as Error).message));
		if (failures.length) sayError(failures.join(' '));
		loadTrash();
	});

	// ---------- References ----------

	async function addRef(c: Composer, info: RefInfo, preview: string, label: string): Promise<boolean> {
		if (c.refs.some((r) => r.id === info.id)) return false;
		c.refs = [...c.refs, { id: info.id, path: info.path, preview, label }];
		if (c.session) await persist(c);
		else await ensureSession(c);
		return true;
	}

	async function addFiles(files: File[]) {
		const c = cur;
		if (!c) return;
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
				await addRef(c, info, await makePreview(file), file.name);
			}
			c.status = `Added ${images.length} image${images.length === 1 ? '' : 's'}.${skipped ? ` Skipped ${skipped} file${skipped === 1 ? '' : 's'} that were not images.` : ''}`;
			await refreshPreview(c);
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
		}
	}

	// The source folder list follows the current workspace.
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
			sayError((e as Error).message);
		}
	}

	async function addSource(name: string) {
		const c = cur;
		if (!c) return;
		c.busy = 'upload';
		c.error = '';
		try {
			const info = await api.addSourceRef(c.workspace, name);
			const blob = await api.readImage(info.path);
			await addRef(c, info, await makePreview(blob), name);
			c.status = `Added ${name}.`;
			await refreshPreview(c);
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
		}
	}

	/** Puts one of the session's images on its references board. */
	async function addResultRef(item: SessionItem) {
		const c = cur;
		if (!c) return;
		c.busy = 'upload';
		c.error = '';
		try {
			const info = await api.addOutputRef(c.workspace, item.files[0]);
			const added = await addRef(c, info, '', `Image #${item.seq}`);
			c.status = added ? `Added image #${item.seq} to the references.` : `Image #${item.seq} is already in the references.`;
			await refreshPreview(c);
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
		}
	}

	/** Adds a Refinement history image dropped on the references drop area. */
	function addDroppedResult(key: string) {
		const item = cur?.items.find((i) => resultKey(i) === key);
		if (item) addResultRef(item);
	}

	async function removeRef(i: number) {
		const c = cur;
		if (!c) return;
		const gone = c.refs[i];
		c.refs = c.refs.filter((_, k) => k !== i);
		c.refsOff = c.refsOff.filter((id) => id !== gone.id);
		c.status = `Removed ${gone.label}.`;
		await persist(c);
		await refreshPreview(c);
	}

	async function toggleRef(id: string) {
		const c = cur;
		if (!c) return;
		c.refsOff = c.refsOff.includes(id) ? c.refsOff.filter((x) => x !== id) : [...c.refsOff, id];
		await persist(c);
		await refreshPreview(c);
	}

	async function togglePin(aspect: Aspect) {
		const c = cur;
		if (!c) return;
		const pinned = c.pins.includes(aspect);
		c.pins = orderPins(pinned ? c.pins.filter((a) => a !== aspect) : [...c.pins, aspect]);
		c.status = `${ASPECT_INFO[aspect].label} ${pinned ? 'unpinned' : 'pinned'}.`;
		await persist(c);
		await refreshPreview(c);
	}

	function onPaste(e: ClipboardEvent) {
		if (view !== 'session') return;
		const files = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
		if (files.length === 0) return;
		e.preventDefault();
		addFiles(files);
	}

	// ---------- The request a message makes ----------

	function ui(c: Composer) {
		return { ...(c.aspect ? { aspect_ratio: c.aspect } : {}), ...(c.resolution ? { resolution: c.resolution } : {}) };
	}

	const tickedRefs = (c: Composer) => c.refs.filter((r) => !c.refsOff.includes(r.id)).map((r) => r.id);

	/**
	 * The last cleanup's Keep descriptions and suggestions, while they still belong to the current image.
	 * Without your own choice or a cleanup's, a refinement keeps the current image's aspect and resolution.
	 */
	function fromCleanup(c: Composer): { keep: KeepItem[]; suggested: Draft['suggested']; cleanedBy?: string } {
		const item = currentItem(c);
		const same: Draft['suggested'] = {};
		if (item?.settings.aspect_ratio) same.aspect_ratio = item.settings.aspect_ratio;
		if (item?.settings.resolution) same.resolution = item.settings.resolution;
		const cl = c.cleaned;
		if (!cl || cl.forCurrent !== (item ? resultKey(item) : null)) return { keep: [], suggested: same };
		const suggested = { ...same };
		if (cl.suggested.aspect_ratio) suggested.aspect_ratio = cl.suggested.aspect_ratio;
		if (cl.suggested.resolution) suggested.resolution = cl.suggested.resolution;
		return { keep: cl.keep, suggested, cleanedBy: cl.model };
	}

	/** Works out the estimate and adjustments for the next message, with a stand-in for the current image's reference. */
	async function refreshPreview(c: Composer) {
		if (!c.target) return;
		const item = currentItem(c);
		const { draft, refIds } = messageDraft({
			text: c.text.trim() || 'Your message',
			current: item ? { ref: 'current', seq: item.seq } : null,
			refIds: tickedRefs(c),
			pins: c.pins,
			...fromCleanup(c)
		});
		try {
			c.preview = await api.preview({ idea: '', draft, ui: ui(c), refIds, cleanupModel: null, model: c.target, workspace: c.workspace });
		} catch {
			c.preview = null;
		}
	}

	// The estimate follows the text a moment after typing stops (the prompt length doesn't change the price, but settings can).
	let previewTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const c = cur;
		if (!c) return;
		c.text;
		clearTimeout(previewTimer);
		previewTimer = setTimeout(() => untrack(() => refreshPreview(c)), 400);
	});

	async function onSettingChange() {
		if (!cur) return;
		await persist(cur);
		await refreshPreview(cur);
	}

	async function onTargetChange() {
		const c = cur;
		if (!c) return;
		const keep = (v: string, values: string[]) => (values.includes(v) ? v : '');
		c.aspect = keep(c.aspect, enumValues('aspect_ratio', c.target));
		c.resolution = keep(c.resolution, enumValues('resolution', c.target));
		await persist(c);
		await refreshPreview(c);
	}

	// ---------- Send ----------

	function newMessageId(): string {
		return `m_${[...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
	}

	/** Adds a message to the session file, with any other changes, and keeps the page's copy in step. */
	async function record(c: Composer, message: ChatMessage, changes: { currentResult?: string | null; title?: string } = {}) {
		if (!c.session) return;
		c.session = await api.updateSession(c.workspace, c.session.id, { messages: [...c.session.messages, message], ...changes });
	}

	/**
	 * Sends the open session's message (or retries its pending one with another model). The task keeps its
	 * Composer, so it finishes in that session after you move away.
	 */
	async function send(c: Composer | null = cur, modelId = c?.target ?? '') {
		if (!c || !modelId) return;
		const retry = c.pending;
		const text = retry ? retry.text : c.text.trim();
		if (!text) return;
		c.busy = 'generate';
		c.startedAt = Date.now();
		c.error = '';
		const item = currentItem(c);
		const pending = retry ?? { text, refIds: tickedRefs(c), pins: item ? [...c.pins] : [], at: new Date().toISOString(), ...fromCleanup(c) };
		c.pending = pending;
		if (!retry) {
			c.text = '';
			c.cleaned = null;
		}
		const name = models.find((m) => m.id === modelId)?.name ?? modelId;
		const base = { id: newMessageId(), at: pending.at, text, refIds: pending.refIds, pins: pending.pins, model: modelId, settings: {}, ...(pending.cleanedBy ? { cleanedBy: pending.cleanedBy } : {}) };
		try {
			await ensureSession(c);
			const session = c.session!;
			const currentRef = item ? await api.addOutputRef(c.workspace, item.files[0]) : null;
			const { draft, refIds } = messageDraft({
				text,
				title: session.title || undefined,
				current: currentRef && item ? { ref: currentRef.id, seq: item.seq } : null,
				refIds: pending.refIds,
				pins: pending.pins,
				keep: pending.keep,
				suggested: pending.suggested
			});
			c.status = `Generating with ${name}. This can take a minute…`;
			const res: GenerateResult = await api.generate({
				idea: text,
				draft,
				ui: ui(c),
				refIds,
				cleanupModel: pending.cleanedBy ?? null,
				model: modelId,
				parentId: item ? resultKey(item) : null,
				workspace: c.workspace,
				session: session.id
			});
			const failures = res.attempts.map((a) => `${a.model}: ${a.error}`);
			if (res.kind === 'fallback') {
				c.status = '';
				c.fallback = { options: res.options, failures };
				return;
			}
			c.pending = null;
			if (res.kind === 'done') {
				const s = res.sidecar;
				await record(c, { ...base, model: s.model, settings: s.settings, result: resultKey(s), costUsd: s.costUsd }, { currentResult: null, ...(session.title ? {} : { title: s.title ?? '' }) });
				await reloadItems(c);
				if (c.workspace === workspace) await reloadCards();
				const cost = s.costUsd === null ? 'Cost not reported' : `Cost ${formatUsd(s.costUsd)}`;
				c.status = `Saved image #${c.items.length} from ${s.model.split('/').pop()}. ${cost}.${res.attempts.length ? ` ${res.attempts.length} model${res.attempts.length === 1 ? '' : 's'} failed first and were skipped.` : ''}`;
				await refreshPreview(c);
			} else if (res.kind === 'unsaved') {
				await record(c, { ...base, error: res.message, costUsd: res.unsaved.meta.costUsd });
				showUnsaved(c, res.unsaved, res.message);
			} else {
				const message = `${res.message}${failures.length ? ` (${failures.join(' | ')})` : ''}`;
				await record(c, { ...base, error: message });
				if (!c.text) c.text = text;
				c.fail(message);
			}
		} catch (e) {
			c.pending = null;
			if (!c.text) c.text = text;
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
			c.startedAt = null;
		}
	}

	// ---------- Clean up ----------

	/** The free chain is always offered, even when the full list couldn't be loaded; so is a saved choice no longer listed. */
	const cleanupOptions = $derived.by(() => {
		const known = new Set(cleanupModels.map((m) => m.id));
		const extra = [...CLEANUP_CHAIN, cur?.cleanupModel ?? '']
			.filter((id, i, all) => id && !known.has(id) && all.indexOf(id) === i)
			.map((id) => ({ id, name: id, free: id.endsWith(':free'), pricing: { prompt: 0, completion: 0 } }));
		return [...cleanupModels, ...extra];
	});

	async function setCleanupModel(id: string) {
		const c = cur;
		if (!c) return;
		c.cleanupModel = id;
		await persist(c);
		c.status = `Clean up in this session now starts with ${cleanupOptions.find((m) => m.id === id)?.name ?? id}.`;
	}

	/**
	 * Rewrites the message in the text box with the cleanup model; nothing is sent to the image model.
	 * With a current image, it is image 1 and the reply is an instruction for what to change in it.
	 */
	async function cleanUp(c: Composer | null = cur) {
		if (!c) return;
		const text = c.text.trim();
		if (!text || !c.target) return;
		c.busy = 'cleanup';
		c.startedAt = Date.now();
		c.error = '';
		c.status = 'Cleaning up your message…';
		try {
			const item = currentItem(c);
			const refs: { id: string; preview: string }[] = [];
			let currentRef: string | null = null;
			if (item) {
				const info = await api.addOutputRef(c.workspace, item.files[0]);
				currentRef = info.id;
				refs.push({ id: info.id, preview: await makePreview(await api.readImage(item.files[0], item.sha256?.[0])) });
			}
			for (const r of c.refs.filter((x) => !c.refsOff.includes(x.id) && x.id !== currentRef)) {
				const preview = r.preview || (await makePreview(await api.readImage(r.path)));
				c.refs = c.refs.map((x) => (x.id === r.id ? { ...x, preview } : x));
				refs.push({ id: r.id, preview });
			}
			const chosen = c.cleanupModel || CLEANUP_CHAIN[0];
			const res: CleanupResult = await api.cleanup({
				idea: text,
				refs,
				targetModel: c.target,
				cleanupModel: chosen,
				edit: item !== null,
				...(item && currentRef && c.pins.length ? { refine: { ref: currentRef, pins: [...c.pins] } } : {})
			});
			if (!res.ok) {
				const tried = res.attempts.map((a) => `${a.model}: ${a.error}`).join(' | ');
				c.fail(`${res.message} Your message is unchanged and nothing was paid for.${tried ? ` (${tried})` : ''}`);
				return;
			}
			const d = res.draft;
			// Only send the cleaned text if you haven't typed since pressing Clean up.
			if (c.text.trim() !== text) {
				c.status = 'You changed the message while it was being cleaned up, so the cleanup was not used.';
				return;
			}
			c.cleaned = { original: c.text, model: res.model, keep: d.keep?.items ?? [], suggested: d.suggested, forCurrent: item ? resultKey(item) : null };
			c.text = d.prompt;
			if (d.title && !c.session?.named) {
				if (c.session) {
					c.session = await api.updateSession(c.workspace, c.session.id, { title: d.title, named: true });
					if (c.workspace === workspace) await reloadCards();
				} else c.newTitle = d.title;
			}
			const who = res.model !== chosen ? `${chosen} didn't answer, so ${res.model} cleaned it up. ` : '';
			const done = res.cached ? 'Cleaned up (same message as before, so the saved result was reused).' : 'Cleaned up. Edit it or Send.';
			const asks = d.questions.length ? ` The model asks: ${d.questions.join(' ')}` : '';
			c.status = `${who}${done}${asks}`;
			await refreshPreview(c);
		} catch (e) {
			c.fail((e as Error).message);
		} finally {
			c.busy = '';
			c.startedAt = null;
		}
	}

	function undoCleanup() {
		const c = cur;
		if (!c?.cleaned) return;
		c.text = c.cleaned.original;
		c.cleaned = null;
		c.status = 'Back to your own text.';
		refreshPreview(c);
	}

	/** Picks an image to refine (null: back to the latest); the next message changes it. */
	async function setCurrent(item: SessionItem | null) {
		const c = cur;
		if (!c?.session) return;
		try {
			c.session = await api.updateSession(c.workspace, c.session.id, { currentResult: item ? resultKey(item) : null });
			const now = currentItem(c);
			c.status = item ? `Continuing from #${item.seq}. Your next message changes it.` : `Back to the latest image${now ? `, #${now.seq}` : ''}. Your next message changes it.`;
			await reloadCards();
			await refreshPreview(c);
		} catch (e) {
			c.fail((e as Error).message);
		}
	}

	/** The image open full size in the image dialog. */
	let viewing = $state<SessionItem | null>(null);

	// ---------- Bringing work into another session ----------

	/** The image being put on another session's board, while the picker is open. */
	let pickFor = $state<{ files: string[]; label: string; from: string | null; item?: SessionItem } | null>(null);

	async function useElsewhere(item: SessionItem) {
		const c = cur;
		if (!c?.session) return;
		await reloadCards();
		pickFor = { files: item.files, label: `${c.title} #${item.seq}`, from: c.session.id, item };
	}

	/** Adds the picked image to a session's board: the open one's page copy when it is open, else its file. */
	async function putOnBoard(target: string | null) {
		const p = pickFor;
		if (!p) return;
		const info = await api.addOutputRef(workspace, p.files[0]);
		const ref = { id: info.id, path: info.path, label: p.label };
		if (target === null) {
			const c = makeComposer(workspace);
			c.refs = [{ ...ref, preview: '' }];
			await ensureSession(c);
			say(`Started a new session with ${p.label} on its references.`);
			location.hash = `#session/${c.key}`;
			return;
		}
		const open = composers.get(target);
		const title = open?.title ?? cards.find((x) => x.session.id === target)?.session.title ?? 'that session';
		if (open) {
			if (!open.refs.some((r) => r.id === ref.id)) {
				open.refs = [...open.refs, { ...ref, preview: '' }];
				await persist(open);
			}
		} else {
			const s = await api.getSession(workspace, target);
			if (!s.references.some((r) => r.id === ref.id)) await api.updateSession(workspace, target, { references: [...s.references, ref] });
		}
		await reloadCards();
		say(`Added ${p.label} to the references of ${title}.`);
	}

	async function showFrame(uid: string) {
		const el = document.getElementById(`frame-${uid}`);
		el?.scrollIntoView({ block: 'center' });
		el?.focus({ preventScroll: true });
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
		if (!c?.unsaved) return;
		const failedMessage = c.unsaved.message;
		c.busy = 'generate';
		c.error = '';
		c.status = 'Saving the image again…';
		try {
			const sidecar = await api.saveUnsaved(c.unsaved.result);
			discardUnsaved(c);
			if (c.session) {
				const messages = c.session.messages.map((m) => (m.error === failedMessage && !m.result ? { ...m, error: undefined, result: resultKey(sidecar) } : m));
				c.session = await api.updateSession(c.workspace, c.session.id, { messages, currentResult: null });
			}
			await reloadItems(c);
			if (c.workspace === workspace) await reloadCards();
			c.status = `Saved ${sidecar.files.length} image${sidecar.files.length === 1 ? '' : 's'} to the library folder.`;
		} catch (e) {
			c.fail(`Still couldn't save it: ${(e as Error).message} You can download it instead.`);
		} finally {
			c.busy = '';
		}
	}

	function discardUnsaved(c: Composer | null = cur) {
		if (!c) return;
		for (const img of c.unsaved?.images ?? []) URL.revokeObjectURL(img.url);
		c.unsaved = null;
	}

	function warnBeforeLeaving(e: BeforeUnloadEvent) {
		// The browser shows its own "Leave site?" prompt: a running task or an unsaved image would be lost.
		if ([...composers.values()].some((c) => c.working || c.unsaved)) e.preventDefault();
	}

	/** Closing the model offer sends nothing; the message goes back in the text box. */
	function closeFallback() {
		const c = cur;
		if (!c) return;
		c.fallback = null;
		if (c.pending && !c.text) c.text = c.pending.text;
		c.pending = null;
	}

	async function pickFallback(id: string) {
		const c = cur;
		if (!c) return;
		c.fallback = null;
		c.target = id;
		await persist(c);
		await send(c, id);
	}

	const heading = $derived(view === 'session' ? (cur?.title ?? 'Session') : { library: 'Library', trash: 'Trash', usage: 'Usage', alltrash: 'All trash' }[view]);
</script>

<svelte:window onpaste={onPaste} onhashchange={onHashChange} onbeforeunload={warnBeforeLeaving} onfocus={() => view === 'session' && loadSource()} bind:innerWidth={viewportWidth} />

<div
	class="shell"
	class:library={view !== 'session'}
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
	{#if view === 'session'}
		<ResizeHandle
			label="Resize chat"
			controls="chat-rail"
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
			libraryCount={cards.length}
			trashCount={trash.results + trash.sessions.length}
			allTrashCount={allTrash.length + allTrashSessions.length}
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
						{#if view === 'session'}<a class="ws-crumb" href="#library">{currentWorkspace.name}<span class="visually-hidden"> Library</span></a><span class="ws-crumb sep" aria-hidden="true">/</span>{:else if view === 'library' || view === 'trash'}<span class="ws-crumb">{currentWorkspace.name}<span aria-hidden="true">&nbsp;/</span><span class="visually-hidden"> workspace, </span></span>{/if}{heading}
					</h1>
					{#if view === 'library'}
						<div class="head-actions">
							<WorkspaceActions
								name={currentWorkspace.name}
								isDefault={workspace === 'default'}
								disabled={libBusy}
								onrename={() => (wsDialog = 'rename')}
								ondelete={askDeleteWorkspace}
							/>
						</div>
					{:else if view === 'session' && cur?.session}
						<div class="head-actions">
							<button class="ws-icon" type="button" disabled={isBusy} onclick={() => (wsDialog = 'session')} title="Rename this session">
								<Icon name="edit" size={16} /><span class="visually-hidden">Rename this session</span>
							</button>
							<button class="ws-icon" type="button" disabled={isBusy} onclick={() => cur && (trashAsk = { kind: 'session', c: cur })} title="Delete this session">
								<Icon name="trash" size={16} /><span class="visually-hidden">Delete this session</span>
							</button>
						</div>
					{/if}
				</div>
			</header>

			{#if view === 'session' && cur}
				{@const c = cur}
				{#if c.unsaved}
					<section class="panel unsaved" aria-labelledby="unsaved-h">
						<h2 id="unsaved-h" class="panel-title">Not saved yet</h2>
						<div class="unsaved-body">
							{#each c.unsaved.images as img (img.url)}
								<img src={img.url} alt={c.unsaved.result.meta.prompt} />
							{/each}
							<p class="hint">
								This image was paid for{c.unsaved.result.meta.costUsd !== null ? ` (${formatUsd(c.unsaved.result.meta.costUsd)})` : ''} but isn't in your library folder. It stays here until you save or download it, or leave this page.
							</p>
						</div>
						<div class="row">
							<button class="btn primary" type="button" disabled={isBusy} onclick={retrySave}>Try saving again</button>
							{#each c.unsaved.images as img, i (img.url)}
								<a class="btn" href={img.url} download={img.name}>Download{c.unsaved.images.length > 1 ? ` image ${i + 1}` : ''}</a>
							{/each}
							<button class="btn" type="button" disabled={isBusy} onclick={() => discardUnsaved()}>Discard</button>
						</div>
					</section>
				{/if}

				<SessionStage
					items={c.items}
					{current}
					{picked}
					busy={isBusy}
					oncontinue={setCurrent}
					onlatest={() => setCurrent(null)}
					onuseelsewhere={useElsewhere}
					ondelete={(item) => (trashAsk = { kind: 'image', item })}
					onopen={(item) => (viewing = item)}
				>
					<References
						refs={c.refs}
						{maxRefs}
						{sourceFiles}
						{sourceDir}
						{folderName}
						busy={isBusy}
						onfiles={addFiles}
						onsource={addSource}
						onresult={addDroppedResult}
						onremove={removeRef}
					/>
				</SessionStage>
			{:else if view === 'usage'}
				<UsageView bind:workspace={usageWorkspace} />
			{:else if view === 'alltrash'}
				{#if allTrash.length || trashedWorkspaces.length || allTrashSessions.length}
					<div class="panel empty-bar">
						<p class="hint">Emptying all trash permanently deletes every session and result below and every deleted workspace. Source folders stay in your library folder.</p>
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
				{#if allTrashSessions.length}
					{@render deletedSessions(allTrashSessions, true)}
				{/if}
				<section class="panel" aria-label="Deleted results in every workspace">
					<div class="panel-head">
						<p class="hint">
							{#if allTrash.length === 0}{allTrashSessions.length ? 'No images were deleted on their own.' : 'Nothing is in the trash in any workspace.'}{:else}{allTrash.length} deleted result{allTrash.length === 1 ? '' : 's'} across every workspace, most recently deleted first. Restore puts a result back in its own workspace.{/if}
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
				{#if trash.files > 0 || trash.sessions.length}
					<div class="panel empty-bar">
						<p class="hint">Emptying the trash permanently deletes these sessions and results and their images from your library folder. Other workspaces' trash is left alone.</p>
						<button class="btn small danger" type="button" bind:this={emptyButton} disabled={isBusy} onclick={askEmptyTrash}>Empty trash</button>
					</div>
				{/if}
				{#if trash.sessions.length}
					{@render deletedSessions(trash.sessions, false)}
				{/if}
				<section class="panel" aria-label="Deleted results">
					<div class="panel-head">
						<p class="hint">
							{#if trash.results === 0}{trash.sessions.length ? 'No images were deleted on their own.' : 'The trash is empty.'}{:else}{trash.results} deleted result{trash.results === 1 ? '' : 's'}, {formatBytes(trash.bytes)}, most recently deleted first.{/if}
						</p>
						{#if trash.results > 0}
							<LayoutToggle name="trash-layout" value={trashLayout} onchange={(v) => { trashLayout = v; saveLayout('layout:trash', v); }} />
						{/if}
					</div>
					{#if trashItems.length}
						<ResultCollection items={trashItems} busy={isBusy} layout={trashLayout} large onrestore={restore} ondeleteforever={askDeleteForever} />
					{/if}
				</section>
			{:else if view === 'library'}
				<section class="panel" aria-label="Sessions">
					<div class="panel-head">
						<a class="btn primary" href="#new"><Icon name="plus" size={16} />New session</a>
						{#if cards.length}
							<LayoutToggle name="library-layout" value={libraryLayout} onchange={(v) => { libraryLayout = v; saveLayout('layout:library', v); }} />
						{/if}
					</div>
					{#if cards.length}
						<p class="hint">{cards.length} session{cards.length === 1 ? '' : 's'}, most recently changed first. Open one to keep working on its image.</p>
						<SessionCollection {cards} layout={libraryLayout} working={workingSessions} />
					{:else if !libBusy}
						<div class="empty-library">
							<p><strong>No sessions in {currentWorkspace.name} yet.</strong></p>
							<p class="hint">A session is one image you work on: describe it, then refine it message by message. Start one with New session.</p>
						</div>
					{/if}
				</section>
			{/if}
		</main>

		{#if view === 'session' && cur}
			<aside class="rail" id="chat-rail" aria-label="Chat">
				<Chat
					c={cur}
					{current}
					{models}
					{chain}
					busy={isBusy}
					{elapsed}
					{maxRefs}
					{aspectValues}
					{resolutionValues}
					{cleanupOptions}
					onsend={() => send()}
					oncleanup={() => cleanUp()}
					onundo={undoCleanup}
					oncleanupmodel={setCleanupModel}
					ontoggleref={toggleRef}
					ontogglepin={togglePin}
					ontargetchange={onTargetChange}
					onsettingchange={onSettingChange}
					onshowframe={showFrame}
				/>
			</aside>
		{/if}
	</div>
</div>

<Toasts {toasts} />

{#if wsDialog === 'session' && cur?.session}
	<WorkspaceDialog
		mode="rename"
		heading="Rename session"
		hint="Up to 100 characters. New images are named after it."
		initial={cur.session.title}
		onsave={renameSessionNow}
		onclose={() => (wsDialog = null)}
	/>
{:else if wsDialog === 'create' || wsDialog === 'rename'}
	<WorkspaceDialog
		mode={wsDialog}
		initial={wsDialog === 'rename' ? currentWorkspace.name : ''}
		onsave={saveWorkspaceName}
		onclose={() => (wsDialog = null)}
	/>
{/if}

{#if viewing}
	<ImageDialog item={viewing} onclose={() => (viewing = null)} />
{/if}

{#if trashAsk}
	{@const ask = trashAsk}
	<ConfirmDialog
		title={ask.kind === 'session' ? `Delete session "${ask.c.title || 'Untitled session'}"?` : `Delete image #${ask.item.seq}?`}
		message={ask.kind === 'session'
			? `The session and its ${countOf(ask.c.items.length, 'image')} move to the trash. You can restore them together from Trash.`
			: `It moves to the trash and leaves this session's history. You can restore it from Trash.${picked && current && resultKey(current) === resultKey(ask.item) ? ' The latest image becomes the one you refine.' : ''}`}
		confirmLabel={ask.kind === 'session' ? 'Delete session' : 'Delete image'}
		onconfirm={() => (ask.kind === 'session' ? trashSessionNow(ask.c) : trashImageNow(ask.item))}
		onclose={() => (trashAsk = null)}
	/>
{/if}

{#if forgetSession}
	{@const t = forgetSession}
	<ConfirmDialog
		title={`Delete "${t.session.title || 'Untitled session'}" forever?`}
		message={`The session and its ${countOf(t.images, 'image')} are deleted from disk. This can't be undone. What they cost stays in the Usage view.`}
		confirmLabel="Delete forever"
		onconfirm={() => deleteSessionForeverNow(t)}
		onclose={() => (forgetSession = null)}
	/>
{/if}

{#snippet deletedSessions(list: TrashedSession[], showWorkspace: boolean)}
	<section class="panel" aria-labelledby={showWorkspace ? 'gone-sessions-all-h' : 'gone-sessions-h'}>
		<h2 id={showWorkspace ? 'gone-sessions-all-h' : 'gone-sessions-h'} class="panel-title">Deleted sessions</h2>
		<ul class="gone-ws">
			{#each list as t (t.session.id)}
				{@const name = t.session.title || 'Untitled session'}
				<li>
					<p>
						<strong>{name}</strong>
						<span class="hint">{showWorkspace ? `${t.workspaceName}, deleted` : 'Deleted'} {new Date(t.session.trashedAt!).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, {countOf(t.images, 'image')}</span>
					</p>
					<div class="row">
						<button class="btn small accent" type="button" disabled={isBusy} onclick={() => restoreSessionNow(t)}>Restore session<span class="visually-hidden"> {name}</span></button>
						<button class="btn small danger" type="button" disabled={isBusy} onclick={() => (forgetSession = t)}>Delete forever<span class="visually-hidden"> {name}</span></button>
					</div>
				</li>
			{/each}
		</ul>
	</section>
{/snippet}

{#if pickFor}
	{@const item = pickFor.item}
	<SessionPickDialog label={pickFor.label} {cards} exclude={pickFor.from ?? undefined} onpick={putOnBoard} onthis={item ? () => addResultRef(item) : undefined} onclose={() => (pickFor = null)} />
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
			...(a.sessions ? [`${countOf(a.sessions, 'deleted session')} and their images`] : []),
			...(a.results ? [`${a.results} deleted result${a.results === 1 ? '' : 's'} across every workspace (${a.files} file${a.files === 1 ? '' : 's'}, ${formatBytes(a.bytes)})`] : []),
			...(n ? [`${n} deleted workspace${n === 1 ? '' : 's'}: ${a.workspaces.join(', ')}`] : [])
		]}
		message={`These are deleted from disk. This can't be undone.${n ? ' Source folders of deleted workspaces stay in your library folder.' : ''} What they cost stays in the Usage view.`}
		confirmLabel="Delete permanently"
		onconfirm={emptyAllTrashNow}
		onclose={() => (emptyAll = null)}
	/>
{/if}

{#if cur?.fallback}
	<FallbackDialog options={cur.fallback.options} failures={cur.fallback.failures} onpick={pickFallback} onclose={closeFallback} />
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
			{[trash.sessions.length ? `${countOf(trash.sessions.length, 'session')} with ${countOf(trash.sessions.reduce((n, t) => n + t.images, 0), 'image')}` : '', trash.results || !trash.sessions.length ? `${countOf(trash.results, 'result')} (${trash.files} files, ${formatBytes(trash.bytes)})` : ''].filter(Boolean).join(' and ')} will be deleted from disk. This can't be undone.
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
	 * In a session the chat rail follows the main column in the DOM, so on phones it comes after the image,
	 * history and references. On wide screens it is pinned over the grid's empty third column.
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
	/* Where the columns scroll on their own, the centre's scrollbar is always shown, so content never shifts sideways when it starts to scroll. */
	@media (min-width: 50.01rem) {
		.center {
			overflow-y: scroll;
			/* A visible track, so the bar reads as part of the layout even when there's nothing to scroll. */
			scrollbar-color: var(--control) var(--surface-2);
		}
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

	/* Phone: top bar, then the image, history, references and chat in one scrolling column */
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
			border-top: 1px solid var(--grid);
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
		align-items: center;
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
	.ws-crumb {
		margin-right: 0.3em;
		color: var(--text-2);
		font-weight: 500;
	}
	a.ws-crumb {
		text-decoration: underline;
		text-decoration-color: var(--control);
		text-underline-offset: 0.2em;
	}
	a.ws-crumb:hover {
		color: var(--text);
		text-decoration-color: currentColor;
	}
	a.ws-crumb:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
		border-radius: 2px;
	}
	/* Same look as the workspace's Rename and Delete icons. */
	.ws-icon {
		display: grid;
		place-items: center;
		width: var(--target-main);
		height: var(--target-main);
		padding: 0;
		color: var(--text-2);
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.ws-icon:hover:not(:disabled) {
		color: var(--text);
		background: var(--surface-2);
	}
	.ws-icon:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.ws-icon:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-3);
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
	a.btn {
		text-decoration: none;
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
