import { ASPECTS } from '#lib/types.ts';
import type { OutputSidecar, Session, SessionCard, SessionItem, SessionPlan, TrashedSession } from '#lib/types.ts';
import { resultKey } from '#lib/series.ts';
import { folder, queued } from '#lib/data/context.ts';
import { readText, writeJson } from '#lib/data/folder.ts';
import { randomHex } from '#lib/data/hash.ts';
import { listAllResults, removeSessionResults, restoreSessionResults, trashSessionResults } from '#lib/data/library.ts';
import { listWorkspaces, requireWorkspace } from '#lib/data/workspaces.ts';

export const MAX_TITLE_LENGTH = 100;

const ID = /^s_[a-f0-9]{12}$/;
const dirOf = (workspace: string) => `workspaces/${workspace}/sessions`;
const fileOf = (workspace: string, id: string) => `${dirOf(workspace)}/${id}.json`;

const newId = () => `s_${randomHex(6)}`;

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);

/** A saved plan has its story, prompt and matching questions and answers; anything else is dropped on read. */
function isPlan(p: unknown): p is SessionPlan {
	const x = p as SessionPlan | undefined;
	return (
		typeof x?.story === 'string' &&
		typeof x.prompt === 'string' &&
		typeof x.model === 'string' &&
		typeof x.summary === 'string' &&
		Array.isArray(x.assumed) &&
		Array.isArray(x.questions) &&
		Array.isArray(x.answers)
	);
}

/** Checks a session file's fields; throws for one that is damaged or filed under the wrong workspace. */
function parse(workspace: string, id: string, text: string): Session {
	const s = JSON.parse(text) as Partial<Session>;
	if (s.id !== id) throw new Error('its id does not match its file name');
	if (s.workspace !== workspace) throw new Error('it names a different workspace');
	if (typeof s.createdAt !== 'string' || typeof s.updatedAt !== 'string') throw new Error('missing times');
	return {
		id,
		workspace,
		title: str(s.title),
		named: s.named === true,
		createdAt: s.createdAt,
		updatedAt: s.updatedAt,
		currentResult: typeof s.currentResult === 'string' ? s.currentResult : null,
		...(typeof s.trashedAt === 'string' ? { trashedAt: s.trashedAt } : {}),
		references: Array.isArray(s.references) ? s.references.filter((r) => r && typeof r.id === 'string' && typeof r.path === 'string') : [],
		target: str(s.target),
		aspect: str(s.aspect),
		resolution: str(s.resolution),
		cleanupModel: typeof s.cleanupModel === 'string' && s.cleanupModel ? s.cleanupModel : null,
		...(typeof s.planModel === 'string' && s.planModel ? { planModel: s.planModel } : {}),
		...(isPlan(s.plan) ? { plan: s.plan } : {}),
		pins: Array.isArray(s.pins) ? s.pins.filter((p) => (ASPECTS as readonly string[]).includes(p)) : [],
		refsOff: Array.isArray(s.refsOff) ? s.refsOff.filter((r) => typeof r === 'string') : [],
		messages: Array.isArray(s.messages) ? s.messages : []
	};
}

/** Writes a session's file; `trashedAt` is left out when undefined, so a restored session has no trace of it. */
async function write(s: Session): Promise<void> {
	const { trashedAt, ...rest } = s;
	await writeJson(folder(), fileOf(s.workspace, s.id), trashedAt ? { ...rest, trashedAt } : rest);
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

export function titleProblem(title: string): string | null {
	const t = title.trim();
	if (!t) return 'Enter a title for the session.';
	if (t.length > MAX_TITLE_LENGTH) return `Use at most ${MAX_TITLE_LENGTH} characters.`;
	return null;
}

/** What a new session starts with; everything else gets a default. */
export type NewSession = Partial<Pick<Session, 'title' | 'named' | 'references' | 'target' | 'aspect' | 'resolution' | 'cleanupModel' | 'planModel' | 'pins' | 'refsOff' | 'currentResult'>>;

/** Creates a session in a workspace and writes its file. */
export function createSession(workspace: string, init: NewSession = {}): Promise<Session> {
	return queued(async () => {
		await requireWorkspace(workspace);
		const f = folder();
		const taken = new Set((await f.list(dirOf(workspace))).map((e) => e.name));
		let id = newId();
		while (taken.has(`${id}.json`)) id = newId();
		const now = new Date().toISOString();
		const s: Session = {
			id,
			workspace,
			title: init.title?.trim().slice(0, MAX_TITLE_LENGTH) ?? '',
			named: init.named ?? false,
			createdAt: now,
			updatedAt: now,
			currentResult: init.currentResult ?? null,
			references: init.references ?? [],
			target: init.target ?? '',
			aspect: init.aspect ?? '',
			resolution: init.resolution ?? '',
			cleanupModel: init.cleanupModel ?? null,
			...(init.planModel ? { planModel: init.planModel } : {}),
			pins: init.pins ?? [],
			refsOff: init.refsOff ?? [],
			messages: []
		};
		await write(s);
		return s;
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
export async function listSessions(workspace: string): Promise<{ sessions: Session[]; skipped: string[] }> {
	const { sessions, skipped } = await readAll(workspace);
	return { sessions: sessions.filter((s) => !s.trashedAt), skipped };
}

/** Every session file in a workspace, trashed or not; see listSessions. */
async function readAll(workspace: string): Promise<{ sessions: Session[]; skipped: string[] }> {
	await requireWorkspace(workspace);
	const f = folder();
	const sessions: Session[] = [];
	const skipped: string[] = [];
	for (const entry of await f.list(dirOf(workspace))) {
		const id = entry.name.replace(/\.json$/, '');
		if (entry.kind !== 'file' || !entry.name.endsWith('.json') || !ID.test(id)) continue;
		const path = fileOf(workspace, id);
		try {
			const text = await readText(f, path);
			if (text !== null) sessions.push(parse(workspace, id, text));
		} catch (e) {
			console.warn(`Skipped the damaged session file ${path}: ${(e as Error).message}`);
			skipped.push(path);
		}
	}
	sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	return { sessions, skipped };
}

/** The fields a caller may change; id, workspace and times are kept by the data layer. */
export type SessionChanges = Partial<Omit<Session, 'id' | 'workspace' | 'createdAt' | 'updatedAt'>>;

/** Applies changes to a session, stamps `updatedAt`, and returns the saved session. */
export function updateSession(workspace: string, id: string, changes: SessionChanges): Promise<Session> {
	return queued(async () => {
		await requireWorkspace(workspace);
		const s = await read(workspace, id);
		if (s.trashedAt) throw new Error(IN_TRASH);
		if (changes.title !== undefined) {
			const problem = titleProblem(changes.title);
			if (problem) throw new Error(problem);
		}
		const next: Session = {
			...s,
			...changes,
			...(changes.title !== undefined ? { title: changes.title.trim() } : {}),
			id: s.id,
			workspace: s.workspace,
			createdAt: s.createdAt,
			updatedAt: new Date().toISOString()
		};
		await write(next);
		return next;
	});
}

/** Renames a session; a session you named is never renamed by a cleanup. */
export function renameSession(workspace: string, id: string, title: string): Promise<Session> {
	return updateSession(workspace, id, { title, named: true });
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
	sorted.forEach((r, i) => {
		seqOf.set(resultKey(r), i + 1);
		seqOf.set(r.id, i + 1);
	});
	return sorted.map((r, i) => ({ ...r, seq: i + 1, parentSeq: r.parentId ? (seqOf.get(r.parentId) ?? null) : null }));
}

/** A session's results, numbered; see numberResults. */
export async function sessionItems(workspace: string, id: string): Promise<SessionItem[]> {
	return numberResults(await sessionResults(workspace, id));
}

/** The result a session is working on: its current one when that still exists, else its latest. */
export function currentOf<T extends OutputSidecar>(session: Pick<Session, 'currentResult'>, results: T[]): T | null {
	return results.find((r) => resultKey(r) === session.currentResult) ?? results.at(-1) ?? null;
}

/**
 * The Library: a workspace's sessions, most recently changed first, each with its cover image, image
 * count and total cost; plus the workspace's live results in all (sessions or not) and any skipped files.
 */
export async function sessionCards(workspace: string): Promise<{ cards: SessionCard[]; results: number; skipped: string[] }> {
	const { sessions, skipped } = await listSessions(workspace);
	const live = (await listAllResults()).filter((r) => r.workspace === workspace && !r.trashedAt);
	const bySession = new Map<string, OutputSidecar[]>();
	for (const r of live) {
		if (!r.session) continue;
		const list = bySession.get(r.session) ?? [];
		list.push(r);
		bySession.set(r.session, list);
	}
	const cards = sessions.map((session) => {
		const results = (bySession.get(session.id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
		return {
			session,
			cover: currentOf(session, results),
			images: results.length,
			cost: results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0)
		};
	});
	return { cards, results: live.length, skipped };
}

/** A live result in this workspace, found by its uid or path; null when there is none. */
export async function resultIn(workspace: string, key: string): Promise<OutputSidecar | null> {
	await requireWorkspace(workspace);
	return (await listAllResults()).find((r) => (resultKey(r) === key || r.id === key) && r.workspace === workspace && !r.trashedAt) ?? null;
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
		await write({ ...s, trashedAt: undefined });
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
			out.push({ session, cover: currentOf(session, mine), images: mine.length, workspaceName: names.get(ws)! });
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
