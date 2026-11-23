import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputSidecar } from '../types';
import { useFolder } from './context';
import { segments, serial, walk } from './folder';
import { memoryFolder } from './folder-memory';
import * as api from './api';
import { sha256Hex } from './hash';
import * as lib from './library';
import { readUsage, recordUsage } from './usage';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9]);

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryFolder();
	useFolder(folder);
});

const meta = (title: string): Omit<OutputSidecar, 'id' | 'files' | 'createdAt'> => ({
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

describe('folder paths', () => {
	it.each(['../x', 'a/../b', 'a//b', './a', 'a\\b', '/a'])('rejects %s', (p) => {
		expect(() => segments(p)).toThrow();
	});
	it('accepts nested relative paths', () => {
		expect(segments('outputs/2026-11/a.png')).toEqual(['outputs', '2026-11', 'a.png']);
	});
});

describe('serial', () => {
	it('runs tasks one at a time in order, and a failure does not block the next', async () => {
		const run = serial();
		const log: string[] = [];
		const slow = run(async () => {
			await new Promise((r) => setTimeout(r, 10));
			log.push('a');
		});
		const failing = run(async () => {
			log.push('b');
			throw new Error('x');
		});
		const after = run(async () => log.push('c'));
		await Promise.allSettled([slow, failing, after]);
		expect(log).toEqual(['a', 'b', 'c']);
	});
});

describe('references', () => {
	it('stores by sha256 with the sniffed extension, once', async () => {
		const a = await lib.saveRef(PNG);
		const b = await lib.saveRef(PNG);
		expect(a).toEqual(b);
		expect(a.path).toMatch(/^refs\/[a-f0-9]{64}\.png$/);
		expect(await lib.refInfo(a.id)).toEqual(a);
		expect(await lib.refDataUrl(a.id)).toBe(`data:image/png;base64,${lib.bytesToBase64(PNG)}`);
	});
	it('refuses files that are not images', async () => {
		await expect(lib.saveRef(new Uint8Array([1, 2, 3]))).rejects.toThrow(/Not a PNG/);
	});
	it('imports from source/ only by a listed name', async () => {
		await folder.write('source/b.jpg', JPG);
		await folder.write('source/notes.txt', 'x');
		expect(await lib.listSource()).toEqual(['b.jpg']);
		expect((await lib.importSource('b.jpg')).ext).toBe('jpg');
		await expect(lib.importSource('../refs/x.png')).rejects.toThrow();
	});
});

describe('base64', () => {
	it('round-trips bytes', () => {
		const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
		expect(lib.base64ToBytes(lib.bytesToBase64(bytes))).toEqual(bytes);
	});
});

describe('results, trash and restore', () => {
	it('saves images and a record, and lists it', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Red fox'));
		expect(s.id).toMatch(/^outputs\/\d{4}-\d{2}\/red-fox-\d{8}-\d{6}\.json$/);
		expect(s.files).toEqual([s.id.replace('.json', '.png')]);
		expect((await lib.listLibrary()).map((x) => x.id)).toEqual([s.id]);
	});

	it('gives a new record a uid and one sha256 per image', async () => {
		const a = await lib.saveOutputs([{ bytes: PNG }, { bytes: JPG }], meta('Fox'));
		const b = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		expect(a.uid).toMatch(/^r_[a-f0-9]{16}$/);
		expect(b.uid).not.toBe(a.uid);
		expect(a.sha256).toEqual([await sha256Hex(PNG), await sha256Hex(JPG)]);
		const saved = JSON.parse(new TextDecoder().decode((await folder.read(a.id))!));
		expect(saved).toMatchObject({ uid: a.uid, sha256: a.sha256 });
	});

	it('reports a missing, empty or altered image as damaged', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		const [file, sha] = [s.files[0], s.sha256![0]];
		expect((await lib.readImage(file, sha)).size).toBe(PNG.length);
		await folder.write(file, JPG);
		await expect(lib.readImage(file, sha)).rejects.toBeInstanceOf(lib.DamagedImageError);
		// Without a checksum (an older record) only the bytes being there is checked.
		expect((await lib.readImage(file)).size).toBe(JPG.length);
		await folder.write(file, new Uint8Array());
		await expect(lib.readImage(file)).rejects.toBeInstanceOf(lib.DamagedImageError);
		await folder.remove(file);
		await expect(lib.readImage(file, sha)).rejects.toBeInstanceOf(lib.DamagedImageError);
		await expect(lib.readImage('cache/x.png')).rejects.not.toBeInstanceOf(lib.DamagedImageError);
	});

	it('links series across older (path) and newer (uid) records', async () => {
		// An older record: no uid, linked by its path.
		const old: Partial<OutputSidecar> = { ...meta('Old'), createdAt: '2026-11-01T10:00:00.000Z', files: [] };
		await folder.write('outputs/2026-11/old.json', JSON.stringify(old));
		const child = await lib.saveOutputs([{ bytes: PNG }], { ...meta('Child'), parentId: 'outputs/2026-11/old.json' });
		const grandchild = await lib.saveOutputs([{ bytes: PNG }], { ...meta('Grandchild'), parentId: child.uid! });
		const { items } = await api.library();
		const byTitle = Object.fromEntries(items.map((i) => [i.title, i]));
		expect(byTitle.Old).toMatchObject({ rootId: 'outputs/2026-11/old.json', seq: 1, seriesSize: 3 });
		expect(byTitle.Child).toMatchObject({ rootId: 'outputs/2026-11/old.json', seq: 2, parentSeq: 1 });
		expect(byTitle.Grandchild).toMatchObject({ rootId: 'outputs/2026-11/old.json', seq: 3, parentSeq: 2, seriesCost: 0.12 });
		expect(grandchild.parentId).toBe(child.uid);
	});

	it('gives a clash in the same second a -2 suffix', async () => {
		vi.useFakeTimers({ now: new Date(2026, 10, 23, 12, 0, 0), toFake: ['Date'] });
		try {
			const a = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
			const b = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
			expect(a.id).toBe('outputs/2026-11/fox-20261123-120000.json');
			expect(b.id).toBe('outputs/2026-11/fox-20261123-120000-2.json');
		} finally {
			vi.useRealTimers();
		}
	});

	it('moves a result to the trash and back', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.trashResult(s.id);
		expect(await lib.listLibrary()).toEqual([]);
		const trashed = await lib.listTrash();
		expect(trashed.map((t) => t.id)).toEqual([s.id]);
		expect(trashed[0].trashedAt).toBeTruthy();
		expect(await folder.read(`trash/${s.files[0]}`)).toEqual(PNG);
		expect(await folder.read(s.files[0])).toBeNull();
		expect(await lib.trashSummary()).toMatchObject({ results: 1, files: 2 });

		await lib.restoreResult(s.id);
		const back = await lib.listLibrary();
		expect(back.map((x) => x.id)).toEqual([s.id]);
		expect(back[0].trashedAt).toBeUndefined();
		expect(await walk(folder, 'trash')).toEqual([]);
	});

	it('refuses to restore over a file already in the Library', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.trashResult(s.id);
		await folder.write(s.files[0], JPG);
		await expect(lib.restoreResult(s.id)).rejects.toThrow(/already exists/);
		expect(await lib.listTrash()).toHaveLength(1);
	});

	it('deletes one trashed result forever, or empties the trash', async () => {
		const a = await lib.saveOutputs([{ bytes: PNG }], meta('A'));
		const b = await lib.saveOutputs([{ bytes: PNG }], meta('B'));
		await lib.trashResult(a.id);
		await lib.trashResult(b.id);
		await lib.deleteForever(a.id);
		expect((await lib.listTrash()).map((t) => t.id)).toEqual([b.id]);
		expect(await lib.emptyTrash()).toEqual({ results: 1, files: 2 });
		expect(await walk(folder, 'trash')).toEqual([]);
	});

	it('rejects ids and paths outside the library areas', async () => {
		await expect(lib.trashResult('refs/x.json')).rejects.toThrow(/Not a result id/);
		await expect(lib.importOutput('refs/x.png')).rejects.toThrow();
		expect(lib.isServable('outputs/2026-11/a.png')).toBe(true);
		expect(lib.isServable('usage/usage.jsonl')).toBe(false);
		expect(lib.isServable('outputs/../usage/a.png')).toBe(false);
		await expect(lib.readImage('cache/x.png')).rejects.toThrow();
	});

	it('removes what a failed save created, and leaves other files alone', async () => {
		await folder.write('outputs/2026-11/keep.png', PNG);
		const realWrite = folder.write;
		let writes = 0;
		folder.write = async (path, data) => {
			// The second image is created empty and then fails, as Chrome's close() did.
			if (++writes === 2) {
				await realWrite(path, new Uint8Array());
				throw new Error('The state had changed since it was read from disk.');
			}
			return realWrite(path, data);
		};
		await expect(lib.saveOutputs([{ bytes: PNG }, { bytes: PNG }], meta('Fox'))).rejects.toThrow(/state had changed/);
		folder.write = realWrite;
		expect(await walk(folder, 'outputs')).toEqual(['outputs/2026-11/keep.png']);
	});

	it('skips a damaged record', async () => {
		await folder.write('outputs/2026-11/bad.json', '{not json');
		expect(await lib.listLibrary()).toEqual([]);
	});
});

describe('usage log', () => {
	it('is filled in from existing results on first use, then appended to', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await recordUsage({ at: '2026-11-23T00:00:00.000Z', kind: 'cleanup', model: 'free', costUsd: 0, tokens: 10 });
		const entries = await readUsage();
		expect(entries.map((e) => e.kind)).toEqual(['image', 'cleanup']);
		expect(entries[0]).toMatchObject({ resultId: s.uid, costUsd: 0.04, title: 'Fox' });
	});
});
