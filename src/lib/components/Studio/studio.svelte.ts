import { createContext } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { goto } from '$app/navigation';
import * as api from '#lib/data/api.ts';
import { Composer } from '#lib/client/composer.svelte.ts';
import { plural, shortModel } from '#lib/client/format.ts';
import { CHEAP_CLEANUP_MODEL, DEFAULT_CLEANUP_MODEL } from '#lib/config.ts';
import { readFallbackModel, resolveFallbackModel, writeFallbackModel } from '#lib/client/fallback.ts';
import { readPref, writePref } from '#lib/client/prefs.ts';
import { routes } from '#lib/client/routes.ts';
import { sessionSortFrom, type SessionSort } from '#lib/client/sort-sessions.ts';
import { Toasts, type ToastOptions } from '#lib/client/toasts.svelte.ts';
import { recipeNameProblem } from '#lib/recipe-rules.ts';
import { blankSession, DEFAULT_SHAPE, fitShape, setCleanupModel, setTarget } from '#lib/session-changes.ts';
import { askedShape, nextMessage, shapeSettled, markedMessage, type CleanupNotes, type NextMessage } from '#lib/session-request.ts';
import { TrashState } from '#lib/components/Trash/trash.svelte.ts';
import { FORMATS } from '#lib/types.ts';
import { cleanupModelFor, mustAsk, readCleanupChoice, writeCleanupChoice, type CleanupChoice } from '#lib/client/cleanup-choice.ts';
import { track } from '#lib/client/analytics.ts';
import type { CleanupModelInfo, ModelInfo, Recipe, Session, SessionCard, SessionItem, Shape, SkippedFile, Workspace, WorkspaceEdit } from '#lib/types.ts';

export type Layout = 'grid' | 'list';

const WORKSPACE_KEY = 'workspace';
/** The aspect and resolution last chosen for new images in this browser. */
const NEW_ASPECT_KEY = 'new-image:aspect';
const NEW_RESOLUTION_KEY = 'new-image:resolution';

/**
 * Whether the next message is marked changes: areas are marked, or the box asks for them (an image to work on, with
 * no whole-image change or restyle chosen; messagePlan also needs the image).
 */
export function isMarking(c: Composer): boolean {
	return c.marks.length > 0 || (!c.wholeImage && c.session.restyle === null);
}
/** Stands in for Default until the workspace files have been read. */
const DEFAULT_WORKSPACE: Workspace = { format: FORMATS.workspace, id: 'default', name: 'Default', createdAt: '', trashedAt: null, cleanupModel: null, description: '', rules: [] };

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
	/** Chat models that return schema-checked JSON. */
	chatModels = $state<CleanupModelInfo[]>([]);
	/** The ones that also read images, which Clean up needs. */
	readonly cleanupModels = $derived(this.chatModels.filter((m) => m.vision));
	/** The paid backup for slow or failed free models, as saved in this browser (null: the default). */
	paidFallbackSaved = $state(readFallbackModel());
	/** The backup actually used, and whether the saved one has left OpenRouter's list. */
	readonly paidFallback = $derived(resolveFallbackModel(this.paidFallbackSaved, this.chatModels));
	readonly paidFallbackName = $derived(this.chatModels.find((m) => m.id === this.paidFallback.id)?.name ?? shortModel(this.paidFallback.id));

	/** Which model Clean up starts with in this browser: the paid default, the cheaper one or free; null until it has been asked. */
	cleanupChoice = $state(readCleanupChoice());
	readonly cleanupDefaultName = $derived(this.#plainName(DEFAULT_CLEANUP_MODEL));
	readonly cleanupCheapName = $derived(this.#plainName(CHEAP_CLEANUP_MODEL));

	/** The workspace the Library, its sessions and Trash act on. */
	workspace = $state('default');
	/** Every workspace that isn't trashed, Default first. */
	workspaces = $state<Workspace[]>([DEFAULT_WORKSPACE]);
	readonly currentWorkspace = $derived(this.workspaces.find((w) => w.id === this.workspace) ?? this.workspaces[0]);
	/** The current workspace's sessions, most recently changed first; the Library puts them in `librarySort`'s order. */
	cards = $state<SessionCard[]>([]);
	/** The current workspace's live results, in sessions or not (for the delete warning). */
	resultCount = $state(0);
	/** Set while the Library, Trash or a switch is loading or changing files; separate from each session's own task. */
	libBusy = $state(true);
	/** Set once start-up has loaded the workspaces and models, so views can open what the address names. */
	ready = $state(false);
	/** Set once the Library's sessions have first been read, or couldn't be: before that, an empty list means nothing. */
	opened = $state(false);

	/** The open New workspace or Workspace details dialog. */
	wsDialog = $state<'create' | 'details' | null>(null);
	/** The open warning: deleting the current workspace, or deleting a trashed one forever. */
	wsConfirm = $state<{ kind: 'trash' | 'forever'; workspace: Workspace; results: number } | null>(null);
	/** Every recipe that isn't in the trash, by name. Recipes belong to no workspace. */
	recipes = $state<Recipe[]>([]);

	/** The Usage view's workspace filter (null: all); kept while switching views, reset on reload. */
	usageWorkspace = $state<string | null>(null);
	libraryLayout = $state<Layout>(readPref('layout:library') === 'list' ? 'list' : 'grid');
	librarySort = $state<SessionSort>(sessionSortFrom(readPref('sort:library')));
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
	/** Also true while Clean up has questions open: what they are about can't change until they are answered or stopped. */
	readonly isLocked = $derived(this.isBusy || (this.cur?.cleaning ?? null) !== null);


	// ---------- Messages ----------

	/** A message about the Library, Trash or workspaces rather than one session; with `link`, it stays until dismissed. */
	say(text: string, opts: Pick<ToastOptions, 'link' | 'stays'> = {}) {
		this.toasts.set('app:status', 'status', text, opts);
	}
	sayError(text: string, opts: Pick<ToastOptions, 'link'> = {}) {
		this.toasts.set('app:error', 'error', text, opts);
	}
	/** Says which files couldn't be read and what is left out, with a link to move them out of the way in All trash. */
	sayUnreadable(files: SkippedFile[], what: string) {
		this.sayError(`Couldn't read ${files.map((f) => f.path).join(', ')}. ${what}`, { link: { href: routes.allTrash, label: 'Review unreadable files' } });
	}

	/** Saves the paid backup model in this browser. */
	setPaidFallback(id: string) {
		writeFallbackModel(id);
		this.paidFallbackSaved = readFallbackModel();
	}

	/** A chat model's name without its maker: "Claude Opus 5.6". */
	#plainName(id: string): string {
		return this.chatModels.find((m) => m.id === id)?.name.replace(/^[^:]+: /, '') ?? shortModel(id);
	}

	/** Saves which model Clean up starts with in this browser. */
	setCleanupChoice(choice: CleanupChoice) {
		writeCleanupChoice(choice);
		this.cleanupChoice = choice;
	}

	/** The model a session's Clean up starts with. */
	cleanupModelOf(c: Composer): string {
		return cleanupModelFor(c.session.cleanupModel, this.cleanupChoice);
	}

	/** Whether Clean up in a session first asks about the paid default. */
	asksCleanupModel(c: Composer): boolean {
		return mustAsk(c.session.cleanupModel, this.cleanupChoice);
	}

	// ---------- Start-up ----------

	/** Loads the workspaces, models and Library; the library still shows when OpenRouter can't be reached. */
	async init() {
		this.workspace = readPref(WORKSPACE_KEY) ?? 'default';
		const failures: string[] = [];
		// Fetched while the library opens: they need nothing from it, and neither should wait for the other.
		const catalogs = Promise.allSettled([api.models(), api.chatModels()]);
		let converted: { files: number; backup: string | null; defaultRecreated: boolean } = { files: 0, backup: null, defaultRecreated: false };
		try {
			converted = await api.openLibrary();
			await this.loadWorkspaces();
		} catch (e) {
			this.workspace = 'default';
			failures.push((e as Error).message);
		}
		const [m, cm] = await catalogs;
		// Without the chat model list the pickers show only the free chains; Clean up still works.
		if (cm.status === 'fulfilled') this.chatModels = cm.value;
		if (m.status === 'fulfilled') {
			this.models = [...m.value.models].sort((a, b) => a.name.localeCompare(b.name));
			this.chain = m.value.chain;
		} else failures.push((m.reason as Error).message);
		this.libBusy = false;
		this.ready = true;
		await this.reloadCards().catch((e) => failures.push((e as Error).message));
		this.opened = true;
		if (failures.length) this.sayError(failures.join(' '));
		if (converted.defaultRecreated) {
			this.say("The Default workspace's file was empty, probably from a save that was cut short, so it was made again. Its sessions and results are all there; its name, description and rules are back to their defaults.", { stays: true });
		}
		if (converted.backup) this.say(`Updated ${plural(converted.files, 'library file')} for this version of the app. The originals are in ${converted.backup}.`, { stays: true });
		this.trash.load();
		this.loadRecipes();
	}

	// ---------- Library ----------

	async reloadCards() {
		const ws = this.workspace;
		const r = await api.sessionCards(ws);
		if (ws !== this.workspace) return;
		this.cards = r.cards;
		this.resultCount = r.results;
		if (r.skipped.length) this.sayUnreadable(r.skipped, 'Those sessions are left out until the files are fixed or moved.');
	}

	setLayout(which: 'library' | 'trash', value: Layout) {
		if (which === 'library') this.libraryLayout = value;
		else this.trashLayout = value;
		writePref(`layout:${which}`, value);
	}

	setLibrarySort(value: SessionSort) {
		this.librarySort = value;
		writePref('sort:library', value);
	}

	/** The values a model accepts for an enum parameter (aspect_ratio, resolution); empty when it has none. */
	enumValues(name: string, modelId: string): string[] {
		const spec = this.models.find((m) => m.id === modelId)?.supported_parameters[name];
		return spec?.type === 'enum' ? spec.values.map(String) : [];
	}

	/** The aspect ratios and resolutions a model offers, as setTarget takes them. */
	offers(modelId: string): { aspect: string[]; resolution: string[] } {
		return { aspect: this.enumValues('aspect_ratio', modelId), resolution: this.enumValues('resolution', modelId) };
	}

	/** `shape` fitted to what a model offers (fitShape); as it is when the model isn't in the catalog. */
	fitFor(shape: Shape, modelId: string): Shape {
		return this.models.some((m) => m.id === modelId) ? fitShape(shape, this.offers(modelId)) : shape;
	}

	/** The shape a new session starts with: the last one chosen in this browser, else the app's defaults. */
	lastNewImage(): Shape {
		return { aspect: readPref(NEW_ASPECT_KEY) ?? DEFAULT_SHAPE.aspect, resolution: readPref(NEW_RESOLUTION_KEY) ?? DEFAULT_SHAPE.resolution };
	}

	/** Remembers the shape chosen for new images, for the next session in this browser. */
	rememberNewImage(shape: Shape) {
		if (shape.aspect) writePref(NEW_ASPECT_KEY, shape.aspect);
		if (shape.resolution) writePref(NEW_RESOLUTION_KEY, shape.resolution);
	}

	/** The aspect and resolution the next message asks for (askedShape), as messagePlan decides what it is. */
	askedShape(c: Composer): Shape {
		return askedShape({ working: this.workingItem(c) !== null, marked: isMarking(c), newImage: c.session.newImage, reshape: c.reshape });
	}

	/** Whether the new image's shape was chosen in Advanced, so Send needn't ask it (shapeSettled). */
	shapeSettled(c: Composer): boolean {
		return shapeSettled(c.shapeChosen, this.offers(c.session.target));
	}

	/** The most reference images a model takes; 0 when it takes none or isn't in the catalog. */
	maxRefs(modelId: string): number {
		const spec = this.models.find((m) => m.id === modelId)?.supported_parameters.input_references;
		return spec?.type === 'range' ? spec.max : 0;
	}

	// ---------- Sessions ----------

	/** A composer for a new session in a workspace, not yet written: the first image model, and the workspace's Clean up model. */
	makeComposer(ws: string): Composer {
		const target = this.chain[0] ?? '';
		const draft = blankSession(ws, api.newSessionId(), new Date().toISOString(), {
			target,
			newImage: this.fitFor(this.lastNewImage(), target),
			cleanupModel: this.workspaces.find((w) => w.id === ws)?.cleanupModel ?? null
		});
		const c = new Composer(draft);
		// Messages show as toasts, one status and one error per session; another session's are named.
		c.onmessage = (kind, text) => {
			const shown = text && c !== this.cur ? `${c.title}: ${text}` : text;
			this.toasts.set(`${c.key}:${kind}`, kind, shown, { hold: () => c.working });
		};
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
			const [s, items] = await Promise.all([api.getSession(this.workspace, id), api.sessionItems(this.workspace, id)]);
			const c = this.makeComposer(this.workspace);
			c.load(s, items);
			// Filled in the page only, as for a new session; saved with the session's next change.
			if (!c.session.target && this.chain[0]) c.session = setTarget(c.session, this.chain[0], this.offers(this.chain[0]));
			const wsModel = this.currentWorkspace.cleanupModel;
			if (!c.session.cleanupModel && wsModel) c.session = setCleanupModel(c.session, wsModel);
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

	/** Writes a new session's file the first time it has something in it: a message or a reference. Calls made while it is being written wait for it. */
	ensureSession(c: Composer): Promise<void> {
		if (c.saved) return Promise.resolve();
		let run = creating.get(c);
		if (!run) {
			run = this.#create(c).finally(() => creating.delete(c));
			creating.set(c, run);
		}
		return run;
	}

	async #create(c: Composer) {
		const draft = c.session;
		const s = await api.createSession(c.workspace, draft);
		// A change made while the file was being written is kept, and saved under the new id.
		const changed = c.session !== draft;
		c.session = changed ? { ...c.session, id: s.id, createdAt: s.createdAt, updatedAt: s.updatedAt } : s;
		c.saved = true;
		this.composers.delete(c.key);
		c.key = s.id;
		this.composers.set(s.id, c);
		if (changed) await this.persist(c);
		// The new session gets its own address; the same page stays, so nothing on it moves.
		if (this.cur === c) await goto(routes.session(s.id), { replace: true, reset: false });
		if (c.workspace === this.workspace) await this.reloadCards();
	}

	/**
	 * Applies a change from session-changes.ts to a session's page copy, and saves it once the session has a file.
	 * A change that can't be made, or a save that fails, shows as the session's error; it returns false then.
	 */
	async change(c: Composer, fn: (s: Session) => Session): Promise<boolean> {
		let next: Session;
		try {
			next = fn(c.session);
		} catch (e) {
			c.fail((e as Error).message);
			return false;
		}
		if (next === c.session) return true;
		c.session = next;
		return this.persist(c);
	}

	/** Writes the session's page copy to its file, once it has one. A change made meanwhile is kept; its own save follows. */
	async persist(c: Composer): Promise<boolean> {
		if (!c.saved) return true;
		// A session on its way to another workspace is saved once it is there.
		await this.#moving;
		const sent = c.session;
		try {
			const saved = await api.saveSession(sent);
			if (c.session === sent) c.session = saved;
			return true;
		} catch (e) {
			c.fail(`Couldn't save the session: ${(e as Error).message}`);
			return false;
		}
	}

	/** The session move being written, if any. */
	#moving: Promise<void> | null = null;

	/** Why a session can't be moved or deleted right now, or null when it can. */
	taskProblem(id: string): string | null {
		const c = this.composers.get(id);
		if (!c) return null;
		if (c.busy || c.pending) return 'Wait for its current task to finish first.';
		if (c.unsaved || c.held) return 'Save or discard its paid image first.';
		return null;
	}

	/** Moves one session's files, and its open copy, to another workspace. Throws when it can't be moved. */
	async #move(id: string, from: string, to: string) {
		const problem = this.taskProblem(id);
		if (problem) throw new Error(problem);
		const c = this.composers.get(id);
		const run = async () => {
			await api.moveSession(from, id, to);
			if (c) c.session = { ...c.session, workspace: to };
		};
		const moving = run();
		this.#moving = moving.catch(() => {});
		try {
			await moving;
		} finally {
			this.#moving = null;
		}
		if (c) await this.reloadItems(c);
	}

	/** Moves the open session to another workspace, which becomes the current one; the session stays open. Throws for the dialog. */
	async moveOpenSession(c: Composer, to: Workspace) {
		this.libBusy = true;
		try {
			await this.#move(c.session.id, c.workspace, to.id);
			this.workspace = to.id;
			writePref(WORKSPACE_KEY, to.id);
			await Promise.all([this.reloadCards(), this.trash.load(), this.loadRecipes()]);
			this.say(`Moved "${c.title}" to ${to.name}.`);
		} finally {
			this.libBusy = false;
		}
	}

	/**
	 * Moves some of the Library's sessions to another workspace, one at a time, and stays in this one. One that can't
	 * be moved is named with the reason, and the rest still move. Returns the ids that stayed.
	 */
	async moveSessions(cards: SessionCard[], to: Workspace): Promise<string[]> {
		const from = this.workspace;
		return this.#each(cards, { failed: 'move', where: () => ` to ${to.name}.` }, (id) => this.#move(id, from, to.id));
	}

	/** Moves some of the Library's sessions to the trash with their images, as moveSessions moves them. Returns the ids that stayed. */
	async trashSessions(cards: SessionCard[]): Promise<string[]> {
		const from = this.workspace;
		return this.#each(cards, { failed: 'delete', where: (n) => ` to the trash. Restore ${n === 1 ? 'it' : 'them'} from Trash.` }, async (id) => {
			const problem = this.taskProblem(id);
			if (problem) throw new Error(problem);
			await api.trashSession(from, id);
			this.composers.delete(id);
		});
	}

	/** Runs `act` on each session in turn, reloads the lists, and says how many were done and which weren't, with why. Returns the ids that weren't. */
	async #each(cards: SessionCard[], words: { failed: string; where: (count: number) => string }, act: (id: string) => Promise<void>): Promise<string[]> {
		const stayed: { id: string; why: string }[] = [];
		this.libBusy = true;
		try {
			for (const { session: s } of cards) {
				try {
					await act(s.id);
				} catch (e) {
					stayed.push({ id: s.id, why: `"${s.title || 'Untitled session'}": ${(e as Error).message}` });
				}
			}
			await Promise.all([this.reloadCards(), this.trash.load(), this.loadRecipes()]);
		} catch (e) {
			this.sayError((e as Error).message);
		} finally {
			this.libBusy = false;
		}
		const count = cards.length - stayed.length;
		if (count) this.say(`Moved ${cards.length === 1 ? `"${cards[0].session.title || 'Untitled session'}"` : plural(count, 'session')}${words.where(count)}`);
		if (stayed.length) this.sayError(`Couldn't ${words.failed} ${stayed.map((x) => x.why).join(' ')}`);
		return stayed.map((x) => x.id);
	}

	async reloadItems(c: Composer) {
		if (c.saved) c.items = await api.sessionItems(c.workspace, c.session.id);
	}

	/** Opens the main menu on phones; the sidebar sets it while it is on the page. */
	menuOpener: (() => void) | null = null;

	/** Opens the main menu (the sidebar's flyout), for a view's own phone bar (View's phoneHead). */
	openMenu() {
		this.menuOpener?.();
	}

	/** The image a session's next message works on; null for a new shot or when that image is gone. */
	workingItem(c: Composer): SessionItem | null {
		return api.workingOf(c.session, c.items);
	}

	/**
	 * The next message's plan for a session (nextMessage in session-request.ts): what it works on and any restyle,
	 * the references sent (with badge numbers) and dropped for the image model (`modelId`, the session's by default),
	 * and the recipe lines it sends. It reads only reactive state,
	 * so views can use it in $derived. `cleaned` is the cleanup it is sent with (the session's last one by default).
	 */
	nextMessage(c: Composer, modelId = c.session.target, cleaned: CleanupNotes | null = c.cleanupNotes): NextMessage {
		return nextMessage({ session: c.session, items: c.items, maxRefs: this.maxRefs(modelId), cleaned });
	}

	/**
	 * What the next message sends. With areas marked, or when the box asks for them (an image to work on, with no
	 * whole-image change or restyle chosen), it is marked changes (markedMessage, the guide planned under a
	 * placeholder): the image, its guide and the references switched on. Otherwise nextMessage's.
	 */
	messagePlan(c: Composer, modelId = c.session.target, cleaned: CleanupNotes | null = c.cleanupNotes): NextMessage {
		return isMarking(c) ? this.markedPlan(c, modelId, null) : this.nextMessage(c, modelId, cleaned);
	}

	/** The next message as marked changes (markedMessage); `guide` is the saved guide, null until Send draws it, and `cleaned` the cleanup of their notes. */
	markedPlan(c: Composer, modelId = c.session.target, guide: { id: string; path: string } | null = null, cleaned: CleanupNotes | null = c.cleanupNotes): NextMessage {
		return markedMessage({ session: c.session, items: c.items, maxRefs: this.maxRefs(modelId), cleaned }, guide);
	}

	/** Frees a paid image that couldn't be saved. */
	discardUnsaved(c: Composer) {
		for (const img of c.unsaved?.images ?? []) URL.revokeObjectURL(img.url);
		c.unsaved = null;
	}

	// ---------- Recipes ----------

	/** Reloads the recipe list; also run when the Recipes view gets focus back, after changes made outside the app. */
	async loadRecipes() {
		try {
			const { recipes, skipped } = await api.listRecipes();
			this.recipes = [...recipes].sort((a, b) => a.name.localeCompare(b.name));
			if (skipped.length) this.sayUnreadable(skipped, 'Those recipes are left out until the files are fixed or moved.');
		} catch (e) {
			this.sayError(`Couldn't read the recipes: ${(e as Error).message}`);
		}
	}

	/** Why a recipe name can't be used, checked against every recipe including those in the trash; null when it can. */
	recipeNameProblem(name: string, exceptId?: string): string | null {
		return recipeNameProblem(name, [...this.recipes, ...this.trash.recipes], exceptId);
	}

	/** Makes an empty recipe and opens it in the editor. Throws for the dialog. */
	async createRecipe(name: string) {
		const problem = this.recipeNameProblem(name);
		if (problem) throw new Error(problem);
		const r = await api.createRecipe({ name: name.trim() });
		track('create_recipe', { source: 'blank' });
		await this.loadRecipes();
		await goto(routes.recipe(r.id));
		this.say(`Created ${r.name}. Add its Always lines and references, then save.`);
	}

	/** Moves a recipe to the trash and goes back to the recipe list. Sessions that use it keep their copy. Throws for the dialog. */
	async trashRecipe(r: Recipe) {
		await api.trashRecipe(r.id);
		await Promise.all([this.loadRecipes(), this.trash.load()]);
		await goto(routes.recipes);
		this.say(`Moved "${r.name}" to the trash. Restore it from All trash.`);
	}

	// ---------- Workspaces ----------

	/** Reloads the workspace list, keeping the current one if it still exists, otherwise Default. */
	async loadWorkspaces() {
		const { workspaces: all, skipped } = await api.workspaces();
		this.workspaces = all.filter((w) => !w.trashedAt);
		if (!this.workspaces.some((w) => w.id === this.workspace)) this.workspace = 'default';
		if (skipped.length) this.sayUnreadable(skipped, 'That workspace and its results are left out until the file is fixed or moved.');
	}

	/** Makes another workspace current and shows its Library. A task running elsewhere keeps going and finishes there. */
	async switchWorkspace(id: string) {
		if (this.libBusy || id === this.workspace) return;
		this.workspace = id;
		writePref(WORKSPACE_KEY, id);
		this.cur = null;
		this.libBusy = true;
		try {
			await goto(routes.library);
			await Promise.all([this.reloadCards(), this.trash.load()]);
		} catch (e) {
			this.sayError((e as Error).message);
		} finally {
			this.libBusy = false;
		}
	}

	/** Makes a workspace without switching to it. Throws for the dialog. */
	async addWorkspace(name: string): Promise<Workspace> {
		const w = await api.createWorkspace(name);
		await this.loadWorkspaces();
		return w;
	}

	async createWorkspace(name: string) {
		const w = await this.addWorkspace(name);
		await this.switchWorkspace(w.id);
		this.say(`Created ${w.name}.`);
	}

	/** Saves the current workspace's name, description and rules; the next request in any of its sessions uses them. */
	async updateWorkspace(edit: WorkspaceEdit) {
		const w = await api.updateWorkspace(this.workspace, edit);
		await this.loadWorkspaces();
		this.say(`Saved the details of ${w.name}.`);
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
			await Promise.all([this.reloadCards(), this.trash.load()]);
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

	/** Deletes a trashed workspace and its results for good. */
	async deleteWorkspaceForever(w: Workspace) {
		const { results } = await api.deleteWorkspaceForever(w.id);
		this.libBusy = true;
		try {
			await this.loadWorkspaces();
			await this.trash.load();
		} finally {
			this.libBusy = false;
		}
		this.say(`Permanently deleted "${w.name}" and its ${plural(results, 'result')}.`);
	}
}

/** A new session's file being written, per composer. */
const creating = new WeakMap<Composer, Promise<void>>();

function describe(c: Composer): string {
	return c.busy === 'generate' ? 'generating' : 'cleaning up';
}

/** The connected studio, for every view under the app shell. */
export const [getStudio, setStudio] = createContext<StudioState>();
