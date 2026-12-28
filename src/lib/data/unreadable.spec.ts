import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '#lib/data/api.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';
import * as lib from '#lib/data/library.ts';
import { createRecipe } from '#lib/data/recipes.ts';
import { createSession, listSessions } from '#lib/data/sessions.ts';
import { memoryLibrary, resultMeta } from '#lib/data/test-library.ts';
import { listUnreadable, moveUnreadable } from '#lib/data/unreadable.ts';
import { createWorkspace, listWorkspaces } from '#lib/data/workspaces.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryLibrary();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const paths = () => [...folder.files.keys()];
const brokenUnder = (to: string) =>
	paths()
		.filter((p) => p.startsWith(`${to}/`))
		.map((p) => p.slice(to.length + 1))
		.sort();

describe('unreadable files', () => {
	it('lists unreadable sessions, recipes and workspaces with why, and what goes with each', async () => {
		const s = await createSession('default', { title: 'Broken' });
		await lib.saveOutputs([{ bytes: PNG }], resultMeta('Its image', { session: s.id }));
		await folder.write(`workspaces/default/sessions/${s.id}.json`, JSON.stringify({ ...s, chat: [{ kind: 'marker', marker: 'gone' }] }));
		await folder.write('recipes/rc_ffffffffffff.json', '{ not json');
		const w = await createWorkspace('Logo');
		await lib.saveOutputs([{ bytes: PNG }], resultMeta('Mark', { workspace: w.id }));
		await folder.write(`workspaces/${w.id}/workspace.json`, '{ not json');
		api.rereadFolder();
		const list = await listUnreadable();
		expect(list.map((f) => [f.kind, f.path, f.images])).toEqual([
			['workspace', `workspaces/${w.id}/workspace.json`, 1],
			['session', `workspaces/default/sessions/${s.id}.json`, 1],
			['recipe', 'recipes/rc_ffffffffffff.json', 0]
		]);
		expect(list.every((f) => f.reason.length > 0)).toBe(true);
	});

	it('moves a session with its images into broken/<time>/, keeping their paths, and leaves the rest', async () => {
		const good = await createSession('default', { title: 'Good' });
		const s = await createSession('default', { title: 'Broken' });
		const r = await lib.saveOutputs([{ bytes: PNG }], resultMeta('Its image', { session: s.id }));
		const keep = await lib.saveOutputs([{ bytes: PNG }], resultMeta('Other', { session: good.id }));
		const file = `workspaces/default/sessions/${s.id}.json`;
		await folder.write(file, '{ not json');
		const { to, images } = await moveUnreadable(file);
		expect(to).toMatch(/^broken\/\d{4}-\d{2}-\d{2}T/);
		expect(images).toBe(1);
		expect(brokenUnder(to)).toEqual([file, r.id, ...r.files].sort());
		expect(paths()).not.toContain(file);
		expect(paths()).toContain(keep.id);
		expect(await listUnreadable()).toEqual([]);
		expect((await listSessions('default')).sessions.map((x) => x.id)).toEqual([good.id]);
		expect((await lib.listAllResults()).map((x) => x.id)).toEqual([keep.id]);
	});

	it('moves a workspace with its whole folder and every result in it', async () => {
		const w = await createWorkspace('Logo');
		const s = await createSession(w.id, { title: 'In it' });
		const r = await lib.saveOutputs([{ bytes: PNG }], resultMeta('Mark', { workspace: w.id, session: s.id }));
		const file = `workspaces/${w.id}/workspace.json`;
		await folder.write(file, '{ not json');
		api.rereadFolder();
		const { to, images } = await moveUnreadable(file);
		expect(images).toBe(1);
		expect(brokenUnder(to)).toEqual([file, `workspaces/${w.id}/sessions/${s.id}.json`, r.id, ...r.files].sort());
		expect(paths().some((p) => p.startsWith(`workspaces/${w.id}/`))).toBe(false);
		expect((await listWorkspaces()).skipped).toEqual([]);
	});

	it('moves a recipe on its own', async () => {
		const a = await createRecipe({ name: 'Fine' });
		await folder.write('recipes/rc_ffffffffffff.json', '{ not json');
		const { to, images } = await moveUnreadable('recipes/rc_ffffffffffff.json');
		expect(images).toBe(0);
		expect(brokenUnder(to)).toEqual(['recipes/rc_ffffffffffff.json']);
		expect(paths()).toContain(`recipes/${a.id}.json`);
	});

	it('leaves a file that can be read now where it is', async () => {
		const s = await createSession('default', { title: 'Fine' });
		await expect(moveUnreadable(`workspaces/default/sessions/${s.id}.json`)).rejects.toThrow(/can be read now/);
		expect(paths()).toContain(`workspaces/default/sessions/${s.id}.json`);
	});
});
