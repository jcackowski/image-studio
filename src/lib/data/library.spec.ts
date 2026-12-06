import { beforeEach, describe, expect, it, vi } from 'vitest';
import { segments, serial, walk } from '#lib/data/folder.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';
import * as api from '#lib/data/api.ts';
import { sha256Hex } from '#lib/data/hash.ts';
import * as lib from '#lib/data/library.ts';
import { createSession, renameSession } from '#lib/data/sessions.ts';
import { memoryLibrary, resultMeta, usageLine } from '#lib/data/test-library.ts';
import { readUsage, recordUsage } from '#lib/data/usage.ts';
import { FORMATS } from '#lib/types.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9]);

let folder: ReturnType<typeof memoryFolder>;
beforeEach(() => {
	folder = memoryLibrary();
});

const meta = (title: string) => resultMeta(title);
const SHA = 'a'.repeat(64);
const stored = async (path: string) => JSON.parse(new TextDecoder().decode((await folder.read(path))!));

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
	it('writes a reference image again when its file was left empty, and only then', async () => {
		const path = `refs/${await sha256Hex(PNG)}.png`;
		await folder.write(path, new Uint8Array());
		const write = vi.spyOn(folder, 'write');
		await lib.saveRef(PNG);
		expect(await folder.read(path)).toEqual(PNG);
		await lib.saveRef(PNG);
		expect(write).toHaveBeenCalledTimes(1);
		write.mockRestore();
	});
	it('refuses files that are not images', async () => {
		await expect(lib.saveRef(new Uint8Array([1, 2, 3]))).rejects.toThrow(/Not a PNG/);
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
		expect(await stored(a.id)).toMatchObject({ uid: a.uid, sha256: a.sha256 });
	});

	it('stores the whole record with its format, but not its id, which is where the file is', async () => {
		const keep = [{ aspect: 'style' as const, from: { kind: 'recipe' as const, id: 'rc_0123456789ab' } }];
		const recipes = [{ id: 'rc_0123456789ab', version: 2 }];
		const s = await lib.saveOutputs([{ bytes: PNG }], resultMeta('Fox', { keep, recipes }));
		const { id, ...rest } = s;
		expect(await stored(id)).toEqual(rest);
		expect(rest).toMatchObject({ format: FORMATS.record, marked: null, shot: 'sh_000000000001', keep, recipes, trashedAt: null, trashedWithWorkspace: false, trashedWithSession: false });
		expect((await lib.listAllResults())[0]).toEqual(s);
	});

	it('adds an image from a file as a free result that starts its own shot', async () => {
		const input = { name: 'red_fox-photo.png', settings: { aspect_ratio: '4:3' }, workspace: 'default', session: 's_0123456789ab' };
		const s = await lib.importImage(PNG, input);
		expect(s).toMatchObject({
			title: 'red fox photo',
			imported: { name: 'red_fox-photo.png' },
			parentId: null,
			prompt: '',
			model: '',
			settings: { aspect_ratio: '4:3' },
			costUsd: 0,
			marked: null,
			session: 's_0123456789ab'
		});
		expect(s.shot).toMatch(/^sh_[a-f0-9]{12}$/);
		expect(s.files).toEqual([s.id.replace('.json', '.png')]);
		expect(await folder.read(s.files[0])).toEqual(PNG);
		const { id, ...rest } = s;
		expect(await stored(id)).toEqual(rest);
		expect(await readUsage()).toEqual([]);
	});

	it("refuses a file that isn't an image, and writes nothing", async () => {
		const input = { name: 'notes.txt', settings: {}, workspace: 'default', session: 's_0123456789ab' };
		await expect(lib.importImage(new TextEncoder().encode('hello'), input)).rejects.toThrow("notes.txt isn't a PNG, JPEG, WebP or GIF image.");
		expect(await walk(folder, 'outputs')).toEqual([]);
	});

	it('refuses to save a record that fails its check, and writes nothing', async () => {
		await expect(lib.saveOutputs([{ bytes: PNG }], resultMeta('Fox', { shot: 'shot-1' }))).rejects.toThrow(/"shot" is not a valid id/);
		await expect(lib.saveOutputs([{ bytes: PNG }], resultMeta('Fox', { session: '' }))).rejects.toThrow(/"session"/);
		expect(await walk(folder, 'outputs')).toEqual([]);
	});

	it('reports a missing, empty or altered image as damaged', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		const [file, sha] = [s.files[0], s.sha256[0]];
		expect((await lib.readImage(file, sha)).size).toBe(PNG.length);
		await folder.write(file, JPG);
		await expect(lib.readImage(file, sha)).rejects.toBeInstanceOf(lib.DamagedImageError);
		// Without a checksum (as for a reference image) only the bytes being there is checked.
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
		expect(back).toEqual([s]);
		expect(await stored(s.id)).toMatchObject({ trashedAt: null });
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

	it("saves the model's own image beside a pasted result, and deletes it with the result", async () => {
		const areas = [[[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]] as [number, number][]];
		const crops = [{ areas: [0], box: { x: 0, y: 0, w: 0.5, h: 0.5 }, model: 'm', settings: {}, costUsd: 0.04 }];
		const s = await lib.saveOutputs([{ bytes: PNG }], resultMeta('Fox', { marked: { areas, notes: ['Make it red'], note: '', kept: 'areas', crops } }), [{ bytes: JPG }]);
		const raw = s.id.replace('.json', '-model.jpg');
		expect(s.marked).toEqual({ areas, notes: ['Make it red'], note: '', kept: 'areas', crops, raw: [raw], rawSha256: [await sha256Hex(JPG)] });
		expect(await folder.read(raw)).toEqual(JPG);
		expect(await stored(s.id)).toMatchObject({ marked: s.marked });
		await lib.trashResult('default', s.id);
		expect(await lib.trashSummary('default')).toEqual({ results: 1, files: 3, bytes: PNG.length + JPG.length + (await folder.size(s.id))! });
		await lib.deleteForever('default', s.id);
		expect(await walk(folder, 'outputs')).toEqual([]);
	});

	it('empties a trash with pasted results, the answer for each crop too', async () => {
		const areas = [[[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]], [[0.8, 0.8], [0.9, 0.8], [0.9, 0.9]]] as [number, number][][];
		const crops = [{ areas: [0], box: { x: 0, y: 0, w: 0.5, h: 0.5 }, model: 'm', settings: {}, costUsd: 0.04 }, { ...{ areas: [0], box: { x: 0, y: 0, w: 0.5, h: 0.5 }, model: 'm', settings: {}, costUsd: 0.04 }, areas: [1] }];
		const s = await lib.saveOutputs([{ bytes: PNG }], resultMeta('Fox', { marked: { areas, notes: ['a', 'b'], note: '', kept: 'areas', crops } }), [{ bytes: JPG }, { bytes: JPG }]);
		expect(s.files).toEqual([s.id.replace('.json', '.png')]);
		expect(s.marked?.raw).toEqual([s.id.replace('.json', '-1-model.jpg'), s.id.replace('.json', '-2-model.jpg')]);
		await lib.trashResult('default', s.id);
		expect(await lib.emptyTrash('default')).toEqual({ results: 1, files: 4 });
		expect(await walk(folder, 'outputs')).toEqual([]);
	});

	it("keeps no raw image when the model's whole image was used, and refuses raw images without marked areas", async () => {
		const areas = [[[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]] as [number, number][]];
		const crops = [{ ...{ areas: [0], box: { x: 0, y: 0, w: 0.5, h: 0.5 }, model: 'm', settings: {}, costUsd: 0.04 }, box: { x: 0, y: 0, w: 1, h: 1 } }];
		const s = await lib.saveOutputs([{ bytes: PNG }], resultMeta('Fox', { marked: { areas, notes: ['Make it red'], note: '', kept: 'whole', crops } }));
		expect(s.marked).toEqual({ areas, notes: ['Make it red'], note: '', kept: 'whole', crops, raw: [], rawSha256: [] });
		await expect(lib.saveOutputs([{ bytes: PNG }], resultMeta('Fox'), [{ bytes: JPG }])).rejects.toThrow(/only be kept for marked changes/);
		await expect(lib.saveOutputs([{ bytes: PNG }], resultMeta('Fox', { marked: { areas, notes: ['Make it red'], note: '', kept: 'areas', crops } }))).rejects.toThrow(/one image per crop/);
		expect((await walk(folder, 'outputs')).filter((f) => f.endsWith('.png'))).toEqual(s.files);
	});

	it('deletes forever even when an image is already missing', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		await lib.trashResult('default', s.id);
		await folder.remove(s.files[0]);
		await lib.deleteForever('default', s.id);
		expect(await walk(folder, 'outputs')).toEqual([]);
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

	it('skips a damaged record, one missing a field, and one made by another version of the app', async () => {
		const good = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		const { id: _id, ...record } = good;
		const { shot: _shot, ...noShot } = record;
		await folder.write('outputs/2026-11/bad.json', '{not json');
		await folder.write('outputs/2026-11/no-shot.json', JSON.stringify({ ...noShot, uid: 'r_0000000000000001' }));
		await folder.write('outputs/2026-11/newer.json', JSON.stringify({ ...record, uid: 'r_0000000000000002', format: FORMATS.record + 1 }));
		api.rereadFolder();
		expect((await lib.listAllResults()).map((r) => r.id)).toEqual([good.id]);
	});
});

describe('usage log', () => {
	it('starts on the first call and keeps every checked line', async () => {
		expect(await readUsage()).toEqual([]);
		await recordUsage(usageLine());
		await recordUsage(usageLine({ kind: 'image', workspace: 'default', resultId: 'r_0123456789abcdef', title: 'Fox' }));
		expect((await readUsage()).map((e) => e.kind)).toEqual(['cleanup', 'image']);
		expect(await folder.read('usage/usage.jsonl')).not.toBeNull();
	});

	it("doesn't log a line that fails its check", async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		await recordUsage(usageLine({ resultId: 'outputs/2026-11/fox.json' }));
		expect(await readUsage()).toEqual([]);
		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	});

	it('skips damaged lines and lines made by another version of the app', async () => {
		const good = usageLine();
		await folder.write('usage/usage.jsonl', [JSON.stringify(good), '{not json', JSON.stringify({ ...good, format: FORMATS.usage + 1 }), JSON.stringify({ ...good, workspace: undefined }), ''].join('\n'));
		expect(await readUsage()).toEqual([good]);
	});
});

describe('thumbnails', () => {
	it('are keyed by checksum', () => {
		expect(lib.thumbPath('abc123')).toBe('cache/thumbs/abc123.webp');
	});

	it('are stored and read back, and a missing one reads as null', async () => {
		const s = await lib.saveOutputs([{ bytes: PNG }], meta('Fox'));
		expect(await lib.readThumb(s.files[0], s.sha256[0])).toBeNull();
		await lib.writeThumb(s.files[0], s.sha256[0], JPG);
		expect((await lib.readThumb(s.files[0], s.sha256[0]))?.size).toBe(JPG.length);
		await expect(lib.readThumb('cache/x.png', SHA)).rejects.toThrow();
	});

	it('are removed when a result is deleted forever, or the trash is emptied', async () => {
		const a = await lib.saveOutputs([{ bytes: PNG }], meta('A'));
		const b = await lib.saveOutputs([{ bytes: JPG }], meta('B'));
		await lib.writeThumb(a.files[0], a.sha256[0], JPG);
		await lib.writeThumb(b.files[0], b.sha256[0], JPG);
		await lib.trashResult('default', a.id);
		await lib.trashResult('default', b.id);
		expect(await walk(folder, 'cache/thumbs')).toHaveLength(2);
		await lib.deleteForever('default', a.id);
		expect(await walk(folder, 'cache/thumbs')).toEqual([lib.thumbPath(b.sha256[0])]);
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
		await renameSession('default', s.id, 'Changed');
		await lib.writeThumb('outputs/2026-11/x.png', SHA, PNG);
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
