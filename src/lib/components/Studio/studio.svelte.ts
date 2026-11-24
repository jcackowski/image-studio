import { createContext } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { goto } from '$app/navigation';
import * as api from '#lib/data/api.ts';
import { Composer } from '#lib/client/composer.svelte.ts';
import { plural } from '#lib/client/format.ts';
import { readPref, writePref } from '#lib/client/prefs.ts';
import { routes } from '#lib/client/routes.ts';
import { Toasts } from '#lib/client/toasts.svelte.ts';
import { CLEANUP_CHAIN, DEFAULT_PINS, PLAN_CHAIN } from '#lib/config.ts';
import { TrashState } from '#lib/components/Trash/trash.svelte.ts';
import type { CleanupModelInfo, ModelInfo, SessionCard, SessionItem, Workspace } from '#lib/types.ts';

export type Layout = 'grid' | 'list';

const WORKSPACE_KEY = 'workspace';
const DEFAULT_WORKSPACE: Workspace = { id: 'default', name: 'Default', sourceDir: 'source' };

/**
 * The app's state while a library folder is connected: models, workspaces, the Library, the open sessions and
 * the Trash, with the actions that change them. One per connection, shared with every view through context.
 */
export class StudioState {
	/** Image models from OpenRouter's catalog, by name. */
	models = $state<ModelInfo[]>([]);
	/** The generation chain: models tried in turn. */
	chain = $state<string[]>([]);
	/** Models that can clean up a prompt, free and paid; empty when the list couldn't be loaded. */
	/** Chat models that return schema-checked JSON: Plan can use any of them. */
	chatModels = $state<CleanupModelInfo[]>([]);
	/** The ones that also read images, which Clean up needs. */
	readonly cleanupModels = $derived(this.chatModels.filter((m) => m.vision));

	/** The workspace the Library, its sessions and Trash act on. */
	workspace = $state('default');
	/** Every workspace that isn't trashed, Default first. */
	workspaces = $state<Workspace[]>([DEFAULT_WORKSPACE]);
	readonly currentWorkspace = $derived(this.workspaces.find((w) => w.id === this.workspace) ?? this.workspaces[0]);
	/** The current workspace's sessions, as the Library lists them. */
	cards = $state<SessionCard[]>([]);
	/** The current workspace's live results, in sessions or not (for the delete warning). */
	resultCount = $state(0);
	sourceFiles = $state<{ name: string; path: string }[]>([]);
	sourceDir = $state('source');
	/** Set while the Library, Trash or a switch is loading or changing files; separate from each session's own task. */
	libBusy = $state(true);
	/** Set once start-up has loaded the workspaces and models, so views can open what the address names. */
	ready = $state(false);

	/** The open New workspace or Rename workspace dialog. */
	wsDialog = $state<'create' | 'rename' | null>(null);
	/** The open warning: deleting the current workspace, or deleting a trashed one forever. */
	wsConfirm = $state<{ kind: 'trash' | 'forever'; workspace: Workspace; results: number } | null>(null);
	/** The Usage view's workspace filter (null: all); kept while switching views, reset on reload. */
	usageWorkspace = $state<string | null>(null);
	libraryLayout = $state<Layout>(readPref('layout:library') === 'list' ? 'list' : 'grid');
	trashLayout = $state<Layout>(readPref('layout:trash') === 'list' ? 'list' : 'grid');

	readonly toasts = new Toasts();
	readonly trash: TrashState = new TrashState(this);

	/** One Composer per session opened in this visit (keyed by session id, or new:<workspace> before its file exists). */
	readonly composers = new SvelteMap<string, Composer>();
	/** The open session, in the session view. */
	cur = $state<Composer | null>(null);

	/** Sessions with a task running, by session id, and what they're doing; for the Library's markers. */
	readonly workingSessions = $derived(new Map([...this.composers.values()].filter((c) => c.working).map((c) => [c.key, describe(c)])));
	/** Workspaces with a task running, for the sidebar's markers. */
	readonly working = $derived(new Map([...this.composers.values()].filter((c) => c.working).map((c) => [c.workspace, describe(c)])));
	readonly anyTaskRunning = $derived([...this.composers.values()].some((c) => c.busy !== ''));
	/** The open session is busy, or the Library is changing. */
	readonly isBusy = $derived((this.cur?.busy ?? '') !== '' || this.libBusy);

	constructor(readonly folderName: string) {}

	// ---------- Messages ----------

	/** A message about the Library, Trash or workspaces rather than one session. */
	say(text: string) {
		this.toasts.set('app:status', 'status', text);
	}
	sayError(text: string) {
		this.toasts.set('app:error', 'error', text);
	}

	// ---------- Start-up ----------

	/** Loads the workspaces, models and Library; the library still shows when OpenRouter can't be reached. */
	async init() {
		this.workspace = readPref(WORKSPACE_KEY) ?? 'default';
		const failures: string[] = [];
		try {
			const moved = await api.migrateLibrary();
			if (moved) this.say(`Moved ${plural(moved, 'deleted result')} from the old trash folder into the Trash.`);
		} catch (e) {
			failures.push(`Couldn't move the old trash folder's results: ${(e as Error).message}`);
		}
		try {
			await this.loadWorkspaces();
		} catch (e) {
			this.workspace = 'default';
			failures.push((e as Error).message);
		}
		this.sourceDir = this.currentWorkspace.sourceDir;
		const [m, cm] = await Promise.allSettled([api.models(), api.planModels()]);
		// Without the chat model list the pickers show only the free chains; Clean up and Plan still work.
		if (cm.status === 'fulfilled') this.chatModels = cm.value;
		if (m.status === 'fulfilled') {
			this.models = [...m.value.models].sort((a, b) => a.name.localeCompare(b.name));
			this.chain = m.value.chain;
		} else failures.push((m.reason as Error).message);
		this.libBusy = false;
		this.ready = true;
		await this.reloadCards().catch((e) => failures.push((e as Error).message));
		if (failures.length) this.sayError(failures.join(' '));
		this.loadSource();
		this.trash.load();
	}

	// ---------- Library ----------

	async reloadCards() {
		const ws = this.workspace;
		const r = await api.sessionCards(ws);
		if (ws !== this.workspace) return;
		this.cards = r.cards;
		this.resultCount = r.results;
		if (r.skipped.length) this.sayError(`Couldn't read ${r.skipped.join(', ')}. Those sessions are left out until the files are fixed.`);
	}

	setLayout(which: 'library' | 'trash', value: Layout) {
		if (which === 'library') this.libraryLayout = value;
		else this.trashLayout = value;
		writePref(`layout:${which}`, value);
	}

	/** Lists the current workspace's source folder; also run when the window regains focus, after adding files in Explorer. */
	async loadSource() {
		const ws = this.workspace;
		try {
			const r = await api.sourceFiles(ws);
			if (ws === this.workspace) ({ dir: this.sourceDir, files: this.sourceFiles } = r);
		} catch (e) {
			this.sayError((e as Error).message);
		}
	}

	/** The values a model accepts for an enum parameter (aspect_ratio, resolution); empty when it has none. */
	enumValues(name: string, modelId: string): string[] {
		const spec = this.models.find((m) => m.id === modelId)?.supported_parameters[name];
		return spec?.type === 'enum' ? spec.values.map(String) : [];
	}

	// ---------- Sessions ----------

	makeComposer(ws: string): Composer {
		const c = new Composer(ws);
		// Messages show as toasts, one status and one error per session; another session's are named.
		c.onmessage = (kind, text) => {
			const shown = text && c !== this.cur ? `${c.title}: ${text}` : text;
			this.toasts.set(`${c.key}:${kind}`, kind, shown, () => c.working);
		};
		c.target = this.chain[0] ?? '';
		c.pins = [...DEFAULT_PINS];
		c.cleanupModel = this.workspaces.find((w) => w.id === ws)?.cleanupModel ?? CLEANUP_CHAIN[0];
		c.planModel = PLAN_CHAIN[0];
		return c;
	}

	/** Opens a session (or a new one, for null) in the current workspace; an unknown id goes back to the Library. */
	async openSession(id: string | null): Promise<Composer | null> {
		if (id === null) {
			const key = `new:${this.workspace}`;
			let c = this.composers.get(key);
			if (!c) {
				c = this.makeComposer(this.workspace);
				this.composers.set(key, c);
			}
			this.cur = c;
			return c;
		}
		const open = this.composers.get(id);
		if (open && open.workspace === this.workspace) {
			this.cur = open;
			return open;
		}
		this.libBusy = true;
		try {
			const s = await api.getSession(this.workspace, id);
			const c = this.makeComposer(this.workspace);
			c.load(s, await api.sessionItems(this.workspace, id));
			if (!c.target) c.target = this.chain[0] ?? '';
			this.composers.set(id, c);
			this.cur = c;
			return c;
		} catch (e) {
			this.cur = null;
			this.sayError(`Couldn't open that session: ${(e as Error).message}`);
			await goto(routes.library, { replace: true });
			return null;
		} finally {
			this.libBusy = false;
		}
	}

	/** Leaving the session view; a task running in the session keeps going. */
	closeSession() {
		this.cur = null;
	}

	/** Writes a new session's file the first time it has something in it: a message or a reference. */
	async ensureSession(c: Composer) {
		if (c.session) return;
		const s = await api.createSession(c.workspace, { ...c.fields(), ...(c.newTitle ? { title: c.newTitle, named: true } : {}) });
		c.newTitle = '';
		c.session = s;
		this.composers.delete(c.key);
		c.key = s.id;
		this.composers.set(s.id, c);
		// The new session gets its own address; the same page stays, so nothing on it moves.
		if (this.cur === c) await goto(routes.session(s.id), { replace: true, reset: false });
		if (c.workspace === this.workspace) await this.reloadCards();
	}

	/** Saves the board, toggles, pins and settings to the session file. */
	async persist(c: Composer) {
		if (!c.session) return;
		try {
			c.session = await api.updateSession(c.workspace, c.session.id, c.fields());
		} catch (e) {
			c.fail(`Couldn't save the session: ${(e as Error).message}`);
		}
	}

	async reloadItems(c: Composer) {
		if (c.session) c.items = await api.sessionItems(c.workspace, c.session.id);
	}

	/** The image a session refines: the one you picked, else its latest. */
	currentItem(c: Composer): SessionItem | null {
		return api.currentOf(c.session ?? { currentResult: null }, c.items);
	}

	/** Frees a paid image that couldn't be saved. */
	discardUnsaved(c: Composer) {
		for (const img of c.unsaved?.images ?? []) URL.revokeObjectURL(img.url);
		c.unsaved = null;
	}

	// ---------- Workspaces ----------

	/** Reloads the workspace list, keeping the current one if it still exists, otherwise Default. */
	async loadWorkspaces() {
		const { workspaces: all, skipped } = await api.workspaces();
		this.workspaces = all.filter((w) => !w.trashedAt);
		if (!this.workspaces.some((w) => w.id === this.workspace)) this.workspace = 'default';
		if (skipped.length) this.sayError(`Couldn't read ${skipped.join(', ')}. Results from that workspace show in Default until the file is fixed.`);
	}

	/** Makes another workspace current and shows its Library. A task running elsewhere keeps going and finishes there. */
	async switchWorkspace(id: string) {
		if (this.libBusy || id === this.workspace) return;
		this.workspace = id;
		writePref(WORKSPACE_KEY, id);
		this.cur = null;
		this.sourceFiles = [];
		this.sourceDir = this.currentWorkspace.sourceDir;
		this.libBusy = true;
		try {
			await goto(routes.library);
			await Promise.all([this.reloadCards(), this.trash.load(), this.loadSource()]);
			this.say(`Switched to ${this.currentWorkspace.name}.`);
		} catch (e) {
			this.sayError((e as Error).message);
		} finally {
			this.libBusy = false;
		}
	}

	async createWorkspace(name: string) {
		const w = await api.createWorkspace(name);
		await this.loadWorkspaces();
		await this.switchWorkspace(w.id);
		this.say(`Created ${w.name}. Its source artwork folder is ${w.sourceDir}.`);
	}

	async renameWorkspace(name: string) {
		const w = await api.renameWorkspace(this.workspace, name);
		await this.loadWorkspaces();
		this.say(`Renamed to ${w.name}.`);
	}

	/** Opens the warning for deleting the current workspace; Default and a workspace with a task running are refused. */
	askDeleteWorkspace() {
		if (this.workspace === 'default') {
			this.sayError("Default can't be deleted: there must always be one workspace.");
			return;
		}
		if (this.working.has(this.workspace)) {
			this.sayError(`Wait for the work running in ${this.currentWorkspace.name} to finish before deleting it.`);
			return;
		}
		this.wsConfirm = { kind: 'trash', workspace: this.currentWorkspace, results: this.resultCount };
	}

	/** Moves a workspace and its results to the trash, drops its open sessions, and goes to Default. */
	async trashWorkspace(w: Workspace) {
		const { results } = await api.trashWorkspace(w.id);
		for (const [key, c] of [...this.composers]) {
			if (c.workspace !== w.id) continue;
			this.discardUnsaved(c);
			this.composers.delete(key);
		}
		this.cur = null;
		this.libBusy = true;
		try {
			await this.loadWorkspaces();
			writePref(WORKSPACE_KEY, this.workspace);
			await goto(routes.library);
			await Promise.all([this.reloadCards(), this.trash.load(), this.loadSource()]);
		} finally {
			this.libBusy = false;
		}
		this.say(`Deleted "${w.name}" and moved its ${plural(results, 'result')} to the trash. Restore it from All trash.`);
	}

	async restoreWorkspace(w: Workspace) {
		this.libBusy = true;
		try {
			const { results } = await api.restoreWorkspace(w.id);
			await this.loadWorkspaces();
			await Promise.all([this.reloadCards(), this.trash.load()]);
			this.say(`Restored "${w.name}" with ${plural(results, 'result')}.`);
		} catch (e) {
			this.sayError(`Could not restore "${w.name}": ${(e as Error).message}`);
		} finally {
			this.libBusy = false;
		}
	}

	/** Deletes a trashed workspace and its results for good; its source folder stays on disk. */
	async deleteWorkspaceForever(w: Workspace) {
		const { results, sourceDir } = await api.deleteWorkspaceForever(w.id);
		this.libBusy = true;
		try {
			await this.loadWorkspaces();
			await this.trash.load();
		} finally {
			this.libBusy = false;
		}
		this.say(`Permanently deleted "${w.name}" and its ${plural(results, 'result')}. Its source folder, ${sourceDir}, was left in your library folder.`);
	}
}

function describe(c: Composer): string {
	return c.busy === 'generate' ? 'generating' : c.busy === 'plan' ? 'planning' : 'cleaning up';
}

/** The connected studio, for every view under the app shell. */
export const [getStudio, setStudio] = createContext<StudioState>();
