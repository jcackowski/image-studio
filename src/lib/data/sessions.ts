import { blankSession, setTitle, type SessionInit } from '#lib/session-changes.ts';
import type { OutputSidecar, Session, SessionCard, SessionItem, SkippedFile, TrashedSession } from '#lib/types.ts';
import { folder, queued } from '#lib/data/context.ts';
import { readEach, readText, writeJson } from '#lib/data/folder.ts';
import { randomHex } from '#lib/data/hash.ts';
import { listAllResults, refileSessionResults, removeSessionResults, restoreSessionResults, trashSessionResults } from '#lib/data/library.ts';
import { refileRecipesFrom } from '#lib/data/recipes.ts';
import { checkSession } from '#lib/data/validate.ts';
import { listWorkspaces, requireWorkspace } from '#lib/data/workspaces.ts';

export { MAX_TITLE_LENGTH, titleProblem } from '#lib/session-changes.ts';
export type { SessionInit };

const ID = /^s_[a-f0-9]{12}$/;
const dirOf = (workspace: string) => `workspaces/${workspace}/sessions`;
const fileOf = (workspace: string, id: string) => `${dirOf(workspace)}/${id}.json`;

/** An id for a session. A new one has it before its file is written, so calls made before the first message are logged to it. */
export const newSessionId = () => `s_${randomHex(6)}`;

/** A session file's contents, checked (see checkSession); throws for one that is damaged, made by another version, or filed elsewhere. */
function parse(workspace: string, id: string, text: string): Session {
	return checkSession(JSON.parse(text), workspace, id);
}

/** Writes a session's file, checked first so a session that would be damaged is never written. */
async function write(s: Session): Promise<Session> {
	const checked = checkSession(s, s.workspace, s.id);
	await writeJson(folder(), fileOf(s.workspace, s.id), checked);
	return checked;
}

const IN_TRASH = 'That session is in the trash. Restore it from Trash to work on it.';

/** Reads one session. Not queued, so queued callers can use it. */
async function read(workspace: string, id: string): Promise<Session> {
	if (!ID.test(id)) throw new Error(`There is no session with the id "${id}".`);
	const text = await readText(folder(), fileOf(workspace, id));
	if (text === null) throw new Error(`There is no session with the id "${id}" in this workspace.`);
	try {
		return parse(workspace, id, text);
	} catch (e) {
		throw new Error(`The session file ${fileOf(workspace, id)} could not be read: ${(e as Error).message}.`);
	}
}

/**
 * Creates a session in a workspace and writes its file. It takes the fields of `init` that SessionInit names
 * (a session the page set up before it had a file can be passed as it is, and keeps its id); see blankSession.
 */
export function createSession(workspace: string, init: SessionInit & { id?: string } = {}): Promise<Session> {
	return queued(async () => {
		await requireWorkspace(workspace);
		const f = folder();
		const taken = new Set((await f.list(dirOf(workspace))).map((e) => e.name));
		let id = init.id ?? newSessionId();
		while (taken.has(`${id}.json`)) id = newSessionId();
		return write(blankSession(workspace, id, new Date().toISOString(), init));
	});
}

/** One session; throws when it doesn't exist in this workspace, is in the trash, or its file is damaged. */
export async function getSession(workspace: string, id: string): Promise<Session> {
	await requireWorkspace(workspace);
	const s = await read(workspace, id);
	if (s.trashedAt) throw new Error(IN_TRASH);
	return s;
}

/**
 * A workspace's sessions that aren't in the trash, most recently changed first. A damaged file is left
 * out and named in `skipped`, with a console warning. Nothing is written.
 */
export async function listSessions(workspace: string): Promise<{ sessions: Session[]; skipped: SkippedFile[] }> {
	const { sessions, skipped } = await readAll(workspace);
	return { sessions: sessions.filter((s) => !s.trashedAt), skipped };
}

/** Every session file in a workspace, trashed or not; see listSessions. */
async function readAll(workspace: string): Promise<{ sessions: Session[]; skipped: SkippedFile[] }> {
	await requireWorkspace(workspace);
	const f = folder();
	const sessions: Session[] = [];
	const skipped: SkippedFile[] = [];
	const ids = (await f.list(dirOf(workspace)))
		.filter((e) => e.kind === 'file' && e.name.endsWith('.json'))
		.map((e) => e.name.replace(/\.json$/, ''))
		.filter((id) => ID.test(id));
	await readEach(ids, async (id) => {
		const path = fileOf(workspace, id);
		try {
			const text = await readText(f, path);
			if (text !== null) sessions.push(parse(workspace, id, text));
		} catch (e) {
			console.warn(`Skipped the damaged session file ${path}: ${(e as Error).message}`);
			skipped.push({ path, reason: (e as Error).message });
		}
	});
	// The files are read in no fixed order, so equal times fall back to the id.
	skipped.sort((a, b) => a.path.localeCompare(b.path));
	sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
	return { sessions, skipped };
}

/**
 * Saves a whole session as it is, stamping `updatedAt`; returns what was written. Its file must exist and not
 * be in the trash, and the session must pass checkSession. Its creation time is kept from the file.
 */
export function saveSession(session: Session): Promise<Session> {
	return queued(async () => {
		await requireWorkspace(session.workspace);
		const stored = await read(session.workspace, session.id);
		if (stored.trashedAt || session.trashedAt) throw new Error(IN_TRASH);
		return write({ ...session, createdAt: stored.createdAt, updatedAt: new Date().toISOString() });
	});
}

/** Renames a session; a session you named is never renamed by a cleanup. */
export function renameSession(workspace: string, id: string, title: string): Promise<Session> {
	return queued(async () => {
		await requireWorkspace(workspace);
		const s = await read(workspace, id);
		if (s.trashedAt) throw new Error(IN_TRASH);
		return write({ ...setTitle(s, title, true), updatedAt: new Date().toISOString() });
	});
}

/** A session's results that aren't in the trash, oldest first. */
export async function sessionResults(workspace: string, id: string): Promise<OutputSidecar[]> {
	await getSession(workspace, id);
	return (await listAllResults())
		.filter((r) => r.session === id && r.workspace === workspace && !r.trashedAt)
		.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Numbers a session's results oldest first and links each to the number of the image it was made from. */
export function numberResults(results: OutputSidecar[]): SessionItem[] {
	const sorted = [...results].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	const seqOf = new Map<string, number>();
	sorted.forEach((r, i) => seqOf.set(r.uid, i + 1));
	return sorted.map((r, i) => ({ ...r, seq: i + 1, parentSeq: r.parentId ? (seqOf.get(r.parentId) ?? null) : null }));
}

/** A session's results, numbered; see numberResults. */
export async function sessionItems(workspace: string, id: string): Promise<SessionItem[]> {
	return numberResults(await sessionResults(workspace, id));
}

/** The result a session is working on, or null for a new shot or when that result isn't among `results`. */
export function workingOf<T extends OutputSidecar>(session: Pick<Session, 'working'>, results: readonly T[]): T | null {
	const w = session.working;
	return w.kind === 'image' ? (results.find((r) => r.uid === w.result) ?? null) : null;
}

/** The image a session's tile shows: the one it works on, else its latest (results oldest first). */
function coverOf(session: Session, results: OutputSidecar[]): OutputSidecar | null {
	return workingOf(session, results) ?? results.at(-1) ?? null;
}

/**
 * The Library: a workspace's sessions, most recently changed first, each with its cover image, image
 * count and total cost; plus the workspace's live results in all (sessions or not) and any skipped files.
 */
export async function sessionCards(workspace: string): Promise<{ cards: SessionCard[]; results: number; skipped: SkippedFile[] }> {
	const { sessions, skipped } = await listSessions(workspace);
	const live = (await listAllResults()).filter((r) => r.workspace === workspace && !r.trashedAt);
	const bySession = new Map<string, OutputSidecar[]>();
	for (const r of live) {
		const list = bySession.get(r.session) ?? [];
		list.push(r);
		bySession.set(r.session, list);
	}
	const cards = sessions.map((session) => {
		const results = (bySession.get(session.id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
		return {
			session,
			cover: coverOf(session, results),
			images: results.length,
			cost: results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0)
		};
	});
	return { cards, results: live.length, skipped };
}

/** A live result in this workspace, found by its uid; null when there is none. */
export async function resultIn(workspace: string, uid: string): Promise<OutputSidecar | null> {
	await requireWorkspace(workspace);
	return (await listAllResults()).find((r) => r.uid === uid && r.workspace === workspace && !r.trashedAt) ?? null;
}

// ---------- Moving a session ----------

/** A session on its way to another workspace, kept as moving/<session>.json until every file has followed it. */
interface Move {
	session: string;
	from: string;
	to: string;
}

const MOVING = 'moving';
const moveFile = (session: string) => `${MOVING}/${session}.json`;

/** The move a session was left in the middle of, or null when there is none. An unreadable note is from a move that hadn't started. */
async function unfinishedMove(session: string): Promise<Move | null> {
	const text = await readText(folder(), moveFile(session));
	if (text === null) return null;
	try {
		const m = JSON.parse(text) as Partial<Move>;
		return m.session === session && typeof m.from === 'string' && typeof m.to === 'string' ? { session, from: m.from, to: m.to } : null;
	} catch {
		return null;
	}
}

async function readIfThere(workspace: string, id: string): Promise<Session | null> {
	return (await folder().size(fileOf(workspace, id))) === null ? null : read(workspace, id);
}

/**
 * Carries out a move, from the start or from wherever it was cut off: the session in its new place, its results,
 * recipes' "Saved from", then its old file. With a copy in both places the one changed last is kept.
 */
async function carryOut({ session: id, from, to }: Move): Promise<void> {
	const source = await readIfThere(from, id);
	const copy = await readIfThere(to, id);
	if (source && (!copy || source.updatedAt >= copy.updatedAt)) await write({ ...source, workspace: to });
	await refileSessionResults(from, id, to);
	await refileRecipesFrom(from, id, to);
	await folder().remove(fileOf(from, id));
	await folder().remove(moveFile(id));
}

/**
 * Moves a session to another workspace with its results (its deleted ones too). Its dates don't change. A move cut
 * off partway is finished by finishMoves, or by moving the session again.
 */
export function moveSession(workspace: string, id: string, to: string): Promise<void> {
	return queued(async () => {
		await requireWorkspace(workspace);
		await requireWorkspace(to);
		let from = workspace;
		const unfinished = ID.test(id) ? await unfinishedMove(id) : null;
		if (unfinished) {
			await carryOut(unfinished);
			from = unfinished.to;
		}
		if (from === to) return;
		const s = await read(from, id);
		if (s.trashedAt) throw new Error(IN_TRASH);
		if (await readIfThere(to, id)) throw new Error('That workspace already has a session with the same id.');
		const move: Move = { session: id, from, to };
		await writeJson(folder(), moveFile(id), move);
		await carryOut(move);
	});
}

/**
 * Finishes moves that were cut off, when a library opens. A session whose new workspace has been deleted since goes
 * back to its old one. One that can't be finished is left for the next time, with a console warning.
 */
export function finishMoves(): Promise<void> {
	return queued(async () => {
		for (const entry of await folder().list(MOVING)) {
			const id = entry.name.replace(/\.json$/, '');
			if (entry.kind !== 'file' || !entry.name.endsWith('.json') || !ID.test(id)) continue;
			try {
				const move = await unfinishedMove(id);
				if (!move) {
					await folder().remove(moveFile(id));
					continue;
				}
				const there = await requireWorkspace(move.to).then(
					() => true,
					() => false
				);
				await carryOut(there ? move : { session: id, from: move.to, to: move.from });
			} catch (e) {
				console.warn(`Couldn't finish moving the session ${id}: ${(e as Error).message}`);
			}
		}
	});
}

/** The workspace each session is filed under, trashed ones included, from file names alone. */
export async function sessionWorkspaces(): Promise<Map<string, string>> {
	const f = folder();
	const out = new Map<string, string>();
	for (const w of await f.list('workspaces')) {
		if (w.kind !== 'directory') continue;
		for (const e of await f.list(dirOf(w.name))) {
			const id = e.name.replace(/\.json$/, '');
			if (e.kind === 'file' && ID.test(id)) out.set(id, w.name);
		}
	}
	return out;
}

// ---------- Deleting a session ----------

/**
 * Moves a session and all its results to the trash as one: the session gets `trashedAt` and its results
 * are marked trashedWithSession (see trashSessionResults). Returns how many live images went with it.
 */
export function trashSession(workspace: string, id: string): Promise<{ images: number }> {
	return queued(async () => {
		await requireWorkspace(workspace);
		const s = await read(workspace, id);
		if (s.trashedAt) throw new Error('That session is already in the trash.');
		const trashedAt = new Date().toISOString();
		// The session first: an interrupted delete leaves a trashed session that restores with everything.
		await write({ ...s, trashedAt });
		return { images: await trashSessionResults(workspace, id, trashedAt) };
	});
}

/** Brings back a trashed session and every result trashed with it. */
export function restoreSession(workspace: string, id: string): Promise<{ images: number }> {
	return queued(async () => {
		await requireWorkspace(workspace);
		const s = await read(workspace, id);
		if (!s.trashedAt) throw new Error("That session isn't in the trash.");
		await write({ ...s, trashedAt: null });
		return { images: await restoreSessionResults(workspace, id) };
	});
}

/** Removes a trashed session's results and then its file. Not queued. */
async function removeTrashed(workspace: string, id: string): Promise<number> {
	const images = await removeSessionResults(workspace, id);
	await folder().remove(fileOf(workspace, id));
	return images;
}

/** Permanently deletes a trashed session: its results (images, then records), then its file. */
export function deleteSessionForever(workspace: string, id: string): Promise<{ images: number }> {
	return queued(async () => {
		await requireWorkspace(workspace);
		const s = await read(workspace, id);
		if (!s.trashedAt) throw new Error('Move the session to the trash before deleting it forever.');
		return { images: await removeTrashed(workspace, id) };
	});
}

/** Trashed sessions in some workspaces (every live one when not given), most recently deleted first. */
export async function listTrashedSessions(workspaces?: string[]): Promise<TrashedSession[]> {
	const all = (await listWorkspaces()).workspaces.filter((w) => !w.trashedAt);
	const names = new Map(all.map((w) => [w.id, w.name]));
	const ids = workspaces ?? all.map((w) => w.id);
	const results = await listAllResults();
	const out: TrashedSession[] = [];
	for (const ws of ids) {
		if (!names.has(ws)) continue;
		for (const session of (await readAll(ws)).sessions) {
			if (!session.trashedAt) continue;
			const mine = results.filter((r) => r.session === session.id && r.workspace === ws && r.trashedWithSession).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
			out.push({ session, cover: coverOf(session, mine), images: mine.length, workspaceName: names.get(ws)! });
		}
	}
	return out.sort((a, b) => b.session.trashedAt!.localeCompare(a.session.trashedAt!));
}

/** Permanently deletes every trashed session (and its results) in some workspaces. Returns how many sessions. */
export function emptyTrashedSessions(workspaces?: string[]): Promise<{ sessions: number; images: number }> {
	return queued(async () => {
		const trashed = await listTrashedSessions(workspaces);
		let images = 0;
		for (const t of trashed) images += await removeTrashed(t.session.workspace, t.session.id);
		return { sessions: trashed.length, images };
	});
}
