import { describe, expect, it } from 'vitest';
import { openLibrary } from '#lib/data/api.ts';
import { useFolder } from '#lib/data/context.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';
import { BACKUP_DIR, migrateLibrary } from '#lib/data/migrate.ts';
import { STEPS } from '#lib/data/migrate-steps.ts';
import { DEFAULT_WORKSPACE_FILE, resultMeta, usageLine, watchReads } from '#lib/data/test-library.ts';
import { storedRecords } from '#lib/data/records.ts';
import { listWorkspaces, requireWorkspace } from '#lib/data/workspaces.ts';
import { FORMATS } from '#lib/types.ts';

const text = (folder: ReturnType<typeof memoryFolder>, path: string) => {
	const bytes = folder.files.get(path);
	return bytes ? new TextDecoder().decode(bytes) : null;
};
const backups = (folder: ReturnType<typeof memoryFolder>) => [...folder.files.keys()].filter((k) => k.startsWith(`${BACKUP_DIR}/`));

/** Default's file and another workspace's as format 1 wrote them, before descriptions and rules, with source folders. */
const { description: _d, rules: _r, ...current } = DEFAULT_WORKSPACE_FILE;
const OLD_DEFAULT = JSON.stringify({ ...current, format: 1, sourceDir: 'source' }, null, 2);
const OLD_LOGO = JSON.stringify({ ...current, format: 1, id: 'ws_7f3a2c', name: 'Logo', sourceDir: 'source/Logo' }, null, 2);
const NEW_CAFE = JSON.stringify({ ...DEFAULT_WORKSPACE_FILE, id: 'ws_00cafe', name: 'Cafe', rules: ['No text'] }, null, 2);

function library(files: Record<string, string>) {
	const folder = memoryFolder(files);
	useFolder(folder);
	return folder;
}

describe('converting a library when it opens', () => {
	it("converts older workspace files, Default's too, copying each original into backup/<time>/", async () => {
		const folder = library({
			'workspaces/default/workspace.json': OLD_DEFAULT,
			'workspaces/ws_7f3a2c/workspace.json': OLD_LOGO,
			'workspaces/ws_00cafe/workspace.json': NEW_CAFE
		});
		const result = await openLibrary();
		expect(result.files).toBe(2);
		expect(result.backup).toMatch(/^backup\/\d{4}-\d\d-\d\dT[\d-]+Z$/);
		expect(text(folder, `${result.backup}/workspaces/default/workspace.json`)).toBe(OLD_DEFAULT);
		expect(text(folder, `${result.backup}/workspaces/ws_7f3a2c/workspace.json`)).toBe(OLD_LOGO);
		expect(backups(folder)).toHaveLength(2);

		const { workspaces, skipped } = await listWorkspaces();
		expect(skipped).toEqual([]);
		expect(workspaces.map((w) => [w.name, w.format, w.description, w.rules])).toEqual([
			['Default', FORMATS.workspace, '', []],
			['Cafe', FORMATS.workspace, '', ['No text']],
			['Logo', FORMATS.workspace, '', []]
		]);
		expect(text(folder, 'workspaces/ws_00cafe/workspace.json')).toBe(NEW_CAFE);
	});

	it('converts nothing and makes no backup folder when every file is current', async () => {
		const folder = library({ 'workspaces/default/workspace.json': OLD_DEFAULT });
		await migrateLibrary();
		const before = new Map(folder.files);
		expect(await migrateLibrary()).toEqual({ files: 0, backup: null });
		expect(folder.files).toEqual(before);
	});

	it("leaves files it can't convert as they are, so they are listed as unreadable", async () => {
		const damaged = '{ "format": 1, ';
		const newer = JSON.stringify({ ...DEFAULT_WORKSPACE_FILE, id: 'ws_000002', format: FORMATS.workspace + 1 });
		const failsCheck = JSON.stringify({ ...current, format: 1, id: 'ws_000003', name: '  ' });
		const folder = library({
			'workspaces/default/workspace.json': JSON.stringify(DEFAULT_WORKSPACE_FILE),
			'workspaces/ws_000001/workspace.json': damaged,
			'workspaces/ws_000002/workspace.json': newer,
			'workspaces/ws_000003/workspace.json': failsCheck
		});
		expect(await migrateLibrary()).toEqual({ files: 0, backup: null });
		expect(text(folder, 'workspaces/ws_000001/workspace.json')).toBe(damaged);
		expect(text(folder, 'workspaces/ws_000002/workspace.json')).toBe(newer);
		expect(text(folder, 'workspaces/ws_000003/workspace.json')).toBe(failsCheck);
		expect((await listWorkspaces()).skipped.map((s) => s.path)).toEqual([
			'workspaces/ws_000001/workspace.json',
			'workspaces/ws_000002/workspace.json',
			'workspaces/ws_000003/workspace.json'
		]);
	});

	it('converts old lines of the usage log and keeps every other line as it was', async () => {
		const old = JSON.stringify({ ...usageLine(), format: 0 });
		const lines = [old, JSON.stringify(usageLine({ title: 'Current' })), '{damaged', ''];
		const folder = library({ 'workspaces/default/workspace.json': JSON.stringify(DEFAULT_WORKSPACE_FILE), 'usage/usage.jsonl': lines.join('\n') });
		STEPS.usage[0] = (line) => ({ ...line });
		try {
			const result = await migrateLibrary();
			expect(result.files).toBe(1);
			expect(text(folder, `${result.backup}/usage/usage.jsonl`)).toBe(lines.join('\n'));
			expect(text(folder, 'usage/usage.jsonl')).toBe([JSON.stringify(usageLine()), ...lines.slice(1)].join('\n'));
		} finally {
			delete STEPS.usage[0];
		}
	});

	it("gives old usage lines the session of their image's record, read from the library before converting", async () => {
		const { session: _s, ...line } = usageLine({ kind: 'image', workspace: 'default', resultId: 'r_0123456789abcdef', title: 'Fox' });
		const gone = { ...line, resultId: 'r_ffffffffffffffff' };
		const folder = library({
			'workspaces/default/workspace.json': JSON.stringify(DEFAULT_WORKSPACE_FILE),
			'outputs/2026-11/fox-20261125-100100.json': JSON.stringify({ uid: 'r_0123456789abcdef', session: 's_0123456789ab' }),
			'usage/usage.jsonl': [JSON.stringify({ ...line, format: 1 }), JSON.stringify({ ...gone, format: 1 }), ''].join('\n')
		});
		await migrateLibrary();
		const after = text(folder, 'usage/usage.jsonl')!.split('\n').filter(Boolean).map((l) => JSON.parse(l));
		expect(after.map((l) => [l.format, l.session])).toEqual([
			[FORMATS.usage, 's_0123456789ab'],
			[FORMATS.usage, null]
		]);
	});

	/** A record's file as the app writes it, in `format`. */
	const record = (uid: string, format: number) =>
		JSON.stringify({ ...resultMeta('Fox'), format, uid, createdAt: '2026-11-25T10:01:00.000Z', files: ['outputs/2026-11/fox.png'], sha256: ['0'.repeat(64)] });

	it('converts an older record next to a current one, and the app then lists both', async () => {
		const folder = library({
			'workspaces/default/workspace.json': JSON.stringify(DEFAULT_WORKSPACE_FILE),
			'outputs/2026-11/new.json': record('r_0123456789abcdef', FORMATS.record),
			'outputs/2026-11/old.json': record('r_00000000000000aa', FORMATS.record - 1)
		});
		expect((await migrateLibrary()).files).toBe(1);
		expect(backups(folder).map((k) => k.split('/').at(-1))).toEqual(['old.json']);
		expect((await storedRecords()).map((r) => [r.path, r.record.format]).sort()).toEqual([
			['outputs/2026-11/new.json', FORMATS.record],
			['outputs/2026-11/old.json', FORMATS.record]
		]);
	});

	it('reads each current record once, for the app and the check together', async () => {
		const folder = library({
			'workspaces/default/workspace.json': JSON.stringify(DEFAULT_WORKSPACE_FILE),
			'outputs/2026-11/new.json': record('r_0123456789abcdef', FORMATS.record),
			'usage/usage.jsonl': `${JSON.stringify(usageLine())}\n`
		});
		const { reads } = watchReads(folder);
		await openLibrary();
		expect(await storedRecords()).toHaveLength(1);
		expect(reads.filter((p) => p.startsWith('outputs/'))).toEqual(['outputs/2026-11/new.json']);
	});

	it('gives an empty folder its Default file in the current format, with nothing converted', async () => {
		library({});
		expect(await openLibrary()).toEqual({ files: 0, backup: null, defaultRecreated: false });
		expect((await requireWorkspace('default')).format).toBe(FORMATS.workspace);
	});
});
