import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputSidecar } from '#lib/types.ts';
import { useFolder } from '#lib/data/context.ts';
import { segments, serial, walk } from '#lib/data/folder.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';
import * as api from '#lib/data/api.ts';
import { sha256Hex } from '#lib/data/hash.ts';
import * as lib from '#lib/data/library.ts';
import { createSession, updateSession } from '#lib/data/sessions.ts';
import { readUsage, recordUsage } from '#lib/data/usage.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9]);

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryFolder();
	useFolder(folder);
});

const meta = (title: string, workspace = 'default'): lib.ResultMeta => ({
	workspace,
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
		expect(await lib.listSource('default')).toEqual({ dir: 'source', files: [{ name: 'b.jpg', path: 'source/b.jpg' }] });
		expect((await lib.importSource('default', 'b.jpg')).ext).toBe('jpg');
		await expect(lib.importSource('default', '../refs/x.png')).rejects.toThrow();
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
		expect((await lib.listLibrary('default')).map((x) => x.id)).toEqual([s.id]);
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

	it('trashes and restores by writing only the record', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		const before = await walk(folder, '');
		const writes: string[] = [];
		const realWrite = folder.write;
		folder.write = async (path, data) => {
			writes.push(path);
			return realWrite(path, data);
		};
		await lib.trashResult('default', s.id);
		expect(writes).toEqual([s.id]);
		expect(await lib.listLibrary('default')).toEqual([]);
		const trashed = await lib.listTrash('default');
		expect(trashed.map((t) => [t.id, t.files])).toEqual([[s.id, s.files]]);
		expect(trashed[0].trashedAt).toBeTruthy();
		expect(await walk(folder, '')).toEqual(before);
		expect(await lib.trashSummary('default')).toEqual({ results: 1, files: 2, bytes: PNG.length + (await folder.size(s.id))! });

		await lib.restoreResult('default', s.id);
		folder.write = realWrite;
		expect(writes).toEqual([s.id, s.id]);
		const back = await lib.listLibrary('default');
		expect(back).toEqual([{ ...s, parentId: null }]);
		expect(back[0].trashedAt).toBeUndefined();
		expect(await lib.listTrash('default')).toEqual([]);
	});

	it('refuses to restore or delete forever a result that is not in the trash', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await expect(lib.restoreResult('default', s.id)).rejects.toThrow(/no longer in the trash/);
		await expect(lib.deleteForever('default', s.id)).rejects.toThrow(/no longer in the trash/);
		expect(await lib.listLibrary('default')).toHaveLength(1);
	});

	it('deletes one trashed result forever, or empties the trash', async () => {
		const a = await lib.saveOutputs([{ bytes: PNG }], meta('A'));
		const b = await lib.saveOutputs([{ bytes: PNG }], meta('B'));
		const keep = await lib.saveOutputs([{ bytes: PNG }], meta('Keep'));
		await lib.trashResult('default', a.id);
		await lib.trashResult('default', b.id);
		await lib.deleteForever('default', a.id);
		expect(await folder.read(a.files[0])).toBeNull();
		expect(await folder.read(a.id)).toBeNull();
		expect((await lib.listTrash('default')).map((t) => t.id)).toEqual([b.id]);
		expect(await lib.emptyTrash('default')).toEqual({ results: 1, files: 2 });
		expect((await walk(folder, 'outputs')).sort()).toEqual([keep.files[0], keep.id].sort());
	});

	it('deletes forever even when an image is already missing', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.trashResult('default', s.id);
		await folder.remove(s.files[0]);
		await lib.deleteForever('default', s.id);
		expect(await walk(folder, 'outputs')).toEqual([]);
	});

	describe('moving results out of the old trash/ folder', () => {
		const oldTrash = async (name: string, extra: Partial<OutputSidecar> = {}) => {
			const id = `outputs/2026-11/${name}.json`;
			const record = { ...meta(name), id, createdAt: `2026-10-31T00:00:00.000Z`, prompt: `prompt ${name}`, files: [`outputs/2026-11/${name}.png`], ...extra };
			await folder.write(`trash/${id}`, JSON.stringify(record));
			await folder.write(`trash/outputs/2026-11/${name}.png`, PNG);
			return id;
		};

		it('moves each one to outputs/ as a trashed result and removes trash/', async () => {
			await oldTrash('old', { trashedAt: '2026-11-01T00:00:00.000Z' });
			await oldTrash('undated');
			expect(await lib.migrateOldTrash()).toBe(2);
			expect(await walk(folder, 'trash')).toEqual([]);
			expect(folder.files.has('trash')).toBe(false);
			const trash = await lib.listTrash('default');
			expect(trash.map((t) => [t.id, t.files]).sort()).toEqual([
				['outputs/2026-11/old.json', ['outputs/2026-11/old.png']],
				['outputs/2026-11/undated.json', ['outputs/2026-11/undated.png']]
			]);
			expect(trash.find((t) => t.title === 'old')!.trashedAt).toBe('2026-11-01T00:00:00.000Z');
			expect(trash.find((t) => t.title === 'undated')!.trashedAt).toEqual(expect.any(String));
			expect(await folder.read('outputs/2026-11/old.png')).toEqual(PNG);
			expect(await lib.listLibrary('default')).toEqual([]);
		});

		it('renames one whose name is already taken in outputs/', async () => {
			await oldTrash('fox');
			await folder.write('outputs/2026-11/fox.json', JSON.stringify({ ...meta('other'), createdAt: '2026-11-02T00:00:00.000Z', files: ['outputs/2026-11/fox.png'] }));
			await folder.write('outputs/2026-11/fox.png', JPG);
			expect(await lib.migrateOldTrash()).toBe(1);
			const [moved] = await lib.listTrash('default');
			expect([moved.id, moved.files]).toEqual(['outputs/2026-11/fox-2.json', ['outputs/2026-11/fox-2.png']]);
			expect(await folder.read('outputs/2026-11/fox-2.png')).toEqual(PNG);
			expect(await folder.read('outputs/2026-11/fox.png')).toEqual(JPG);
		});

		it('finishes a run that stopped after writing the record, without a duplicate', async () => {
			await oldTrash('fox');
			// As if an earlier run copied the image and wrote the record, then stopped.
			await folder.write('outputs/2026-11/fox.png', PNG);
			await folder.write('outputs/2026-11/fox.json', (await folder.read('trash/outputs/2026-11/fox.json'))!);
			expect(await lib.migrateOldTrash()).toBe(0);
			expect(await walk(folder, 'trash')).toEqual([]);
			expect((await walk(folder, 'outputs')).sort()).toEqual(['outputs/2026-11/fox.json', 'outputs/2026-11/fox.png']);
		});

		it('does nothing a second time, or when there is no trash/ folder', async () => {
			expect(await lib.migrateOldTrash()).toBe(0);
			await oldTrash('fox');
			await lib.migrateOldTrash();
			const before = await walk(folder, '');
			expect(await lib.migrateOldTrash()).toBe(0);
			expect(await walk(folder, '')).toEqual(before);
		});

		it('leaves a record it cannot read where it is', async () => {
			await folder.write('trash/outputs/2026-11/broken.json', '{not json');
			expect(await lib.migrateOldTrash()).toBe(0);
			expect(await walk(folder, 'trash')).toEqual(['trash/outputs/2026-11/broken.json']);
		});
	});

	it('rejects ids and paths outside the library areas', async () => {
		await expect(lib.trashResult('default', 'refs/x.json')).rejects.toThrow(/Not a result id/);
		await expect(lib.importOutput('default', 'refs/x.png')).rejects.toThrow();
		expect(lib.isServable('outputs/2026-11/a.png')).toBe(true);
		expect(lib.isServable('usage/usage.jsonl')).toBe(false);
		expect(lib.isServable('trash/outputs/2026-11/a.png')).toBe(false);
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
		expect(await lib.listLibrary('default')).toEqual([]);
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

describe('thumbnails', () => {
	it('are keyed by checksum, or by path for an older image without one', () => {
		expect(lib.thumbPath('outputs/2026-11/a.png', 'abc123')).toBe('cache/thumbs/abc123.webp');
		expect(lib.thumbPath('outputs/2026-11/a.png')).toBe('cache/thumbs/by-path/outputs~2026-11~a.png.webp');
	});

	it('are stored and read back, and a missing one reads as null', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		expect(await lib.readThumb(s.files[0], s.sha256![0])).toBeNull();
		await lib.writeThumb(s.files[0], s.sha256![0], JPG);
		expect((await lib.readThumb(s.files[0], s.sha256![0]))?.size).toBe(JPG.length);
		await expect(lib.readThumb('cache/x.png')).rejects.toThrow();
	});

	it('are removed when a result is deleted forever, with or without a checksum', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('New'));
		await lib.writeThumb(s.files[0], s.sha256![0], JPG);
		await lib.trashResult('default', s.id);
		// An older record with no checksum: its thumbnail is keyed by path.
		const id = 'outputs/2026-11/old.json';
		await folder.write(id, JSON.stringify({ ...meta('old'), createdAt: '2026-10-31T00:00:00.000Z', files: ['outputs/2026-11/old.png'], trashedAt: '2026-11-01T00:00:00.000Z' }));
		await folder.write('outputs/2026-11/old.png', PNG);
		await lib.writeThumb('outputs/2026-11/old.png', undefined, JPG);
		expect(await walk(folder, 'cache/thumbs')).toHaveLength(2);
		await lib.deleteForever('default', s.id);
		expect(await walk(folder, 'cache/thumbs')).toEqual(['cache/thumbs/by-path/outputs~2026-11~old.png.webp']);
		await lib.emptyTrash('default');
		expect(await walk(folder, 'cache/thumbs')).toEqual([]);
	});
});

describe('record cache', () => {
	it('sees results saved through the app straight away', async () => {
		expect(await lib.listLibrary('default')).toHaveLength(0);
		await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		expect((await lib.listLibrary('default')).map((r) => r.title)).toEqual(['Fox']);
		const [r] = await lib.listLibrary('default');
		await lib.trashResult('default', r.id);
		expect(await lib.listLibrary('default')).toHaveLength(0);
	});

	it('sees edits made outside the app only once told the folder changed', async () => {
		const saved = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		expect(await lib.listLibrary('default')).toHaveLength(1);
		// An edit in Explorer: straight to the folder, not through the app.
		await folder.write(saved.id, JSON.stringify({ ...saved, title: 'Renamed outside' }));
		expect((await lib.listLibrary('default'))[0].title).toBe('Fox');
		api.rereadFolder();
		expect((await lib.listLibrary('default'))[0].title).toBe('Renamed outside');
	});

	it("doesn't let a caller change the cached records", async () => {
		await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		const [first] = await lib.listAllResults();
		expect(() => first.files.push('outputs/x.png')).toThrow(TypeError);
		expect((await lib.listAllResults())[0].files).toHaveLength(1);
	});

	it('reads each record once, however many sessions and caches are written', async () => {
		await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.saveOutputs([{ bytes: PNG }], meta('Owl'));
		api.rereadFolder();
		await lib.listAllResults();
		const reads: string[] = [];
		const realRead = folder.read;
		folder.read = async (path) => {
			reads.push(path);
			return realRead(path);
		};
		const s = await createSession('default');
		await updateSession('default', s.id, { title: 'Changed' });
		await lib.writeThumb('outputs/2026-11/x.png', undefined, PNG);
		await lib.listAllResults();
		expect(reads.filter((p) => p.startsWith('outputs/'))).toEqual([]);
		folder.read = realRead;
	});

	it('follows the app’s own record changes without reading them again', async () => {
		const saved = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.listAllResults();
		const reads: string[] = [];
		const realRead = folder.read;
		folder.read = async (path) => {
			reads.push(path);
			return realRead(path);
		};
		await lib.trashResult('default', saved.id);
		expect((await lib.listAllResults())[0].trashedAt).toBeTruthy();
		await lib.deleteForever('default', saved.id);
		expect(await lib.listAllResults()).toEqual([]);
		// trashResult and deleteForever read the record they change; the list is never re-read.
		expect(reads.filter((p) => p.startsWith('outputs/') && p !== saved.id)).toEqual([]);
		folder.read = realRead;
	});

	it('re-reads only the records that changed outside the app', async () => {
		const fox = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		const owl = await lib.saveOutputs([{ bytes: PNG }], meta('Owl'));
		api.rereadFolder();
		await lib.listAllResults();
		await folder.write(owl.id, JSON.stringify({ ...owl, title: 'Owl, renamed outside' }));
		const added = `${fox.id.slice(0, fox.id.lastIndexOf('/'))}/added-outside.json`;
		await folder.write(added, JSON.stringify({ ...fox, uid: 'r_0000000000000001', title: 'Added outside' }));
		const reads: string[] = [];
		const realRead = folder.read;
		folder.read = async (path) => {
			reads.push(path);
			return realRead(path);
		};
		api.rereadFolder();
		const titles = (await lib.listAllResults()).map((r) => r.title).sort();
		expect(titles).toEqual(['Added outside', 'Fox', 'Owl, renamed outside']);
		expect(reads.sort()).toEqual([added, owl.id].sort());
		folder.read = realRead;
	});

	it('drops records deleted outside the app on the next re-read', async () => {
		const fox = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.listAllResults();
		await folder.remove(fox.id);
		api.rereadFolder();
		expect(await lib.listAllResults()).toEqual([]);
	});

	it('reads a record again when a change to it failed partway', async () => {
		const fox = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.listAllResults();
		const realWrite = folder.write;
		folder.write = async (path, data) => {
			if (path === fox.id) {
				await realWrite(path, '{"half": ');
				throw new Error('disk full');
			}
			return realWrite(path, data);
		};
		await expect(lib.trashResult('default', fox.id)).rejects.toThrow('disk full');
		folder.write = realWrite;
		// The half-written record is damaged on disk, so it is left out, as on any read.
		expect(await lib.listAllResults()).toEqual([]);
	});
});
