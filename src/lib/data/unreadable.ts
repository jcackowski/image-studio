import type { SkippedFile } from '#lib/types.ts';
import { folder, queued } from '#lib/data/context.ts';
import { move, walk } from '#lib/data/folder.ts';
import { listAllResults, moveResults } from '#lib/data/library.ts';
import { listRecipes } from '#lib/data/recipes.ts';
import { listSessions } from '#lib/data/sessions.ts';
import { listWorkspaces } from '#lib/data/workspaces.ts';

/*
 * Files the app leaves out because they can't be read or fail their check (damaged, written by another version of
 * the app, or from before a change to what they hold), and moving them out of the way into broken/.
 */

/** Where moved files go: broken/<time>/, each file keeping its path inside the library folder. */
export const BROKEN_DIR = 'broken';

export interface UnreadableFile extends SkippedFile {
	kind: 'session' | 'recipe' | 'workspace';
	/** The results that go with it when it is moved: the session's, or every result in the workspace. */
	images: number;
}

const SESSION_FILE = /^workspaces\/([^/]+)\/sessions\/([^/]+)\.json$/;
const WORKSPACE_FILE = /^workspaces\/([^/]+)\/workspace\.json$/;

/**
 * Every unreadable session, recipe and workspace file. Sessions are looked for in every workspace that can be
 * read, deleted ones too; an unreadable workspace's sessions go with it. Nothing is written.
 */
export async function listUnreadable(): Promise<UnreadableFile[]> {
	const { workspaces, skipped: badWorkspaces } = await listWorkspaces();
	const results = await listAllResults();
	const out: UnreadableFile[] = badWorkspaces.map((f) => {
		const ws = f.path.match(WORKSPACE_FILE)?.[1];
		return { ...f, kind: 'workspace', images: results.filter((r) => r.workspace === ws).length };
	});
	for (const w of workspaces) {
		for (const f of (await listSessions(w.id)).skipped) {
			const id = f.path.match(SESSION_FILE)?.[2];
			out.push({ ...f, kind: 'session', images: results.filter((r) => r.workspace === w.id && r.session === id).length });
		}
	}
	for (const f of (await listRecipes()).skipped) out.push({ ...f, kind: 'recipe', images: 0 });
	return out;
}

/** A folder name for this move: the time, so moves never land on each other. */
function stamp(): string {
	return new Date().toISOString().replace(/[:.]/g, '-');
}

/**
 * Moves an unreadable file into broken/<time>/, keeping its path there: a session with its results, a workspace
 * with its whole folder (its sessions too) and every result in it, a recipe on its own. It must still be
 * unreadable, so a file fixed since it was listed is left alone. Returns where it went and how many results moved.
 */
export function moveUnreadable(path: string): Promise<{ to: string; images: number }> {
	return queued(async () => {
		const file = (await listUnreadable()).find((f) => f.path === path);
		if (!file) throw new Error(`${path} can be read now, or is gone, so it was left where it is.`);
		const to = `${BROKEN_DIR}/${stamp()}`;
		const f = folder();
		let images = 0;
		if (file.kind === 'session') {
			const [, ws, id] = path.match(SESSION_FILE)!;
			images = await moveResults(ws, id, to);
			await move(f, path, `${to}/${path}`);
		} else if (file.kind === 'workspace') {
			const [, ws] = path.match(WORKSPACE_FILE)!;
			images = await moveResults(ws, null, to);
			const dir = `workspaces/${ws}`;
			for (const p of await walk(f, dir)) await move(f, p, `${to}/${p}`);
			await f.remove(dir, { recursive: true });
		} else {
			await move(f, path, `${to}/${path}`);
		}
		return { to, images };
	});
}
