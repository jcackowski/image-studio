import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import { useFolder } from './context';
import { walk } from './folder';
import { memoryFolder } from './folder-memory';
import * as lib from './library';
import { readUsage } from './usage';
import { createWorkspace, folderName, listWorkspaces, nameProblem, renameWorkspace, requireWorkspace, setWorkspaceCleanupModel } from './workspaces';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryFolder();
	useFolder(folder);
});

const meta = (title: string, workspace = 'default', parentId: string | null = null): lib.ResultMeta => ({
	workspace,
	parentId,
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

/** A record as saved before workspaces (and uids) existed. */
async function oldRecord(name: string, extra: Record<string, unknown> = {}) {
	const id = `outputs/2026-10/${name}.json`;
	await folder.write(`outputs/2026-10/${name}.png`, PNG);
	await folder.write(id, JSON.stringify({ ...meta(name), workspace: undefined, id, createdAt: `2026-10-0${extra.day ?? 1}T00:00:00.000Z`, files: [`outputs/2026-10/${name}.png`], ...extra }));
	return id;
}

describe('workspace names and folders', () => {
	it('checks names: required, trimmed, at most 60 characters, unique ignoring case and spaces', () => {
		expect(nameProblem('  ', [])).toMatch(/Enter a name/);
		expect(nameProblem('x'.repeat(61), [])).toMatch(/at most 60/);
		expect(nameProblem('x'.repeat(60), [])).toBeNull();
		expect(nameProblem(' My Logo ', ['mylogo'])).toMatch(/already exists/);
		expect(nameProblem('RPG story', ['Default', 'Logo'])).toBeNull();
	});

	it('makes names safe as Windows folder names', () => {
		expect(folderName('RPG: act 1/2?')).toBe('RPG- act 1-2-');
		expect(folderName('  logo.  ')).toBe('logo');
		expect(folderName('con')).toBe('con-');
		expect(folderName('...')).toBe('workspace');
	});
});

describe('workspaces', () => {
	it('starts with an implicit Default, and opening writes nothing', async () => {
		expect(await listWorkspaces()).toEqual({ workspaces: [{ id: 'default', name: 'Default', sourceDir: 'source' }], skipped: [] });
		expect(await walk(folder, '')).toEqual([]);
	});

	it('creates a workspace with a random id, a file and its own source folder', async () => {
		const w = await createWorkspace('  RPG story ');
		expect(w).toMatchObject({ name: 'RPG story', sourceDir: 'source/RPG story' });
		expect(w.id).toMatch(/^ws_[a-f0-9]{6}$/);
		expect(folder.dirs.has('source/RPG story')).toBe(true);
		expect(JSON.parse(new TextDecoder().decode((await folder.read(`workspaces/${w.id}/workspace.json`))!))).toEqual(w);
		expect((await listWorkspaces()).workspaces.map((x) => x.name)).toEqual(['Default', 'RPG story']);
	});

	it('refuses a duplicate name, counting trashed workspaces, and writes nothing', async () => {
		const w = await createWorkspace('Logo');
		await folder.write(`workspaces/${w.id}/workspace.json`, JSON.stringify({ ...w, trashedAt: '2026-11-01T00:00:00.000Z' }));
		const before = await walk(folder, '');
		await expect(createWorkspace('LOGO')).rejects.toThrow(/already exists/);
		await expect(createWorkspace('default')).rejects.toThrow(/already exists/);
		expect(await walk(folder, '')).toEqual(before);
	});

	it('makes the source folder unique when the name is taken', async () => {
		await folder.write('source/Logo/old.png', PNG);
		await folder.write('source/logo 2.png', PNG);
		const w = await createWorkspace('logo');
		expect(w.sourceDir).toBe('source/logo 2');
		expect((await createWorkspace('logo!')).sourceDir).toBe('source/logo!');
	});

	it('skips a damaged workspace file with a warning, and its results show in Default', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const w = await createWorkspace('Logo');
		const r = await lib.saveOutputs([{ bytes: PNG }], meta('Mark', w.id));
		await folder.write(`workspaces/${w.id}/workspace.json`, '{not json');
		const { workspaces, skipped } = await listWorkspaces();
		expect(workspaces.map((x) => x.id)).toEqual(['default']);
		expect(skipped).toEqual([`workspaces/${w.id}/workspace.json`]);
		expect(warn).toHaveBeenCalled();
		expect((await lib.listLibrary('default')).map((x) => x.id)).toEqual([r.id]);
		// The record itself is unchanged, so the result returns to its workspace once the file is fixed.
		expect(JSON.parse(new TextDecoder().decode((await folder.read(r.id))!)).workspace).toBe(w.id);
		warn.mockRestore();
	});
});

describe('cleanup model', () => {
	it('is saved in the workspace file and cleared with an empty choice', async () => {
		const w = await createWorkspace('Products');
		expect((await setWorkspaceCleanupModel(w.id, 'openai/some-vision-model')).cleanupModel).toBe('openai/some-vision-model');
		expect((await requireWorkspace(w.id)).cleanupModel).toBe('openai/some-vision-model');
		expect(await setWorkspaceCleanupModel(w.id, '')).toEqual(w);
		expect((await requireWorkspace(w.id)).cleanupModel).toBeUndefined();
	});
});

describe('renaming', () => {
	it('changes only the workspace file; results and the source folder stay put', async () => {
		const w = await createWorkspace('RPG story');
		const r = await lib.saveOutputs([{ bytes: PNG }], meta('Hero', w.id));
		const before = new Map([...folder.files].filter(([k]) => !k.startsWith('workspaces/')));
		const renamed = await renameWorkspace(w.id, '  Saga  ');
		expect(renamed).toEqual({ ...w, name: 'Saga' });
		expect(new Map([...folder.files].filter(([k]) => !k.startsWith('workspaces/')))).toEqual(before);
		expect((await lib.listLibrary(w.id)).map((x) => x.id)).toEqual([r.id]);
		expect((await lib.listSource(w.id)).dir).toBe('source/RPG story');
	});

	it('renames Default by giving it a file', async () => {
		await renameWorkspace('default', 'One-offs');
		expect((await listWorkspaces()).workspaces[0]).toEqual({ id: 'default', name: 'One-offs', sourceDir: 'source' });
		expect(await folder.read('workspaces/default/workspace.json')).not.toBeNull();
	});

	it('allows a change of case to its own name, and refuses names in use, trashed ones included', async () => {
		const w = await createWorkspace('Logo');
		const t = await createWorkspace('Old');
		await folder.write(`workspaces/${t.id}/workspace.json`, JSON.stringify({ ...t, trashedAt: '2026-11-01T00:00:00.000Z' }));
		expect((await renameWorkspace(w.id, 'LOGO')).name).toBe('LOGO');
		await expect(renameWorkspace(w.id, 'old')).rejects.toThrow(/already exists/);
		await expect(renameWorkspace(w.id, 'Default')).rejects.toThrow(/already exists/);
		await expect(renameWorkspace(w.id, ' ')).rejects.toThrow(/Enter a name/);
		await expect(renameWorkspace('ws_ffffff', 'X')).rejects.toThrow(/no workspace/);
	});
});

describe('results by workspace', () => {
	it('opens an existing library as Default, unchanged, without writing anything', async () => {
		const a = await oldRecord('fox', { day: 1 });
		await oldRecord('fox-2', { day: 2, parentId: a });
		await folder.write('trash/outputs/2026-10/gone.json', JSON.stringify({ ...meta('Gone'), workspace: undefined, id: 'outputs/2026-10/gone.json', createdAt: '2026-10-01T00:00:00.000Z', files: [], trashedAt: '2026-10-05T00:00:00.000Z' }));
		const before = new Map(folder.files);
		const { items } = await api.library('default');
		expect(items.map((i) => [i.title, i.seq, i.seriesSize, i.seriesCost])).toEqual([
			['fox-2', 2, 2, 0.08],
			['fox', 1, 2, 0.08]
		]);
		expect((await api.trash('default')).items.map((i) => i.title)).toEqual(['Gone']);
		expect(new Map(folder.files)).toEqual(before);
	});

	it("keeps each workspace's Library and Trash apart, and lists everything in All trash", async () => {
		const w = await createWorkspace('Logo');
		const d = await lib.saveOutputs([{ bytes: PNG }], meta('In default'));
		const l = await lib.saveOutputs([{ bytes: PNG }], meta('In logo', w.id));
		expect((await lib.listLibrary('default')).map((x) => x.title)).toEqual(['In default']);
		expect((await lib.listLibrary(w.id)).map((x) => x.title)).toEqual(['In logo']);

		await lib.trashResult(w.id, l.id);
		expect(await lib.listTrash('default')).toEqual([]);
		expect((await lib.listTrash(w.id)).map((x) => x.title)).toEqual(['In logo']);
		expect((await lib.listAllTrash()).map((x) => [x.title, x.workspaceName])).toEqual([['In logo', 'Logo']]);

		await lib.trashResult('default', d.id);
		expect((await lib.trashSummary(w.id)).results).toBe(1);
		expect(await lib.emptyTrash(w.id)).toEqual({ results: 1, files: 2 });
		expect((await lib.listTrash('default')).map((x) => x.title)).toEqual(['In default']);
	});

	it("refuses to act on another workspace's result", async () => {
		const w = await createWorkspace('Logo');
		const l = await lib.saveOutputs([{ bytes: PNG }], meta('In logo', w.id));
		await expect(lib.trashResult('default', l.id)).rejects.toThrow(/isn't in this workspace/);
		await expect(lib.importOutput('default', l.files[0])).rejects.toThrow(/isn't in this workspace/);
		await lib.trashResult(w.id, l.id);
		await expect(lib.restoreResult('default', l.id)).rejects.toThrow(/isn't in this workspace/);
		await expect(lib.deleteForever('default', l.id)).rejects.toThrow(/isn't in this workspace/);
		expect(await lib.listTrash(w.id)).toHaveLength(1);
	});

	it('throws a clear error for an unknown workspace id, and writes nothing', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.trashResult('default', s.id);
		const before = new Map(folder.files);
		const unknown = /no workspace with the id "ws_ffffff"/;
		await expect(requireWorkspace('ws_ffffff')).rejects.toThrow(unknown);
		await expect(lib.saveOutputs([{ bytes: PNG }], meta('Fox', 'ws_ffffff'))).rejects.toThrow(unknown);
		await expect(lib.listLibrary('ws_ffffff')).rejects.toThrow(unknown);
		await expect(lib.listTrash('ws_ffffff')).rejects.toThrow(unknown);
		await expect(lib.trashResult('ws_ffffff', s.id)).rejects.toThrow(unknown);
		await expect(lib.restoreResult('ws_ffffff', s.id)).rejects.toThrow(unknown);
		await expect(lib.deleteForever('ws_ffffff', s.id)).rejects.toThrow(unknown);
		await expect(lib.emptyTrash('ws_ffffff')).rejects.toThrow(unknown);
		await expect(lib.trashSummary('ws_ffffff')).rejects.toThrow(unknown);
		await expect(lib.importOutput('ws_ffffff', s.files[0])).rejects.toThrow(unknown);
		await expect(lib.listSource('ws_ffffff')).rejects.toThrow(unknown);
		await expect(lib.importSource('ws_ffffff', 'a.png')).rejects.toThrow(unknown);
		expect(new Map(folder.files)).toEqual(before);
	});

	it('finds the workspace of a result by uid or path', async () => {
		const w = await createWorkspace('Logo');
		const l = await lib.saveOutputs([{ bytes: PNG }], meta('In logo', w.id));
		const old = await oldRecord('fox');
		expect(await lib.workspaceOfResult(l.uid!)).toBe(w.id);
		expect(await lib.workspaceOfResult(old)).toBe('default');
		expect(await lib.workspaceOfResult('r_missing')).toBeNull();
	});
});

describe('source folders by workspace', () => {
	it("lists only the workspace's own folder; Default lists files directly in source/", async () => {
		const w = await createWorkspace('Logo');
		await folder.write('source/a.png', PNG);
		await folder.write('source/Logo/b.png', PNG);
		expect((await lib.listSource('default')).files.map((f) => f.path)).toEqual(['source/a.png']);
		expect(await lib.listSource(w.id)).toEqual({ dir: 'source/Logo', files: [{ name: 'b.png', path: 'source/Logo/b.png' }] });
		expect((await lib.importSource(w.id, 'b.png')).ext).toBe('png');
		await expect(lib.importSource(w.id, 'a.png')).rejects.toThrow(/No such file/);
	});
});

describe('usage by workspace', () => {
	it('records the workspace on lines filled in from records; totals are unchanged', async () => {
		const w = await createWorkspace('Logo');
		await oldRecord('fox');
		const l = await lib.saveOutputs([{ bytes: PNG }], meta('In logo', w.id));
		const lines = await readUsage();
		expect(lines.map((e) => [e.resultId, e.workspace])).toEqual([
			['outputs/2026-10/fox.json', 'default'],
			[l.uid, w.id]
		]);
		expect((await api.usage()).summary.periods.all).toMatchObject({ images: 2 });
	});

	it('filters by workspace, and the parts add up to all', async () => {
		const w = await createWorkspace('Logo');
		await oldRecord('fox');
		await lib.saveOutputs([{ bytes: PNG }], meta('In logo', w.id));
		const images = async (ws: string | null) => (await api.usage(ws)).summary.periods.all.images;
		expect([await images(null), await images('default'), await images(w.id)]).toEqual([2, 1, 1]);
	});
});

describe('deleting a workspace', () => {
	async function setUp() {
		const w = await createWorkspace('RPG story');
		const a = await lib.saveOutputs([{ bytes: PNG }], meta('Hero', w.id));
		const b = await lib.saveOutputs([{ bytes: PNG }], meta('Map', w.id));
		const earlier = await lib.saveOutputs([{ bytes: PNG }], meta('Old sketch', w.id));
		await lib.trashResult(w.id, earlier.id);
		const keep = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		return { w, a, b, earlier, keep };
	}

	it('refuses Default', async () => {
		await expect(lib.trashWorkspace('default')).rejects.toThrow(/must always be one workspace/);
	});

	it('moves the workspace and its live results to the trash, stamped together', async () => {
		const { w, a, earlier, keep } = await setUp();
		const earlierStamp = (await lib.listTrash(w.id))[0].trashedAt;
		expect(await lib.trashWorkspace(w.id)).toEqual({ results: 2 });
		const ws = (await listWorkspaces()).workspaces.find((x) => x.id === w.id)!;
		expect(ws.trashedAt).toBeTruthy();
		const trash = await lib.listAllTrash();
		expect(trash.filter((t) => t.workspace === w.id)).toHaveLength(3);
		expect(trash.find((t) => t.id === a.id)?.trashedAt).toBe(ws.trashedAt);
		expect(trash.find((t) => t.id === earlier.id)?.trashedAt).toBe(earlierStamp);
		expect((await lib.listLibrary('default')).map((x) => x.id)).toEqual([keep.id]);
		expect(await lib.listTrashedWorkspaces()).toEqual([{ workspace: ws, results: 3 }]);
		// The name stays reserved while it's in the trash.
		await expect(createWorkspace('rpg story')).rejects.toThrow(/already exists/);
	});

	it('restores the workspace and exactly the results trashed with it', async () => {
		const { w, a, b, earlier } = await setUp();
		await lib.trashWorkspace(w.id);
		expect(await lib.restoreWorkspace(w.id)).toEqual({ results: 2 });
		expect((await requireWorkspace(w.id)).trashedAt).toBeUndefined();
		expect((await lib.listLibrary(w.id)).map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
		expect((await lib.listTrash(w.id)).map((x) => x.id)).toEqual([earlier.id]);
		const file = JSON.parse(new TextDecoder().decode((await folder.read(`workspaces/${w.id}/workspace.json`))!));
		expect('trashedAt' in file).toBe(false);
	});

	it('restores the workspace when one of its results is restored, and only that result', async () => {
		const { w, a } = await setUp();
		await lib.trashWorkspace(w.id);
		expect(await lib.restoreResult(w.id, a.id)).toEqual({ restoredWorkspace: 'RPG story' });
		expect((await requireWorkspace(w.id)).trashedAt).toBeUndefined();
		expect((await lib.listLibrary(w.id)).map((x) => x.id)).toEqual([a.id]);
		expect(await lib.listTrash(w.id)).toHaveLength(2);
	});

	it('deletes a trashed workspace forever, freeing its name and leaving its source folder', async () => {
		const { w, keep } = await setUp();
		await folder.write('source/RPG story/art.png', PNG);
		await expect(lib.deleteWorkspaceForever(w.id)).rejects.toThrow(/to the trash before/);
		await lib.trashWorkspace(w.id);
		expect(await lib.deleteWorkspaceForever(w.id)).toEqual({ results: 3, sourceDir: 'source/RPG story' });
		expect((await listWorkspaces()).workspaces.map((x) => x.id)).toEqual(['default']);
		expect((await walk(folder, 'outputs')).sort()).toEqual([keep.files[0], keep.id].sort());
		expect(await folder.read('source/RPG story/art.png')).toEqual(PNG);
		expect((await createWorkspace('RPG story')).sourceDir).toBe('source/RPG story 2');
	});

	it('empties All trash: trashed results everywhere and deleted workspaces, leaving live results and source folders', async () => {
		const { w, keep } = await setUp();
		const other = await createWorkspace('Logos');
		const logo = await lib.saveOutputs([{ bytes: PNG }], meta('Logo', other.id));
		const kept = await lib.saveOutputs([{ bytes: PNG }], meta('Kept', other.id));
		await lib.trashResult(other.id, logo.id);
		const fox2 = await lib.saveOutputs([{ bytes: PNG }], meta('Fox 2'));
		await lib.trashResult('default', fox2.id);
		await folder.write('source/RPG story/art.png', PNG);
		await lib.trashWorkspace(w.id);

		expect(await lib.allTrashSummary()).toEqual({ results: 5, files: 10, bytes: expect.any(Number), workspaces: ['RPG story'] });
		expect(await lib.emptyAllTrash()).toEqual({ results: 5, files: 10, workspaces: ['RPG story'] });
		expect(await lib.listAllTrash()).toEqual([]);
		expect(await lib.listTrashedWorkspaces()).toEqual([]);
		expect((await listWorkspaces()).workspaces.map((x) => x.id)).toEqual(['default', other.id]);
		expect((await walk(folder, 'outputs')).sort()).toEqual([keep.files[0], keep.id, kept.files[0], kept.id].sort());
		expect(await folder.read('source/RPG story/art.png')).toEqual(PNG);
		expect(await lib.allTrashSummary()).toEqual({ results: 0, files: 0, bytes: 0, workspaces: [] });
	});

	it('leaves every result findable when a delete or restore stops partway', async () => {
		const { w, a, b } = await setUp();
		// A delete interrupted before the workspace file: the workspace is live, some results in its Trash.
		const realWrite = folder.write;
		let writes = 0;
		folder.write = async (path, data) => {
			if (++writes === 2) throw new Error('tab closed');
			return realWrite(path, data);
		};
		await expect(lib.trashWorkspace(w.id)).rejects.toThrow(/tab closed/);
		folder.write = realWrite;
		expect((await requireWorkspace(w.id)).trashedAt).toBeUndefined();
		const shown = [...(await lib.listLibrary(w.id)), ...(await lib.listTrash(w.id))].map((x) => x.id);
		expect(shown).toEqual(expect.arrayContaining([a.id, b.id]));

		// A restore interrupted after the workspace file: the workspace is live, the rest still in its Trash.
		await lib.trashResult(w.id, a.id);
		await lib.trashResult(w.id, b.id).catch(() => {});
		await lib.trashWorkspace(w.id);
		writes = 0;
		folder.write = async (path, data) => {
			if (++writes === 2) throw new Error('tab closed');
			return realWrite(path, data);
		};
		await expect(lib.restoreWorkspace(w.id)).rejects.toThrow(/tab closed/);
		folder.write = realWrite;
		expect((await requireWorkspace(w.id)).trashedAt).toBeUndefined();
		const after = [...(await lib.listLibrary(w.id)), ...(await lib.listTrash(w.id))].map((x) => x.id);
		expect(after).toEqual(expect.arrayContaining([a.id, b.id]));
	});
});
