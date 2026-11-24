import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFolder } from './context';
import { memoryFolder } from './folder-memory';
import * as lib from './library';
import { createSession, currentOf, getSession, listSessions, renameSession, resultIn, sessionCards, sessionItems, sessionResults, updateSession } from './sessions';
import { createWorkspace } from './workspaces';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryFolder();
	useFolder(folder);
});
afterEach(() => vi.useRealTimers());

const meta = (title: string, workspace = 'default', session?: string): lib.ResultMeta => ({
	workspace,
	...(session ? { session } : {}),
	parentId: null,
	title,
	idea: 'idea',
	prompt: 'prompt',
	model: 'google/gemini-nano-banana-2.1',
	settings: {},
	refIds: [],
	cleanupModel: null,
	costUsd: 0.04,
	tokens: 1290
});

describe('sessions', () => {
	it('creates a session file in its workspace and lists it', async () => {
		const s = await createSession('default', { title: '  Fox in snow ', target: 'google/gemini-nano-banana-2.1', pins: ['subject'] });
		expect(s.id).toMatch(/^s_[a-f0-9]{12}$/);
		expect(await folder.size(`workspaces/default/sessions/${s.id}.json`)).not.toBeNull();
		expect(s).toMatchObject({ workspace: 'default', title: 'Fox in snow', currentResult: null, references: [], messages: [], pins: ['subject'] });
		expect((await listSessions('default')).sessions).toEqual([s]);
		expect(await getSession('default', s.id)).toEqual(s);
	});

	it('lists the most recently changed session first', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
		const a = await createSession('default', { title: 'A' });
		vi.setSystemTime(new Date('2026-11-24T11:00:00Z'));
		const b = await createSession('default', { title: 'B' });
		expect((await listSessions('default')).sessions.map((s) => s.title)).toEqual(['B', 'A']);
		vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
		await updateSession('default', a.id, { aspect: '16:9' });
		expect((await listSessions('default')).sessions.map((s) => s.id)).toEqual([a.id, b.id]);
	});

	it('updates fields and keeps id, workspace and creation time', async () => {
		const s = await createSession('default');
		const next = await updateSession('default', s.id, { currentResult: 'r_0123456789abcdef', references: [{ id: 'abc.png', path: 'refs/abc.png', label: 'Reference 1' }] });
		expect(next).toMatchObject({ id: s.id, workspace: 'default', createdAt: s.createdAt, currentResult: 'r_0123456789abcdef' });
		expect((await getSession('default', s.id)).references).toHaveLength(1);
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
		await expect(updateSession('default', s.id, { aspect: '1:1' })).rejects.toThrow(/no session/);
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
		expect(skipped.sort()).toEqual(['workspaces/default/sessions/s_aaaaaaaaaaaa.json', 'workspaces/default/sessions/s_bbbbbbbbbbbb.json']);
		await expect(getSession('default', 's_aaaaaaaaaaaa')).rejects.toThrow(/could not be read/);
		warn.mockRestore();
	});

	it("lists a session's live results oldest first, leaving out old records and other sessions", async () => {
		vi.useFakeTimers();
		const s = await createSession('default');
		const other = await createSession('default');
		vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
		const first = await lib.saveOutputs([{ bytes: PNG }], meta('first', 'default', s.id));
		vi.setSystemTime(new Date('2026-11-24T11:00:00Z'));
		const second = await lib.saveOutputs([{ bytes: PNG }], meta('second', 'default', s.id));
		await lib.saveOutputs([{ bytes: PNG }], meta('elsewhere', 'default', other.id));
		await lib.saveOutputs([{ bytes: PNG }], meta('no session'));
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
		await lib.saveOutputs([{ bytes: PNG }], { ...meta('two', 'default', s.id), parentId: one.uid! });
		vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
		await lib.saveOutputs([{ bytes: PNG }], { ...meta('three', 'default', s.id), parentId: one.uid! });
		const items = await sessionItems('default', s.id);
		expect(items.map((i) => [i.title, i.seq, i.parentSeq])).toEqual([
			['one', 1, null],
			['two', 2, 1],
			['three', 3, 1]
		]);
	});

	it('uses the current image when it exists, else the latest', () => {
		const results = [{ id: 'a', uid: 'r_a' }, { id: 'b', uid: 'r_b' }] as never[];
		expect(currentOf({ currentResult: 'r_a' }, results)).toBe(results[0]);
		expect(currentOf({ currentResult: 'r_gone' }, results)).toBe(results[1]);
		expect(currentOf({ currentResult: null }, [])).toBeNull();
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
		await lib.saveOutputs([{ bytes: PNG }], meta('no session'));
		await updateSession('default', s.id, { currentResult: first.uid! });

		const { cards, results } = await sessionCards('default');
		expect(cards.map((c) => [c.session.title, c.cover?.title ?? null, c.images, +c.cost.toFixed(2)])).toEqual([
			['Fox', 'first', 2, 0.08],
			['Empty', null, 0, 0]
		]);
		expect(cards[1].session.id).toBe(empty.id);
		expect(results).toBe(3);
	});

	it('keeps the image a session was started from, and drops a malformed one', async () => {
		const startFrom = { result: 'r_0123456789abcdef', session: 's_000000000001', seq: 3, title: 'Fox' };
		const s = await createSession('default', { startFrom });
		expect((await getSession('default', s.id)).startFrom).toEqual(startFrom);
		await folder.write(`workspaces/default/sessions/${s.id}.json`, JSON.stringify({ ...s, startFrom: { result: 1 } }));
		expect((await getSession('default', s.id)).startFrom).toBeUndefined();
	});

	it('finds a live result in its own workspace only', async () => {
		const ws = await createWorkspace('Logo');
		const here = await lib.saveOutputs([{ bytes: PNG }], meta('here'));
		const there = await lib.saveOutputs([{ bytes: PNG }], meta('there', ws.id));
		expect((await resultIn('default', here.uid!))?.title).toBe('here');
		expect(await resultIn('default', there.uid!)).toBeNull();
		await lib.trashResult('default', here.id);
		expect(await resultIn('default', here.uid!)).toBeNull();
	});

	it("doesn't disturb the workspace list", async () => {
		await createSession('default');
		const { listWorkspaces } = await import('./workspaces');
		const { workspaces, skipped } = await listWorkspaces();
		expect(workspaces.map((w) => w.id)).toEqual(['default']);
		expect(skipped).toEqual([]);
	});
});
