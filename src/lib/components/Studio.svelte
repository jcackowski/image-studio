<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { formatUsd } from '#lib/client/api.ts';
	import { forgetImages, libUrl } from '#lib/client/library-image.ts';
	import { MIME, sniffImage } from '#lib/data/library.ts';
	import { outputBaseName } from '#lib/slug.ts';
	import * as api from '#lib/data/api.ts';
	import { isImageFile, makePreview } from '#lib/client/images.ts';
	import Sidebar from '#lib/components/Sidebar.svelte';
	import ModelPicker from '#lib/components/ModelPicker.svelte';
	import References from '#lib/components/References.svelte';
	import Ticket from '#lib/components/Ticket.svelte';
	import ResultCollection from '#lib/components/ResultCollection.svelte';
	import LayoutToggle from '#lib/components/LayoutToggle.svelte';
	import FallbackDialog from '#lib/components/FallbackDialog.svelte';
	import HistoryDialog from '#lib/components/HistoryDialog.svelte';
	import WorkspaceDialog from '#lib/components/WorkspaceDialog.svelte';
	import Progress from '#lib/components/Progress.svelte';
	import UsageView from '#lib/components/UsageView.svelte';
	import { stripReferenceLines } from '#lib/prompt.ts';
	import { resultKey } from '#lib/series.ts';
	import type {
		Attempt,
		CleanupResult,
		ClientRef,
		Draft,
		DraftReference,
		FallbackOption,
		GenerateResult,
		LibraryItem,
		ModelInfo,
		Preview,
		OutputSidecar,
		RefInfo,
		TrashedResult,
		UnsavedResult,
		Workspace
	} from '#lib/types.ts';
	interface Props {
		/** Name of the connected library folder, shown in the sidebar. */
		folderName: string;
		/** Opens the folder and key settings. */
		onsettings: () => void;
	}

	let { folderName, onsettings }: Props = $props();

	type Busy = '' | 'loading' | 'upload' | 'cleanup' | 'preview' | 'generate';

	let models = $state<ModelInfo[]>([]);
	let chain = $state<string[]>([]);
	let target = $state('');
	let refs = $state<ClientRef[]>([]);
	let idea = $state('');
	let aspect = $state('');
	let resolution = $state('');
	let draft = $state<Draft | null>(null);
	let cleanupModel = $state<string | null>(null);
	let override = $state<string | null>(null);
	let preview = $state<Preview | null>(null);
	let items = $state<LibraryItem[]>([]);
	/** The workspace that Studio, Library and Trash act on. */
	let workspace = $state('default');
	/** Every workspace that isn't trashed, Default first. */
	let workspaces = $state<Workspace[]>([{ id: 'default', name: 'Default', sourceDir: 'source' }]);
	const currentWorkspace = $derived(workspaces.find((w) => w.id === workspace) ?? workspaces[0]);
	/** Trashed results across every workspace, for All trash. */
	let allTrash = $state<TrashedResult[]>([]);
	/** The open New workspace or Rename dialog. */
	let wsDialog = $state<'create' | 'rename' | null>(null);
	let sourceFiles = $state<{ name: string; path: string }[]>([]);
	let sourceDir = $state('source');
	let busy = $state<Busy>('loading');
	let status = $state('');
	let error = $state('');
	let cleanupFailure = $state<{ message: string; attempts: Attempt[] } | null>(null);
	let fallback = $state<{ options: FallbackOption[]; failures: string[] } | null>(null);
	let sendButton = $state<HTMLButtonElement>();
	let ideaArea = $state<HTMLTextAreaElement>();

	/** The result being refined; new results record it as their parent. */
	let refining = $state<LibraryItem | null>(null);
	let reviseSignal = $state(0);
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
	const workspaceNames = $derived(new Map(allTrash.map((s) => [s.workspace!, s.workspaceName])));

	/** This workspace's Trash and All trash. */
	async function loadTrash() {
		try {
			[trash, allTrash] = await Promise.all([api.trash(workspace), api.allTrash()]);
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
		if (skipped.length) fail(`Couldn't read ${skipped.join(', ')}. Results from that workspace show in Default until the file is fixed.`);
	}

	function rememberWorkspace(id: string) {
		try {
			localStorage.setItem(WORKSPACE_KEY, id);
		} catch {
			// Storage can be unavailable; the workspace still applies for this visit.
		}
	}

	/** Makes another workspace current. The composer is kept; refining stops, since that result belongs to the old workspace. */
	async function switchWorkspace(id: string) {
		if (isBusy || id === workspace) return;
		workspace = id;
		rememberWorkspace(id);
		refining = null;
		historyFor = null;
		status = '';
		error = '';
		sourceFiles = [];
		sourceDir = currentWorkspace.sourceDir;
		busy = 'loading';
		try {
			await Promise.all([reloadLibrary(), loadTrash()]);
			status = `Switched to ${currentWorkspace.name}.`;
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	async function saveWorkspaceName(name: string) {
		if (wsDialog === 'create') {
			const w = await api.createWorkspace(name);
			await loadWorkspaces();
			await switchWorkspace(w.id);
			status = `Created ${w.name}. Its source artwork folder is ${w.sourceDir}.`;
		} else {
			const w = await api.renameWorkspace(workspace, name);
			await loadWorkspaces();
			status = `Renamed to ${w.name}.`;
		}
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
	async function postTrashAction(action: 'restore' | 'delete', item: LibraryItem) {
		const ws = item.workspace ?? workspace;
		if (action === 'restore') await api.restoreResult(ws, item.id);
		else await api.deleteForever(ws, item.id);
		// A result restored from the old trash/ folder moved, and a deleted one is gone, so their shown copies go.
		forgetImages([...item.files, ...item.files.map((f) => f.replace(/^trash\//, ''))]);
	}

	async function restore(item: LibraryItem) {
		busy = 'loading';
		error = '';
		const home = item.workspace && item.workspace !== workspace ? ` of ${workspaces.find((w) => w.id === item.workspace)?.name ?? 'its workspace'}` : '';
		try {
			await postTrashAction('restore', item);
			await Promise.all([reloadLibrary(), loadTrash()]);
			status = `Restored ${item.title ? `"${item.title}"` : 'the result'} to the Library${home}.`;
			await tick();
			mainEl?.focus();
		} catch (e) {
			fail(`Could not restore: ${(e as Error).message}`);
		} finally {
			busy = '';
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
		busy = 'loading';
		error = '';
		try {
			await postTrashAction('delete', item);
			await loadTrash();
			status = `Permanently deleted ${item.title ? `"${item.title}"` : 'the result'}.`;
			await tick();
			mainEl?.focus();
		} catch (e) {
			fail(`Could not delete: ${(e as Error).message}`);
		} finally {
			busy = '';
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
		emptyDialog?.close();
		busy = 'loading';
		error = '';
		try {
			const gone = trash.items.flatMap((t) => t.files);
			const body = await api.emptyTrash(workspace);
			forgetImages(gone);
			status = `Permanently deleted ${body.results} result${body.results === 1 ? '' : 's'} from the trash.`;
			await loadTrash();
		} catch (e) {
			fail(`Could not empty the trash: ${(e as Error).message}`);
		} finally {
			busy = '';
		}
	}

	// Seconds elapsed while a cleanup or generation runs, for the progress indicators.
	let elapsed = $state(0);
	$effect(() => {
		if (busy !== 'cleanup' && busy !== 'generate') return;
		elapsed = 0;
		const started = Date.now();
		const timer = setInterval(() => (elapsed = Math.floor((Date.now() - started) / 1000)), 1000);
		return () => clearInterval(timer);
	});
	// Buttons are disabled while busy, which drops keyboard focus to <body>. When the work ends,
	// put focus back on the control that started it, unless something else has taken focus since.
	let focusBeforeBusy: HTMLElement | null = null;
	$effect.pre(() => {
		if (busy !== '' && focusBeforeBusy === null) {
			const a = document.activeElement;
			focusBeforeBusy = a instanceof HTMLElement && a !== document.body ? a : null;
			return;
		}
		if (busy !== '') return;
		const el = focusBeforeBusy;
		focusBeforeBusy = null;
		tick().then(() => {
			const lost = !document.activeElement || document.activeElement === document.body;
			if (lost && el?.isConnected && !(el as HTMLButtonElement).disabled) el.focus();
		});
	});

	const ticketProgress = $derived(
		busy === 'generate' ? { label: 'Generating', seconds: elapsed } : busy === 'cleanup' && draft ? { label: 'Revising prompt', seconds: elapsed } : null
	);

	const model = $derived(models.find((m) => m.id === target));
	const maxRefs = $derived(model?.supported_parameters.input_references?.type === 'range' ? model.supported_parameters.input_references.max : 0);
	const aspectValues = $derived(enumValues('aspect_ratio'));
	const resolutionValues = $derived(enumValues('resolution'));
	const roles = $derived(new Map<string, DraftReference>((draft?.references ?? []).map((r) => [r.id, r])));
	const isBusy = $derived(busy !== '');

	function enumValues(name: string): string[] {
		const spec = model?.supported_parameters[name];
		return spec?.type === 'enum' ? spec.values.map(String) : [];
	}

	function fail(message: string) {
		error = message;
		status = '';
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
		status = '';
		error = '';
		await tick();
		mainEl?.focus();
	}

	onMount(async () => {
		readHash();
		libraryLayout = readLayout('layout:library');
		trashLayout = readLayout('layout:trash');
		try {
			workspace = localStorage.getItem(WORKSPACE_KEY) ?? 'default';
		} catch {
			// Storage can be unavailable; Default is used.
		}
		try {
			await loadWorkspaces();
		} catch (e) {
			workspace = 'default';
			fail((e as Error).message);
		}
		sourceDir = currentWorkspace.sourceDir;
		// The library comes from the folder and the models from OpenRouter; offline, the library still shows.
		const [m, lib] = await Promise.allSettled([api.models(), api.library(workspace)]);
		if (lib.status === 'fulfilled') items = lib.value.items;
		if (m.status === 'fulfilled') {
			models = [...m.value.models].sort((a, b) => a.name.localeCompare(b.name));
			chain = m.value.chain;
			target = m.value.chain[0];
		}
		const failures = [m, lib].filter((r) => r.status === 'rejected').map((r) => ((r as PromiseRejectedResult).reason as Error).message);
		if (failures.length) fail(failures.join(' '));
		loadTrash();
		busy = '';
	});

	async function reloadLibrary() {
		items = (await api.library(workspace)).items;
	}

	// ---------- References ----------

	function addRef(info: RefInfo, preview: string, label: string) {
		if (refs.some((r) => r.id === info.id)) return;
		refs = [...refs, { id: info.id, path: info.path, preview, label }];
	}

	async function addFiles(files: File[]) {
		const images = files.filter(isImageFile);
		const skipped = files.length - images.length;
		if (images.length === 0) {
			fail('Those files are not PNG, JPEG, WebP or GIF images.');
			return;
		}
		busy = 'upload';
		error = '';
		status = `Adding ${images.length} image${images.length === 1 ? '' : 's'}…`;
		try {
			for (const file of images) {
				const info = await api.addRefFile(file);
				addRef(info, await makePreview(file), file.name);
			}
			status = `Added ${images.length} image${images.length === 1 ? '' : 's'}.${skipped ? ` Skipped ${skipped} file${skipped === 1 ? '' : 's'} that were not images.` : ''}`;
			await refreshPreview();
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	async function loadSource() {
		try {
			({ dir: sourceDir, files: sourceFiles } = await api.sourceFiles(workspace));
		} catch (e) {
			fail((e as Error).message);
		}
	}

	async function addSource(name: string) {
		busy = 'upload';
		error = '';
		try {
			const info = await api.addSourceRef(workspace, name);
			const blob = await api.readImage(info.path);
			addRef(info, await makePreview(blob), name);
			status = `Added ${name}.`;
			await refreshPreview();
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	async function moveRef(i: number, by: -1 | 1) {
		const next = [...refs];
		[next[i], next[i + by]] = [next[i + by], next[i]];
		refs = next;
		status = `Moved image to position ${i + by + 1}.`;
		await refreshPreview();
	}

	async function removeRef(i: number) {
		const label = refs[i].label;
		refs = refs.filter((_, k) => k !== i);
		status = `Removed ${label}.`;
		await refreshPreview();
	}

	function onPaste(e: ClipboardEvent) {
		const files = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
		if (files.length === 0) return;
		e.preventDefault();
		addFiles(files);
	}

	// ---------- Cleanup ----------

	async function runCleanup(extra: { instructions?: string; previous?: Draft } = {}) {
		if (!idea.trim() && refs.length === 0) {
			fail('Type an idea or add at least one reference first.');
			return;
		}
		busy = 'cleanup';
		error = '';
		cleanupFailure = null;
		status = extra.instructions ? 'Revising the prompt with a free model…' : 'Cleaning up your idea with a free model…';
		try {
			const res: CleanupResult = await api.cleanup({
				idea,
				refs: refs.map((r) => ({ id: r.id, preview: r.preview })),
				targetModel: target,
				...extra
			});
			if (!res.ok) {
				cleanupFailure = { message: res.message, attempts: res.attempts };
				status = '';
				error = `${res.message} Nothing paid was used.`;
				return;
			}
			draft = res.draft;
			cleanupModel = res.model;
			override = null;
			status = res.cached ? 'Prompt ready (same input as before, so the saved draft was reused).' : 'Prompt ready. Check the work ticket.';
			await refreshPreview(true);
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	function useAsIs() {
		draft = { prompt: idea.trim(), references: refs.map((r) => ({ id: r.id, role: 'other', note: '' })), suggested: {}, questions: [] };
		cleanupModel = null;
		override = null;
		cleanupFailure = null;
		error = '';
		status = 'Using your text as the prompt.';
		refreshPreview(true);
	}

	function revise(instructions: string) {
		if (!draft) return;
		runCleanup({ instructions, previous: { ...draft, prompt: override ?? draft.prompt } });
	}

	// ---------- Review ----------

	function requestBody() {
		return {
			idea,
			draft: draft!,
			ui: { ...(aspect ? { aspect_ratio: aspect } : {}), ...(resolution ? { resolution } : {}) },
			...(override !== null ? { promptOverride: override } : {}),
			refIds: refs.map((r) => r.id),
			cleanupModel,
			model: target,
			parentId: refining ? resultKey(refining) : null,
			workspace
		};
	}

	async function refreshPreview(alreadyBusy = false) {
		if (!draft) return;
		const prev = busy;
		if (!alreadyBusy) busy = 'preview';
		try {
			preview = await api.preview(requestBody());
		} catch (e) {
			preview = null;
			fail(`Could not prepare the request: ${(e as Error).message}`);
		} finally {
			if (!alreadyBusy) busy = prev === 'preview' ? '' : prev;
		}
	}

	async function onSettingChange() {
		await refreshPreview();
	}

	async function onTargetChange() {
		const keep = (v: string, values: string[]) => (values.includes(v) ? v : '');
		aspect = keep(aspect, enumValues('aspect_ratio'));
		resolution = keep(resolution, enumValues('resolution'));
		await refreshPreview();
	}

	function saveEdit(text: string | null) {
		override = text;
		status = text === null ? 'Back to the cleaned-up prompt.' : 'Prompt edited. Send will use your text word for word.';
		refreshPreview();
	}

	// ---------- Generate ----------

	async function send(modelId = target) {
		if (!draft) return;
		busy = 'generate';
		error = '';
		const name = models.find((m) => m.id === modelId)?.name ?? modelId;
		status = `Generating with ${name}. This can take a minute…`;
		try {
			const res: GenerateResult = await api.generate({ ...requestBody(), model: modelId });
			const failures = res.attempts.map((a) => `${a.model}: ${a.error}`);
			if (res.kind === 'done') {
				await reloadLibrary();
				const used = res.sidecar.model.split('/').pop();
				const cost = res.sidecar.costUsd === null ? 'Cost not reported' : `Cost ${formatUsd(res.sidecar.costUsd)}`;
				status = `Saved ${res.sidecar.files.length} image${res.sidecar.files.length === 1 ? '' : 's'} from ${used}. ${cost}.${res.attempts.length ? ` ${res.attempts.length} model${res.attempts.length === 1 ? '' : 's'} failed first and were skipped.` : ''}`;
				await refreshPreview();
			} else if (res.kind === 'fallback') {
				status = '';
				fallback = { options: res.options, failures };
			} else if (res.kind === 'unsaved') {
				showUnsaved(res.unsaved, res.message);
			} else {
				fail(`${res.message}${failures.length ? ` (${failures.join(' | ')})` : ''}`);
			}
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	// ---------- A paid image that couldn't be saved ----------

	/** Kept in the page until it is saved or discarded; $state.raw so the image bytes aren't wrapped. */
	let unsaved = $state.raw<{ result: UnsavedResult; message: string; images: { url: string; name: string }[] } | null>(null);

	function showUnsaved(result: UnsavedResult, message: string) {
		discardUnsaved();
		const base = outputBaseName(result.meta.title, result.meta.model, new Date());
		const images = result.images.map((img, i) => {
			const ext = sniffImage(img.bytes) ?? 'png';
			const blob = new Blob([img.bytes as Uint8Array<ArrayBuffer>], { type: MIME[ext] });
			return { url: URL.createObjectURL(blob), name: result.images.length === 1 ? `${base}.${ext}` : `${base}-${i + 1}.${ext}` };
		});
		unsaved = { result, message, images };
		fail(message);
	}

	async function retrySave() {
		if (!unsaved) return;
		busy = 'generate';
		error = '';
		status = 'Saving the image again…';
		try {
			const sidecar = await api.saveUnsaved(unsaved.result);
			discardUnsaved();
			await reloadLibrary();
			status = `Saved ${sidecar.files.length} image${sidecar.files.length === 1 ? '' : 's'} to the library folder.`;
		} catch (e) {
			fail(`Still couldn't save it: ${(e as Error).message} You can download it instead.`);
		} finally {
			busy = '';
		}
	}

	function discardUnsaved() {
		for (const img of unsaved?.images ?? []) URL.revokeObjectURL(img.url);
		unsaved = null;
	}

	function warnBeforeLeaving(e: BeforeUnloadEvent) {
		// The browser shows its own "Leave site?" prompt; the unsaved image would be lost.
		if (unsaved) e.preventDefault();
	}

	async function closeFallback() {
		fallback = null;
		await tick();
		sendButton?.focus();
	}

	async function pickFallback(id: string) {
		fallback = null;
		target = id;
		await tick();
		sendButton?.focus();
		await send(id);
	}

	// ---------- Library ----------

	async function reuse(item: LibraryItem) {
		busy = 'loading';
		error = '';
		try {
			idea = item.idea;
			const loaded: ClientRef[] = [];
			for (const r of item.refs) {
				const blob = await api.readImage(r.path);
				loaded.push({ id: r.id, path: r.path, preview: await makePreview(blob), label: `Reference ${loaded.length + 1}` });
			}
			refs = loaded;
			if (models.some((m) => m.id === item.model)) target = item.model;
			aspect = item.settings.aspect_ratio ?? '';
			resolution = item.settings.resolution ?? '';
			draft = null;
			preview = null;
			override = null;
			refining = null;
			reviseSignal = 0;
			status = 'Loaded the idea, references and settings. Clean up to make a new work ticket.';
			if (view !== 'studio') history.pushState(null, '', '#studio');
			view = 'studio';
			await tick();
			ideaArea?.focus();
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	/** Loads a result as the image to edit, keeps its prompt and settings, and asks what should change. */
	async function refine(item: LibraryItem) {
		busy = 'loading';
		error = '';
		try {
			const out = await api.addOutputRef(workspace, item.files[0]);
			const outBlob = await api.readImage(item.files[0], item.sha256?.[0]);
			const loaded: ClientRef[] = [{ id: out.id, path: out.path, preview: await makePreview(outBlob), label: `Result #${item.seq}` }];
			for (const r of item.refs) {
				if (r.id === out.id) continue;
				const blob = await api.readImage(r.path);
				loaded.push({ id: r.id, path: r.path, preview: await makePreview(blob), label: `Reference ${loaded.length}` });
			}
			refs = loaded;
			idea = item.idea;
			if (models.some((m) => m.id === item.model)) target = item.model;
			aspect = item.settings.aspect_ratio ?? '';
			resolution = item.settings.resolution ?? '';
			draft = {
				...(item.title ? { title: item.title } : {}),
				prompt: stripReferenceLines(item.prompt),
				references: [
					{ id: out.id, role: 'edit-target', note: `result #${item.seq}, to be changed` },
					...loaded.slice(1).map((r) => ({ id: r.id, role: 'other' as const, note: '' }))
				],
				suggested: {},
				questions: []
			};
			cleanupModel = item.cleanupModel;
			override = null;
			cleanupFailure = null;
			refining = item;
			status = `Refining result #${item.seq}. Say what should change, or Send to try it again as is.`;
			if (view !== 'studio') history.pushState(null, '', '#studio');
			view = 'studio';
			await refreshPreview(true);
			reviseSignal += 1;
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	function stopRefining() {
		refining = null;
		status = 'No longer refining. New results start their own series.';
	}

	async function askDelete(item: LibraryItem) {
		deleteReturnFocus = document.activeElement as HTMLElement | null;
		deleteTarget = item;
		await tick();
		deleteDialog?.showModal();
	}

	async function confirmDelete() {
		const item = deleteTarget;
		deleteDialog?.close();
		if (!item) return;
		busy = 'loading';
		error = '';
		try {
			await api.trashResult(workspace, item.id);
			forgetImages(item.files);
			if (refining?.id === item.id) refining = null;
			await Promise.all([reloadLibrary(), loadTrash()]);
			status = 'Moved to the Trash. Restore it from the Trash view.';
			await tick();
			mainEl?.focus();
		} catch (e) {
			fail(`Could not delete: ${(e as Error).message}`);
		} finally {
			busy = '';
		}
	}
</script>

<svelte:window onpaste={onPaste} onhashchange={onHashChange} onbeforeunload={warnBeforeLeaving} />

<div class="shell" class:library={view !== 'studio'}>
	<div class="side">
		<Sidebar
			{view}
			libraryCount={items.length}
			trashCount={trash.results}
			allTrashCount={allTrash.length}
			{workspaces}
			current={workspace}
			switchDisabled={isBusy}
			onswitch={switchWorkspace}
			oncreate={() => (wsDialog = 'create')}
			onrename={() => (wsDialog = 'rename')}
			{folderName}
			settingsDisabled={isBusy}
			{onsettings}
		/>
	</div>

	<div class="center">
		<main class="main" bind:this={mainEl} tabindex="-1" aria-labelledby="view-h">
			<header class="view-head">
				<h1 id="view-h">
					{#if view === 'studio' || view === 'library' || view === 'trash'}<span class="ws-crumb">{currentWorkspace.name}<span aria-hidden="true">&nbsp;/</span><span class="visually-hidden"> workspace, </span></span>{/if}{({ studio: 'Studio', library: 'Library', trash: 'Trash', usage: 'Usage', alltrash: 'All trash' })[view]}
				</h1>
				<div class="messages">
					<p role="status" class="status">{status}</p>
					<div role="alert" class="alert">
						{#if error}<p class="error">{error}</p>{/if}
					</div>
				</div>
			</header>

			{#if view === 'studio'}
				{#if unsaved}
					<section class="panel unsaved" aria-labelledby="unsaved-h">
						<h2 id="unsaved-h" class="panel-title">Not saved yet</h2>
						<div class="unsaved-body">
							{#each unsaved.images as img (img.url)}
								<img src={img.url} alt={unsaved.result.meta.prompt} />
							{/each}
							<p class="hint">
								This image was paid for{unsaved.result.meta.costUsd !== null ? ` (${formatUsd(unsaved.result.meta.costUsd)})` : ''} but isn't in your library folder. It stays here until you save or download it, or leave this page.
							</p>
						</div>
						<div class="row">
							<button class="btn primary" type="button" disabled={isBusy} onclick={retrySave}>Try saving again</button>
							{#each unsaved.images as img, i (img.url)}
								<a class="btn" href={img.url} download={img.name}>Download{unsaved.images.length > 1 ? ` image ${i + 1}` : ''}</a>
							{/each}
							<button class="btn" type="button" disabled={isBusy} onclick={discardUnsaved}>Discard</button>
						</div>
					</section>
				{/if}
				{#if refining}
					<section class="panel refining" aria-label="Refining">
						<img src={libUrl(refining.files[0], refining.sha256?.[0])} alt="" />
						<p>
							<strong>Refining result #{refining.seq}{refining.title ? `: ${refining.title}` : ''}</strong>
							<span class="hint">
								Series so far: {refining.seriesSize} image{refining.seriesSize === 1 ? '' : 's'}, <span class="mono">{formatUsd(refining.seriesCost)}</span>{#if refining.seriesTokens}, <span class="mono">{refining.seriesTokens.toLocaleString()}</span> tokens{/if}. New images join it as versions refined from #{refining.seq}.
							</span>
						</p>
						<button class="btn small" type="button" disabled={isBusy} onclick={stopRefining}>Stop refining</button>
					</section>
				{/if}
				<section class="panel settings" aria-label="Image model settings">
					<div class="field model">
						<label for="model">Image model</label>
						<ModelPicker {models} {chain} bind:value={target} disabled={isBusy || models.length === 0} onchange={onTargetChange} />
					</div>
					<label class="field" for="aspect">
						Aspect
						<select id="aspect" bind:value={aspect} disabled={isBusy || aspectValues.length === 0} onchange={onSettingChange}>
							<option value="">{aspectValues.length ? 'Auto' : 'Not offered'}</option>
							{#each aspectValues as v (v)}<option value={v}>{v}</option>{/each}
						</select>
					</label>
					<label class="field" for="resolution">
						Resolution
						<select id="resolution" bind:value={resolution} disabled={isBusy || resolutionValues.length === 0} onchange={onSettingChange}>
							<option value="">{resolutionValues.length ? 'Auto' : 'Not offered'}</option>
							{#each resolutionValues as v (v)}<option value={v}>{v}</option>{/each}
						</select>
					</label>
					{#if target && !chain.includes(target)}
						<p class="hint wide">This model is outside the Nano Banana chain, so it is tried on its own with no automatic fallback.</p>
					{/if}
				</section>

				<section class="panel" aria-labelledby="idea-h">
					<div class="panel-head">
						<h2 id="idea-h" class="panel-title">Your idea</h2>
						<span class="hint">Rough is fine; a free model writes the full prompt.</span>
					</div>
					<label class="visually-hidden" for="idea">Your idea</label>
					<textarea id="idea" bind:this={ideaArea} bind:value={idea} rows="4" placeholder="e.g. a red fox curled up in snow at dusk, woodblock print style"></textarea>
					<div class="row">
						<button class="btn primary" type="button" disabled={isBusy} onclick={() => runCleanup()}>
							{#if busy === 'cleanup'}<Progress label={draft ? 'Revising prompt' : 'Cleaning up'} seconds={elapsed} />{:else}Clean up prompt{/if}
						</button>
						{#if busy === 'cleanup'}<span class="hint">Free models usually take 5 to 30 seconds.</span>{/if}
					</div>

					{#if cleanupFailure}
						<div class="failure">
							<p>The free cleanup models could not write a prompt. You can send your own text instead.</p>
							<details>
								<summary>What went wrong</summary>
								<ul>
									{#each cleanupFailure.attempts as a (a.model)}<li><span class="mono">{a.model}</span>: {a.error}</li>{/each}
								</ul>
							</details>
							<div class="row">
								<button class="btn" type="button" disabled={!idea.trim()} onclick={useAsIs}>Use my text as-is</button>
								<button class="btn" type="button" onclick={() => runCleanup()}>Try again</button>
							</div>
						</div>
					{/if}
				</section>

				<References
					{refs}
					{roles}
					{maxRefs}
					{sourceFiles}
					{sourceDir}
					busy={isBusy}
					onfiles={addFiles}
					onsource={addSource}
					onmove={moveRef}
					onremove={removeRef}
					onopensource={loadSource}
				/>
			{:else if view === 'usage'}
				<UsageView />
			{:else if view === 'alltrash'}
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
				<section class="panel" aria-label="Deleted results">
					<div class="panel-head">
						<p class="hint">
							{#if trash.results === 0}The trash is empty. Results you delete from the Library land here until you restore them or empty the trash.{:else}{trash.results} deleted result{trash.results === 1 ? '' : 's'}, {formatBytes(trash.bytes)}, most recently deleted first.{/if}
						</p>
						<div class="head-actions">
							{#if trash.results > 0}
								<LayoutToggle name="trash-layout" value={trashLayout} onchange={(v) => { trashLayout = v; saveLayout('layout:trash', v); }} />
							{/if}
							<button class="btn small danger" type="button" bind:this={emptyButton} disabled={isBusy || trash.files === 0} onclick={askEmptyTrash}>Empty trash</button>
						</div>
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
			<aside class="rail" aria-label="Work ticket">
				{#if draft}
					<Ticket
						progress={ticketProgress}
						{reviseSignal}
						{draft}
						{preview}
						ticketNo={items.length + 1}
						{cleanupModel}
						seriesCost={refining ? refining.seriesCost : null}
						busy={isBusy}
						{maxRefs}
						refCount={refs.length}
						{override}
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

{#if wsDialog}
	<WorkspaceDialog
		mode={wsDialog}
		initial={wsDialog === 'rename' ? currentWorkspace.name : ''}
		onsave={saveWorkspaceName}
		onclose={() => (wsDialog = null)}
	/>
{/if}

{#if fallback}
	<FallbackDialog options={fallback.options} failures={fallback.failures} onpick={pickFallback} onclose={closeFallback} />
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
		display: grid;
		grid-template-columns: var(--sidebar-w) minmax(0, 1fr) var(--rail-w);
		height: 100vh;
		height: 100dvh;
		background: var(--bg);
	}
	.shell.library {
		grid-template-columns: var(--sidebar-w) minmax(0, 1fr);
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
		width: var(--rail-w);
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

	.view-head {
		display: flex;
		align-items: center;
		gap: var(--s-4);
		flex-wrap: wrap;
		min-height: 3.5rem;
		padding: var(--s-3) var(--s-5);
		border-bottom: 1px solid var(--grid);
	}
	h1 {
		font-size: var(--step-1);
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	.messages {
		flex: 1;
		min-width: 12rem;
		font-size: var(--step--1);
	}
	.status {
		color: var(--text-2);
	}
	.status:empty,
	.alert:empty {
		display: none;
	}
	.alert :global(.error) {
		overflow-wrap: anywhere;
	}

	.settings {
		grid-template-columns: minmax(0, 2fr) repeat(2, minmax(0, 1fr));
		gap: var(--s-3);
	}
	.settings .wide {
		grid-column: 1 / -1;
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
