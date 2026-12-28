import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '#lib/data/api.ts';
import { useFolder } from '#lib/data/context.ts';
import { walk } from '#lib/data/folder.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';
import * as lib from '#lib/data/library.ts';
import { DEFAULT_WORKSPACE_FILE, memoryLibrary, resultMeta, usageLine, watchReads } from '#lib/data/test-library.ts';
import { recordUsage } from '#lib/data/usage.ts';
import { FORMATS } from '#lib/types.ts';
import type { WorkspaceEdit } from '#lib/types.ts';
import {
	createWorkspace,
	detailsProblem,
	ensureDefaultWorkspace,
	listWorkspaces,
	MAX_DESCRIPTION_LENGTH,
	MAX_RULE_LENGTH,
	MAX_RULES,
	nameProblem,
	requireWorkspace,
	updateWorkspace,
	writeWorkspaceFile
} from '#lib/data/workspaces.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryLibrary();
});

const meta = (title: string, workspace = 'default') => resultMeta(title, { workspace });
const stored = async (path: string) => JSON.parse(new TextDecoder().decode((await folder.read(path))!));

describe('workspace names and folders', () => {
	it('checks names: required, trimmed, at most 60 characters, unique ignoring case and spaces', () => {
		expect(nameProblem('  ', [])).toMatch(/Enter a name/);
		expect(nameProblem('x'.repeat(61), [])).toMatch(/at most 60/);
		expect(nameProblem('x'.repeat(60), [])).toBeNull();
		expect(nameProblem(' My Logo ', ['mylogo'])).toMatch(/already exists/);
		expect(nameProblem('RPG story', ['Default', 'Logo'])).toBeNull();
	});
});

describe('workspaces', () => {
	it("lists Default from its file, and listing writes nothing", async () => {
		const before = new Map(folder.files);
		expect(await listWorkspaces()).toEqual({ workspaces: [DEFAULT_WORKSPACE_FILE], skipped: [] });
		expect(new Map(folder.files)).toEqual(before);
	});

	it('gives an empty folder its Default file once, and never replaces one', async () => {
		const empty = memoryFolder();
		useFolder(empty);
		await expect(listWorkspaces()).rejects.toThrow(/Default workspace's file .* is missing/);
		await ensureDefaultWorkspace();
		const [def] = (await listWorkspaces()).workspaces;
		expect(def).toMatchObject({ format: FORMATS.workspace, id: 'default', name: 'Default', trashedAt: null, cleanupModel: null, description: '', rules: [] });
		await updateWorkspace('default', { name: 'One-offs', description: '', rules: [] });
		await ensureDefaultWorkspace();
		expect((await requireWorkspace('default')).name).toBe('One-offs');
	});

	it("refuses to go on when Default's file is damaged or made by another version", async () => {
		await folder.write('workspaces/default/workspace.json', JSON.stringify({ ...DEFAULT_WORKSPACE_FILE, format: FORMATS.workspace + 1 }));
		await expect(listWorkspaces()).rejects.toThrow(/could not be read: it was made by another version of the app/);
		await folder.write('workspaces/default/workspace.json', JSON.stringify({ ...DEFAULT_WORKSPACE_FILE, trashedAt: '2026-11-02T00:00:00.000Z' }));
		await expect(listWorkspaces()).rejects.toThrow(/Default can't be in the trash/);
		await ensureDefaultWorkspace();
		expect((await stored('workspaces/default/workspace.json')).trashedAt).not.toBeNull();
	});

	it('reads the workspace files once, until the app changes one or the folder is read again', async () => {
		const w = await createWorkspace('Logo');
		await lib.saveOutputs([{ bytes: PNG }], meta('Mark', w.id));
		const { reads, stop } = watchReads(folder);
		const ofWorkspaces = () => reads.splice(0).filter((p) => p.endsWith('/workspace.json')).length;
		const first = (await listWorkspaces()).workspaces;
		first[0].rules.push('changed by a caller');
		await Promise.all([listWorkspaces(), requireWorkspace(w.id), lib.listLibrary(w.id)]);
		expect(ofWorkspaces()).toBe(0);
		expect((await requireWorkspace('default')).rules).toEqual([]);
		await updateWorkspace(w.id, { name: 'Logos', description: '', rules: [] });
		ofWorkspaces();
		expect((await requireWorkspace(w.id)).name).toBe('Logos');
		expect(ofWorkspaces()).toBe(2);
		await folder.write(`workspaces/${w.id}/workspace.json`, JSON.stringify({ ...w, name: 'Renamed outside' }));
		api.rereadFolder();
		expect((await requireWorkspace(w.id)).name).toBe('Renamed outside');
		stop();
	});

	it("makes an empty Default file again, keeping Default's results, and says so", async () => {
		const r = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		for (const empty of ['', '  \n']) {
			await folder.write('workspaces/default/workspace.json', empty);
			api.rereadFolder();
			await expect(listWorkspaces()).rejects.toThrow(/could not be read/);
			expect((await api.openLibrary()).defaultRecreated).toBe(true);
			const [def] = (await listWorkspaces()).workspaces;
			expect(def).toMatchObject({ id: 'default', name: 'Default', trashedAt: null, description: '', rules: [] });
			expect((await lib.listLibrary('default')).map((x) => x.id)).toEqual([r.id]);
		}
		expect((await api.openLibrary()).defaultRecreated).toBe(false);
	});

	it("leaves another workspace's empty file skipped, as before", async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const w = await createWorkspace('Logo');
		await folder.write(`workspaces/${w.id}/workspace.json`, '');
		api.rereadFolder();
		expect(await ensureDefaultWorkspace()).toBeNull();
		const { workspaces, skipped } = await listWorkspaces();
		expect(workspaces.map((x) => x.id)).toEqual(['default']);
		expect(skipped.map((s) => s.path)).toEqual([`workspaces/${w.id}/workspace.json`]);
		expect(await folder.read(`workspaces/${w.id}/workspace.json`)).toEqual(new Uint8Array());
		warn.mockRestore();
	});

	it('creates a workspace with a random id and a file, and no other folder', async () => {
		const w = await createWorkspace('  RPG story ');
		expect(w).toMatchObject({ name: 'RPG story' });
		expect(w).not.toHaveProperty('sourceDir');
		expect(w.id).toMatch(/^ws_[a-f0-9]{6}$/);
		expect([...folder.dirs]).toEqual([]);
		expect([...folder.files.keys()].filter((k) => !k.startsWith('workspaces/'))).toEqual([]);
		expect(w).toMatchObject({ format: FORMATS.workspace, trashedAt: null, cleanupModel: null });
		expect(await stored(`workspaces/${w.id}/workspace.json`)).toEqual(w);
		expect((await listWorkspaces()).workspaces.map((x) => x.name)).toEqual(['Default', 'RPG story']);
	});

	it('refuses a duplicate name, counting trashed workspaces, and writes nothing', async () => {
		const w = await createWorkspace('Logo');
		await folder.write(`workspaces/${w.id}/workspace.json`, JSON.stringify({ ...w, trashedAt: '2026-11-01T00:00:00.000Z' }));
		api.rereadFolder();
		const before = await walk(folder, '');
		await expect(createWorkspace('LOGO')).rejects.toThrow(/already exists/);
		await expect(createWorkspace('default')).rejects.toThrow(/already exists/);
		expect(await walk(folder, '')).toEqual(before);
	});

	it('skips a damaged workspace file, or one made by another version, with a warning; its results are left out', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const w = await createWorkspace('Logo');
		const other = await createWorkspace('Other');
		const r = await lib.saveOutputs([{ bytes: PNG }], meta('Mark', w.id));
		await lib.trashResult(w.id, r.id);
		await folder.write(`workspaces/${w.id}/workspace.json`, '{not json');
		await folder.write(`workspaces/${other.id}/workspace.json`, JSON.stringify({ ...other, format: FORMATS.workspace + 1 }));
		api.rereadFolder();
		const { workspaces, skipped } = await listWorkspaces();
		expect(workspaces.map((x) => x.id)).toEqual(['default']);
		expect(skipped.map((f) => f.path).sort()).toEqual([`workspaces/${w.id}/workspace.json`, `workspaces/${other.id}/workspace.json`].sort());
		expect(skipped.find((f) => f.path.includes(other.id))?.reason).toMatch(/another version/);
		expect(warn).toHaveBeenCalled();
		expect(await lib.listLibrary('default')).toEqual([]);
		expect(await lib.listAllTrash()).toEqual([]);
		// The record itself is unchanged, so the result is back in its workspace once the file is fixed.
		expect((await stored(r.id)).workspace).toBe(w.id);
		warn.mockRestore();
	});

	it('refuses to write a workspace that fails its check', async () => {
		const before = new Map(folder.files);
		await expect(writeWorkspaceFile({ ...DEFAULT_WORKSPACE_FILE, createdAt: 'yesterday' })).rejects.toThrow(/"createdAt"/);
		expect(new Map(folder.files)).toEqual(before);
	});
});

describe('updating a workspace', () => {
	/** Saves `changes` over the workspace's current name, description and rules, as the dialog does. */
	const update = async (id: string, changes: Partial<WorkspaceEdit>) => {
		const w = await requireWorkspace(id);
		return updateWorkspace(id, { name: w.name, description: w.description, rules: w.rules, ...changes });
	};

	it('renames by changing only the workspace file; results stay put', async () => {
		const w = await createWorkspace('RPG story');
		const r = await lib.saveOutputs([{ bytes: PNG }], meta('Hero', w.id));
		const before = new Map([...folder.files].filter(([k]) => !k.startsWith('workspaces/')));
		const renamed = await update(w.id, { name: '  Saga  ' });
		expect(renamed).toEqual({ ...w, name: 'Saga' });
		expect(new Map([...folder.files].filter(([k]) => !k.startsWith('workspaces/')))).toEqual(before);
		expect((await lib.listLibrary(w.id)).map((x) => x.id)).toEqual([r.id]);
	});

	it('renames Default', async () => {
		await update('default', { name: 'One-offs' });
		expect((await listWorkspaces()).workspaces[0]).toEqual({ ...DEFAULT_WORKSPACE_FILE, name: 'One-offs' });
		expect((await stored('workspaces/default/workspace.json')).name).toBe('One-offs');
	});

	it('allows a change of case to its own name, and refuses names in use, trashed ones included', async () => {
		const w = await createWorkspace('Logo');
		const t = await createWorkspace('Old');
		await folder.write(`workspaces/${t.id}/workspace.json`, JSON.stringify({ ...t, trashedAt: '2026-11-01T00:00:00.000Z' }));
		api.rereadFolder();
		expect((await update(w.id, { name: 'LOGO' })).name).toBe('LOGO');
		await expect(update(w.id, { name: 'old' })).rejects.toThrow(/already exists/);
		await expect(update(w.id, { name: 'Default' })).rejects.toThrow(/already exists/);
		await expect(update(w.id, { name: ' ' })).rejects.toThrow(/Enter a name/);
		await expect(updateWorkspace('ws_ffffff', { name: 'X', description: '', rules: [] })).rejects.toThrow(/no workspace/);
	});

	it('checks the limits on the tidied details: 2,000 characters, 20 rules of up to 300 each', () => {
		expect(detailsProblem({ description: 'x'.repeat(MAX_DESCRIPTION_LENGTH), rules: Array(MAX_RULES).fill('r'.repeat(MAX_RULE_LENGTH)) })).toBeNull();
		expect(detailsProblem({ description: ` ${'x'.repeat(MAX_DESCRIPTION_LENGTH)} `, rules: [] })).toBeNull();
		expect(detailsProblem({ description: 'x'.repeat(MAX_DESCRIPTION_LENGTH + 1), rules: [] })).toBe('Shorten the description to at most 2,000 characters.');
		expect(detailsProblem({ description: '', rules: Array(MAX_RULES + 1).fill('r') })).toBe('Use at most 20 rules.');
		expect(detailsProblem({ description: '', rules: [...Array(MAX_RULES).fill('r'), '', ' '] })).toBeNull();
		expect(detailsProblem({ description: '', rules: ['ok', 'r'.repeat(MAX_RULE_LENGTH + 1)] })).toBe('Shorten rule 2 to at most 300 characters.');
	});

	it('saves the name, description and rules in one write, tidied, and changes nothing else', async () => {
		const w = await createWorkspace('Cafe');
		const saved = await updateWorkspace(w.id, { name: ' Cafe menu ', description: '  Menu art.\n\nWarm colours.  ', rules: [' White background ', '', 'No\n  text'] });
		expect(saved).toEqual({ ...w, name: 'Cafe menu', description: 'Menu art.\n\nWarm colours.', rules: ['White background', 'No text'] });
		expect(await stored(`workspaces/${w.id}/workspace.json`)).toEqual(saved);
		expect(await requireWorkspace(w.id)).toEqual(saved);
	});

	it('gives Default a description and rules, and clears them again', async () => {
		await update('default', { description: 'One-offs.', rules: ['No text'] });
		expect((await requireWorkspace('default')).rules).toEqual(['No text']);
		expect(await update('default', { description: ' ', rules: [' '] })).toEqual(DEFAULT_WORKSPACE_FILE);
		expect(await stored('workspaces/default/workspace.json')).toEqual(DEFAULT_WORKSPACE_FILE);
	});

	it('refuses details over the limits with a new name, and writes nothing', async () => {
		const before = new Map(folder.files);
		await expect(update('default', { name: 'One-offs', description: 'x'.repeat(MAX_DESCRIPTION_LENGTH + 1) })).rejects.toThrow(/at most 2,000/);
		await expect(update('default', { name: 'One-offs', rules: ['r'.repeat(MAX_RULE_LENGTH + 1)] })).rejects.toThrow(/at most 300/);
		expect(folder.files).toEqual(before);
	});
});

describe('results by workspace', () => {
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
		expect(new Map(folder.files)).toEqual(before);
	});

	it('finds a result by uid, trashed or not', async () => {
		const w = await createWorkspace('Logo');
		const l = await lib.saveOutputs([{ bytes: PNG }], meta('In logo', w.id));
		expect((await lib.findResult(l.uid))?.workspace).toBe(w.id);
		await lib.trashResult(w.id, l.id);
		expect((await lib.findResult(l.uid))?.id).toBe(l.id);
		expect(await lib.findResult(l.id)).toBeNull();
		expect(await lib.findResult('r_0000000000000000')).toBeNull();
	});
});

describe('usage by workspace', () => {
	it('filters by workspace, and the parts add up to all', async () => {
		const w = await createWorkspace('Logo');
		for (const r of [await lib.saveOutputs([{ bytes: PNG }], meta('Fox')), await lib.saveOutputs([{ bytes: PNG }], meta('In logo', w.id))]) {
			await recordUsage(usageLine({ kind: 'image', workspace: r.workspace, resultId: r.uid, title: r.title }));
		}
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
		expect((await requireWorkspace(w.id)).trashedAt).toBeNull();
		expect((await lib.listLibrary(w.id)).map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
		expect((await lib.listTrash(w.id)).map((x) => x.id)).toEqual([earlier.id]);
		expect((await stored(`workspaces/${w.id}/workspace.json`)).trashedAt).toBeNull();
		expect((await stored(a.id)).trashedWithWorkspace).toBe(false);
	});

	it('restores the workspace when one of its results is restored, and only that result', async () => {
		const { w, a } = await setUp();
		await lib.trashWorkspace(w.id);
		expect(await lib.restoreResult(w.id, a.id)).toEqual({ restoredWorkspace: 'RPG story' });
		expect((await requireWorkspace(w.id)).trashedAt).toBeNull();
		expect((await lib.listLibrary(w.id)).map((x) => x.id)).toEqual([a.id]);
		expect(await lib.listTrash(w.id)).toHaveLength(2);
	});

	it('deletes a trashed workspace forever, freeing its name and leaving files outside it alone', async () => {
		const { w, keep } = await setUp();
		await folder.write('source/RPG story/art.png', PNG);
		await expect(lib.deleteWorkspaceForever(w.id)).rejects.toThrow(/to the trash before/);
		await lib.trashWorkspace(w.id);
		expect(await lib.deleteWorkspaceForever(w.id)).toEqual({ results: 3 });
		expect((await listWorkspaces()).workspaces.map((x) => x.id)).toEqual(['default']);
		expect((await walk(folder, 'outputs')).sort()).toEqual([keep.files[0], keep.id].sort());
		expect(await folder.read('source/RPG story/art.png')).toEqual(PNG);
		expect((await createWorkspace('RPG story')).name).toBe('RPG story');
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
		expect((await requireWorkspace(w.id)).trashedAt).toBeNull();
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
		expect((await requireWorkspace(w.id)).trashedAt).toBeNull();
		const after = [...(await lib.listLibrary(w.id)), ...(await lib.listTrash(w.id))].map((x) => x.id);
		expect(after).toEqual(expect.arrayContaining([a.id, b.id]));
	});
});
