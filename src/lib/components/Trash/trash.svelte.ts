import * as api from '#lib/data/api.ts';
import { forgetImages } from '#lib/client/library-image.ts';
import { plural } from '#lib/client/format.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import type { OutputSidecar, Recipe, TrashedResult, TrashedSession, Workspace } from '#lib/types.ts';

/** What emptying All trash will delete. */
export interface AllTrashSummary {
	results: number;
	files: number;
	bytes: number;
	workspaces: string[];
	sessions: number;
	recipes: number;
}

/** The current workspace's Trash and All trash: what's in them, and restoring or deleting it for good. */
export class TrashState {
	/** This workspace's Trash. */
	current = $state<{ results: number; files: number; bytes: number; items: OutputSidecar[]; sessions: TrashedSession[] }>({ results: 0, files: 0, bytes: 0, items: [], sessions: [] });
	/** Trashed results across every workspace. */
	all = $state<TrashedResult[]>([]);
	/** Deleted sessions in every live workspace. */
	allSessions = $state<TrashedSession[]>([]);
	/** Trashed recipes, most recently deleted first; listed in All trash only, since recipes belong to no workspace. */
	recipes = $state<Recipe[]>([]);
	/** Trashed workspaces, with how many results each holds. */
	workspaces = $state<{ workspace: Workspace; results: number }[]>([]);
	/** Session, recipe and workspace files the app can't read, listed in All trash to move out of the way. */
	unreadable = $state<api.UnreadableFile[]>([]);

	/** Each workspace's name by id, including deleted ones, for labelling All trash. */
	readonly workspaceNames = $derived(
		new Map([
			...this.all.map((s) => [s.workspace, s.workspaceName] as const),
			...this.workspaces.map((t) => [t.workspace.id, `${t.workspace.name} (deleted workspace)`] as const)
		])
	);

	constructor(private readonly studio: StudioState) {}

	/** Reloads this workspace's Trash and All trash. On failure the views keep what they last loaded. */
	async load() {
		const ws = this.studio.workspace;
		try {
			const [t, all, gone, sessions, recipes, unreadable] = await Promise.all([
				api.trash(ws),
				api.allTrash(),
				api.listTrashedWorkspaces(),
				api.allTrashedSessions(),
				api.listTrashedRecipes(),
				api.listUnreadable()
			]);
			this.unreadable = unreadable;
			this.all = all;
			this.recipes = [...recipes].sort((a, b) => (b.trashedAt ?? '').localeCompare(a.trashedAt ?? ''));
			this.allSessions = sessions;
			this.workspaces = gone;
			if (ws === this.studio.workspace) this.current = t;
		} catch {
			// The rest of the app is unaffected.
		}
	}

	/** Restores a trashed result in its own workspace, which in All trash may not be the current one. */
	async restore(item: OutputSidecar) {
		const s = this.studio;
		s.libBusy = true;
		const home = item.workspace && item.workspace !== s.workspace ? ` of ${s.workspaces.find((w) => w.id === item.workspace)?.name ?? 'its workspace'}` : '';
		const name = item.title ? `"${item.title}"` : 'the result';
		try {
			const { restoredWorkspace } = await api.restoreResult(item.workspace, item.id);
			if (restoredWorkspace) await s.loadWorkspaces();
			await Promise.all([s.reloadCards(), this.load()]);
			for (const c of s.composers.values()) if (c.session && c.session.id === item.session) await s.reloadItems(c);
			s.say(
				restoredWorkspace
					? `Restored "${restoredWorkspace}", which was in the trash, so ${name} could go back to its Library. Its other results are still in its Trash.`
					: `Restored ${name} to the Library${home}.`
			);
		} catch (e) {
			s.sayError(`Could not restore: ${(e as Error).message}`);
		} finally {
			s.libBusy = false;
		}
	}

	/** Deletes one trashed result for good; a thrown error stays in the warning. */
	async deleteForever(item: OutputSidecar) {
		const s = this.studio;
		s.libBusy = true;
		try {
			await api.deleteForever(item.workspace, item.id);
			forgetImages(item.files);
			await this.load();
			s.say(`Permanently deleted ${item.title ? `"${item.title}"` : 'the result'}.`);
		} finally {
			s.libBusy = false;
		}
	}

	async restoreSession(t: TrashedSession) {
		const s = this.studio;
		s.libBusy = true;
		try {
			await api.restoreSession(t.session.workspace, t.session.id);
			await Promise.all([s.reloadCards(), this.load()]);
			s.say(`Restored "${t.session.title || 'Untitled session'}" to the Library${t.session.workspace !== s.workspace ? ` of ${t.workspaceName}` : ''}.`);
		} catch (e) {
			s.sayError(`Could not restore: ${(e as Error).message}`);
		} finally {
			s.libBusy = false;
		}
	}

	async deleteSessionForever(t: TrashedSession) {
		const { images } = await api.deleteSessionForever(t.session.workspace, t.session.id);
		if (t.cover) forgetImages(t.cover.files);
		await this.load();
		this.studio.say(`Permanently deleted "${t.session.title || 'Untitled session'}" and its ${plural(images, 'image')}.`);
	}

	async restoreRecipe(r: Recipe) {
		const s = this.studio;
		s.libBusy = true;
		try {
			await api.restoreRecipe(r.id);
			await Promise.all([s.loadRecipes(), this.load()]);
			s.say(`Restored "${r.name}" to Recipes.`);
		} catch (e) {
			s.sayError(`Could not restore: ${(e as Error).message}`);
		} finally {
			s.libBusy = false;
		}
	}

	/** Deletes a trashed recipe's file for good; its reference images stay, as other recipes and sessions may use them. A thrown error stays in the warning. */
	async deleteRecipeForever(r: Recipe) {
		await api.deleteRecipeForever(r.id);
		await this.load();
		this.studio.say(`Permanently deleted "${r.name}". Sessions that used it keep their copy.`);
	}

	/** Moves an unreadable file (and a session's or workspace's results) into broken/ in the library folder. */
	async moveUnreadable(file: api.UnreadableFile) {
		const s = this.studio;
		s.libBusy = true;
		try {
			const { to, images } = await api.moveUnreadable(file.path);
			s.sayError('');
			await s.loadWorkspaces();
			await Promise.all([s.reloadCards(), s.loadRecipes(), this.load()]);
			s.say(`Moved ${file.path}${images ? ` and ${plural(images, 'image')}` : ''} to ${to} in your library folder.`);
		} catch (e) {
			s.sayError(`Could not move ${file.path}: ${(e as Error).message}`);
		} finally {
			s.libBusy = false;
		}
	}

	/** Empties this workspace's Trash; a thrown error stays in the warning. */
	async empty() {
		const s = this.studio;
		s.libBusy = true;
		try {
			const gone = this.current.items.flatMap((t) => t.files);
			const body = await api.emptyTrash(s.workspace);
			forgetImages(gone);
			const parts = [body.sessions ? plural(body.sessions, 'session') : '', body.results || !body.sessions ? plural(body.results, 'result') : ''];
			s.say(`Permanently deleted ${parts.filter(Boolean).join(' and ')} from the trash.`);
			await this.load();
		} finally {
			s.libBusy = false;
		}
	}

	summarizeAll(): Promise<AllTrashSummary> {
		return api.allTrashSummary();
	}

	/** Empties All trash; a thrown error stays in the warning. */
	async emptyAll() {
		const s = this.studio;
		const gone = this.all.flatMap((t) => t.files);
		s.libBusy = true;
		try {
			const body = await api.emptyAllTrash();
			forgetImages(gone);
			const n = body.workspaces.length;
			const parts = [plural(body.results, 'result'), body.sessions ? plural(body.sessions, 'session') : '', body.recipes ? plural(body.recipes, 'recipe') : '', n ? plural(n, 'deleted workspace') : ''].filter(Boolean);
			s.say(`Permanently deleted ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]} from the trash.`);
			await s.loadWorkspaces();
			await this.load();
		} finally {
			s.libBusy = false;
		}
	}
}
