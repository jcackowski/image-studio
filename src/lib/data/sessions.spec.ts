import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMATS } from '#lib/types.ts';
import { readText } from '#lib/data/folder.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';
import * as lib from '#lib/data/library.ts';
import { ANY_SESSION, memoryLibrary, resultMeta } from '#lib/data/test-library.ts';
import { createRecipe, getRecipe } from '#lib/data/recipes.ts';
import { resultSaved, setAspect } from '#lib/session-changes.ts';
import { createSession, deleteSessionForever, emptyTrashedSessions, finishMoves, getSession, listSessions, listTrashedSessions, moveSession, renameSession, restoreSession, resultIn, saveSession, sessionCards, sessionItems, sessionResults, sessionWorkspaces, trashSession, workingOf } from '#lib/data/sessions.ts';
import { createWorkspace } from '#lib/data/workspaces.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryLibrary();
});
afterEach(() => vi.useRealTimers());

const meta = (title: string, workspace = 'default', session = ANY_SESSION) => resultMeta(title, { workspace, session });

describe('sessions', () => {
	it('creates a session file in its workspace and lists it', async () => {
		const s = await createSession('default', { title: '  Fox in snow ', target: 'google/gemini-nano-banana-2.1' });
		expect(s.id).toMatch(/^s_[a-f0-9]{12}$/);
		expect(await folder.size(`workspaces/default/sessions/${s.id}.json`)).not.toBeNull();
		expect(s).toMatchObject({ format: FORMATS.session, workspace: 'default', title: 'Fox in snow', trashedAt: null, working: { kind: 'new-shot' }, references: [], restyle: null, chat: [] });
		expect((await listSessions('default')).sessions).toEqual([s]);
		expect(await getSession('default', s.id)).toEqual(s);
	});

	it('keeps a plan and the Plan model, and reports a damaged plan', async () => {
		const plan = {
			story: 'A long story',
			model: 'baidu/ernie-5.5-flash-preview:free',
			summary: 'A portrait',
			assumed: ['Black hair'],
			questions: [{ topic: 'moment' as const, question: 'Which?', options: [{ label: 'A', detail: 'a' }, { label: 'B', detail: 'b' }], default: 0 }],
			answers: [{ choice: 1 }],
			prompt: 'A woman at a table'
		};
		const s = await createSession('default', { planModel: 'openai/gpt-6-luna' });
		const saved = await saveSession({ ...s, plan });
		expect(await getSession('default', s.id)).toEqual(saved);
		expect(saved).toMatchObject({ planModel: 'openai/gpt-6-luna', plan });

		const path = `workspaces/default/sessions/${s.id}.json`;
		await folder.write(path, JSON.stringify({ ...saved, plan: { story: 'only a story' } }));
		await expect(getSession('default', s.id)).rejects.toThrow(/could not be read: "questions"/);
	});

	it('lists the most recently changed session first', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
		const a = await createSession('default', { title: 'A' });
		vi.setSystemTime(new Date('2026-11-24T11:00:00Z'));
		const b = await createSession('default', { title: 'B' });
		expect((await listSessions('default')).sessions.map((s) => s.title)).toEqual(['B', 'A']);
		vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
		await saveSession(setAspect(a, '16:9'));
		expect((await listSessions('default')).sessions.map((s) => s.id)).toEqual([a.id, b.id]);
	});

	it('saves a whole session, stamping the time it changed and keeping its creation time', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
		const s = await createSession('default');
		vi.setSystemTime(new Date('2026-11-24T11:00:00Z'));
		const sha = 'a'.repeat(64);
		const changed = { ...resultSaved(s, 'r_0123456789abcdef'), createdAt: '2020-01-01T00:00:00.000Z', references: [{ id: sha, path: `refs/${sha}.png`, label: 'fox', role: 'other' as const, note: '' }] };
		const next = await saveSession(changed);
		expect(next).toEqual({ ...changed, createdAt: s.createdAt, updatedAt: '2026-11-24T11:00:00.000Z' });
		expect(await getSession('default', s.id)).toEqual(next);
	});

	it('refuses to save a session that breaks the rules, or one with no file, and writes nothing', async () => {
		const s = await createSession('default');
		const path = `workspaces/default/sessions/${s.id}.json`;
		const before = await readText(folder, path);
		await expect(saveSession({ ...s, restyle: 'rc_0123456789ab' })).rejects.toThrow(/not in the session/);
		await expect(saveSession({ ...s, target: 3 as never })).rejects.toThrow(/"target"/);
		await expect(saveSession({ ...s, id: 's_ffffffffffff' })).rejects.toThrow(/no session/);
		expect(await readText(folder, path)).toBe(before);
	});

	it('renames, trimming the title, and refuses an empty or overlong one', async () => {
		const s = await createSession('default');
		expect(s.named).toBe(false);
		expect(await renameSession('default', s.id, '  Night fox  ')).toMatchObject({ title: 'Night fox', named: true });
		await expect(renameSession('default', s.id, '   ')).rejects.toThrow(/Enter a title/);
		await expect(renameSession('default', s.id, 'x'.repeat(101))).rejects.toThrow(/at most 100/);
		expect((await getSession('default', s.id)).title).toBe('Night fox');
	});

	it('refuses an unknown workspace before writing anything', async () => {
		await expect(createSession('ws_ffffff')).rejects.toThrow(/no workspace/);
		expect(await folder.list('workspaces/ws_ffffff/sessions')).toEqual([]);
		await expect(listSessions('ws_ffffff')).rejects.toThrow(/no workspace/);
	});

	it("refuses another workspace's session", async () => {
		const ws = await createWorkspace('Logo');
		const s = await createSession(ws.id);
		await expect(getSession('default', s.id)).rejects.toThrow(/no session/);
		await expect(saveSession({ ...s, workspace: 'default' })).rejects.toThrow(/no session/);
		expect((await listSessions('default')).sessions).toEqual([]);
		expect((await listSessions(ws.id)).sessions.map((x) => x.id)).toEqual([s.id]);
	});

	it('skips a damaged session file, names it, and keeps the rest', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const good = await createSession('default', { title: 'Good' });
		await folder.write('workspaces/default/sessions/s_aaaaaaaaaaaa.json', '{ not json');
		await folder.write('workspaces/default/sessions/s_bbbbbbbbbbbb.json', JSON.stringify({ ...good, id: 's_bbbbbbbbbbbb', workspace: 'ws_123456' }));
		const { sessions, skipped } = await listSessions('default');
		expect(sessions.map((s) => s.id)).toEqual([good.id]);
		expect(skipped.map((f) => f.path).sort()).toEqual(['workspaces/default/sessions/s_aaaaaaaaaaaa.json', 'workspaces/default/sessions/s_bbbbbbbbbbbb.json']);
		expect(skipped.find((f) => f.path.includes('s_bbbbbbbbbbbb'))?.reason).toMatch(/workspace/);
		await expect(getSession('default', 's_aaaaaaaaaaaa')).rejects.toThrow(/could not be read/);
		warn.mockRestore();
	});

	it("lists a session's live results oldest first, leaving out other sessions'", async () => {
		vi.useFakeTimers();
		const s = await createSession('default');
		const other = await createSession('default');
		vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
		const first = await lib.saveOutputs([{ bytes: PNG }], meta('first', 'default', s.id));
		vi.setSystemTime(new Date('2026-11-24T11:00:00Z'));
		const second = await lib.saveOutputs([{ bytes: PNG }], meta('second', 'default', s.id));
		await lib.saveOutputs([{ bytes: PNG }], meta('elsewhere', 'default', other.id));
		await lib.saveOutputs([{ bytes: PNG }], meta('unlisted session'));
		vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
		const trashed = await lib.saveOutputs([{ bytes: PNG }], meta('trashed', 'default', s.id));
		await lib.trashResult('default', trashed.id);

		expect(first.session).toBe(s.id);
		expect((await sessionResults('default', s.id)).map((r) => r.uid)).toEqual([first.uid, second.uid]);
	});

	it('numbers results oldest first and links each to the image it was made from', async () => {
		vi.useFakeTimers();
		const s = await createSession('default');
		vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
		const one = await lib.saveOutputs([{ bytes: PNG }], meta('one', 'default', s.id));
		vi.setSystemTime(new Date('2026-11-24T11:00:00Z'));
		await lib.saveOutputs([{ bytes: PNG }], { ...meta('two', 'default', s.id), parentId: one.uid });
		vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
		await lib.saveOutputs([{ bytes: PNG }], { ...meta('three', 'default', s.id), parentId: one.uid });
		const items = await sessionItems('default', s.id);
		expect(items.map((i) => [i.title, i.seq, i.parentSeq])).toEqual([
			['one', 1, null],
			['two', 2, 1],
			['three', 3, 1]
		]);
	});

	it('finds the image a session works on, with no fallback to the latest', () => {
		const results = [{ id: 'a', uid: 'r_a' }, { id: 'b', uid: 'r_b' }] as never[];
		expect(workingOf({ working: { kind: 'image', result: 'r_a' } }, results)).toBe(results[0]);
		expect(workingOf({ working: { kind: 'image', result: 'r_gone' } }, results)).toBeNull();
		expect(workingOf({ working: { kind: 'new-shot' } }, results)).toBeNull();
	});

	it('lists Library cards with cover, image count and cost, and counts every live result', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-24T09:00:00Z'));
		const empty = await createSession('default', { title: 'Empty' });
		const s = await createSession('default', { title: 'Fox' });
		vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
		const first = await lib.saveOutputs([{ bytes: PNG }], meta('first', 'default', s.id));
		vi.setSystemTime(new Date('2026-11-24T11:00:00Z'));
		await lib.saveOutputs([{ bytes: PNG }], meta('second', 'default', s.id));
		await lib.saveOutputs([{ bytes: PNG }], meta('unlisted session'));
		await saveSession(resultSaved(s, first.uid));

		const { cards, results } = await sessionCards('default');
		expect(cards.map((c) => [c.session.title, c.cover?.title ?? null, c.images, +c.cost.toFixed(2)])).toEqual([
			['Fox', 'first', 2, 0.08],
			['Empty', null, 0, 0]
		]);
		expect(cards[1].session.id).toBe(empty.id);
		expect(results).toBe(3);
	});

	it('moves a session and its results to the trash as one, and restores them together', async () => {
		const fox = await createSession('default', { title: 'Fox' });
		const other = await createSession('default', { title: 'Other' });
		const a = await lib.saveOutputs([{ bytes: PNG }], meta('a', 'default', fox.id));
		await lib.saveOutputs([{ bytes: PNG }], meta('b', 'default', fox.id));
		const c = await lib.saveOutputs([{ bytes: PNG }], meta('c', 'default', fox.id));
		await lib.saveOutputs([{ bytes: PNG }], meta('kept', 'default', other.id));
		await lib.trashResult('default', c.id);

		expect(await trashSession('default', fox.id)).toEqual({ images: 2 });
		expect((await listSessions('default')).sessions.map((s) => s.title)).toEqual(['Other']);
		expect((await sessionCards('default')).cards.map((x) => x.session.title)).toEqual(['Other']);
		await expect(getSession('default', fox.id)).rejects.toThrow(/in the trash/);
		await expect(saveSession(fox)).rejects.toThrow(/in the trash/);
		await expect(trashSession('default', fox.id)).rejects.toThrow(/already in the trash/);
		// Its results are listed with the session, not on their own, including one deleted before it.
		expect(await lib.listTrash('default')).toEqual([]);
		const trashed = await listTrashedSessions();
		expect(trashed.map((t) => [t.session.title, t.images, t.cover?.title, t.workspaceName])).toEqual([['Fox', 3, 'c', 'Default']]);

		expect(await restoreSession('default', fox.id)).toEqual({ images: 3 });
		expect((await getSession('default', fox.id)).trashedAt).toBeNull();
		expect((await sessionResults('default', fox.id)).map((r) => r.title)).toEqual(['a', 'b', 'c']);
		expect(JSON.parse((await readText(folder, a.id))!)).toMatchObject({ trashedAt: null, trashedWithSession: false });
		expect(JSON.parse((await readText(folder, `workspaces/default/sessions/${fox.id}.json`))!)).toMatchObject({ trashedAt: null });
		expect(await listTrashedSessions()).toEqual([]);
		await expect(restoreSession('default', fox.id)).rejects.toThrow(/isn't in the trash/);
	});

	it('restores everything after a delete that stopped before its results were marked', async () => {
		const fox = await createSession('default', { title: 'Fox' });
		await lib.saveOutputs([{ bytes: PNG }], meta('a', 'default', fox.id));
		// The session file is written first; here the tab closed before its results were touched.
		await folder.write(`workspaces/default/sessions/${fox.id}.json`, JSON.stringify({ ...fox, trashedAt: new Date().toISOString() }));
		expect((await listSessions('default')).sessions).toEqual([]);
		expect((await listTrashedSessions()).map((t) => t.session.title)).toEqual(['Fox']);
		await restoreSession('default', fox.id);
		expect((await sessionResults('default', fox.id)).map((r) => r.title)).toEqual(['a']);
	});

	it('deletes a trashed session and its images for good, leaving other sessions alone', async () => {
		const fox = await createSession('default', { title: 'Fox' });
		const other = await createSession('default', { title: 'Other' });
		const a = await lib.saveOutputs([{ bytes: PNG }], meta('a', 'default', fox.id));
		const kept = await lib.saveOutputs([{ bytes: PNG }], meta('kept', 'default', other.id));
		await expect(deleteSessionForever('default', fox.id)).rejects.toThrow(/to the trash before/);
		await trashSession('default', fox.id);
		expect(await deleteSessionForever('default', fox.id)).toEqual({ images: 1 });
		expect(await folder.size(a.files[0])).toBeNull();
		expect(await folder.size(a.id)).toBeNull();
		expect(await folder.size(`workspaces/default/sessions/${fox.id}.json`)).toBeNull();
		expect(await folder.size(kept.files[0])).not.toBeNull();
		expect((await listSessions('default')).sessions.map((s) => s.title)).toEqual(['Other']);
	});

	it('empties trashed sessions only in the workspaces asked for', async () => {
		const ws = await createWorkspace('Logo');
		const here = await createSession('default', { title: 'Here' });
		const there = await createSession(ws.id, { title: 'There' });
		await lib.saveOutputs([{ bytes: PNG }], meta('h', 'default', here.id));
		await trashSession('default', here.id);
		await trashSession(ws.id, there.id);
		expect(await emptyTrashedSessions(['default'])).toEqual({ sessions: 1, images: 1 });
		expect((await listTrashedSessions()).map((t) => t.session.title)).toEqual(['There']);
		expect(await emptyTrashedSessions()).toEqual({ sessions: 1, images: 0 });
		expect(await listTrashedSessions()).toEqual([]);
	});

	it('finds a live result in its own workspace only', async () => {
		const ws = await createWorkspace('Logo');
		const here = await lib.saveOutputs([{ bytes: PNG }], meta('here'));
		const there = await lib.saveOutputs([{ bytes: PNG }], meta('there', ws.id));
		expect((await resultIn('default', here.uid))?.title).toBe('here');
		expect(await resultIn('default', there.uid)).toBeNull();
		await lib.trashResult('default', here.id);
		expect(await resultIn('default', here.uid)).toBeNull();
	});

	it("doesn't disturb the workspace list", async () => {
		await createSession('default');
		const { listWorkspaces } = await import('#lib/data/workspaces.ts');
		const { workspaces, skipped } = await listWorkspaces();
		expect(workspaces.map((w) => w.id)).toEqual(['default']);
		expect(skipped).toEqual([]);
	});
});

describe('moveSession', () => {
	/** A session in Default with a live and a deleted image and a recipe saved from it, a neighbour, and a workspace to move to. */
	async function setUp() {
		const comics = (await createWorkspace('Comics')).id;
		const s = await createSession('default', { title: 'Fox' });
		const other = await createSession('default', { title: 'Owl' });
		const live = await lib.saveOutputs([{ bytes: PNG }], meta('Fox', 'default', s.id));
		const gone = await lib.saveOutputs([{ bytes: PNG }], meta('Fox 2', 'default', s.id));
		await lib.trashResult('default', gone.id);
		const theirs = await lib.saveOutputs([{ bytes: PNG }], meta('Owl', 'default', other.id));
		const recipe = await createRecipe({ name: 'Fox look', from: { workspace: 'default', session: s.id } });
		return { comics, s, other, live, gone, theirs, recipe };
	}
	type SetUp = Awaited<ReturnType<typeof setUp>>;

	/** Everything of the session is in Comics, once, and nothing else has moved. */
	async function expectMoved({ comics, s, other, live, gone, theirs, recipe }: SetUp) {
		expect(await getSession(comics, s.id)).toEqual({ ...s, workspace: comics });
		await expect(getSession('default', s.id)).rejects.toThrow(/no session/);
		expect((await sessionItems(comics, s.id)).map((r) => r.uid)).toEqual([live.uid]);
		expect((await lib.listTrash(comics)).map((r) => r.uid)).toEqual([gone.uid]);
		expect((await getRecipe(recipe.id)).from).toEqual({ workspace: comics, session: s.id });
		expect((await sessionItems('default', other.id)).map((r) => r.uid)).toEqual([theirs.uid]);
		expect([...folder.files.keys()].filter((k) => k.startsWith('moving/'))).toEqual([]);
		expect(await sessionWorkspaces()).toEqual(new Map([[s.id, comics], [other.id, 'default']]));
	}

	it('takes its images, deleted ones too, and keeps its dates', async () => {
		const made = await setUp();
		await moveSession('default', made.s.id, made.comics);
		await expectMoved(made);
	});

	it('is finished when the library opens, or by moving again, wherever it was cut off', async () => {
		let cuts = 0;
		for (const resume of ['open', 'again'] as const) {
			for (let allowed = 0; ; allowed++) {
				folder = memoryLibrary();
				const made = await setUp();
				const { write, remove } = folder;
				let left = allowed;
				const limited = <A extends unknown[]>(fn: (...args: A) => Promise<void>) => async (...args: A) => {
					if (left-- <= 0) throw new Error('cut off');
					await fn(...args);
				};
				folder.write = limited(write);
				folder.remove = limited(remove);
				const cut = await moveSession('default', made.s.id, made.comics).then(
					() => false,
					() => true
				);
				Object.assign(folder, { write, remove });
				if (!cut) {
					await expectMoved(made);
					break;
				}
				cuts++;
				if (resume === 'open') await finishMoves();
				else await moveSession('default', made.s.id, made.comics);
				// Cut off before its first write, nothing has started, so opening the library leaves it where it was.
				if (resume === 'open' && allowed === 0) expect(await getSession('default', made.s.id)).toEqual(made.s);
				else await expectMoved(made);
			}
		}
		// The note, the session, two records, the recipe, the old file and the note's removal, for each way to resume.
		expect(cuts).toBe(14);
	});

	it('keeps a change made to the session after the move was cut off', async () => {
		const made = await setUp();
		const { write } = folder;
		let left = 2;
		folder.write = async (path, data) => {
			if (left-- <= 0) throw new Error('cut off');
			await write(path, data);
		};
		await expect(moveSession('default', made.s.id, made.comics)).rejects.toThrow('cut off');
		folder.write = write;
		await new Promise((r) => setTimeout(r, 5));
		await renameSession('default', made.s.id, 'Red fox');
		await finishMoves();
		expect((await getSession(made.comics, made.s.id)).title).toBe('Red fox');
	});

	it('goes back when the workspace it was moving to has been deleted', async () => {
		const made = await setUp();
		await folder.write(`moving/${made.s.id}.json`, JSON.stringify({ session: made.s.id, from: 'default', to: 'ws_ffffff' }));
		await finishMoves();
		expect(await getSession('default', made.s.id)).toEqual(made.s);
		expect(await sessionItems('default', made.s.id)).toHaveLength(1);
		expect(await folder.size(`moving/${made.s.id}.json`)).toBeNull();
	});

	it('refuses a session in the trash and an unknown workspace, changing nothing', async () => {
		const made = await setUp();
		await expect(moveSession('default', made.s.id, 'ws_ffffff')).rejects.toThrow();
		await trashSession('default', made.s.id);
		await expect(moveSession('default', made.s.id, made.comics)).rejects.toThrow(/in the trash/);
		expect((await sessionWorkspaces()).get(made.s.id)).toBe('default');
	});
});
