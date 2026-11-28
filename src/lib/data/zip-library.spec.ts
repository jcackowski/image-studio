import { describe, expect, it } from 'vitest';
import { BlobReader, BlobWriter, TextReader, Uint8ArrayReader, ZipReader, ZipWriter } from '@zip.js/zip.js/index-native.js';
import { backupPaths, checkBackup, NOT_A_LIBRARY, NOT_A_ZIP, restoreInto, writeBackup } from '#lib/data/zip-library.ts';
import { memoryFolder } from '#lib/data/folder-memory.ts';

/** A stream that keeps what is written to it, and whether it was closed or aborted. */
function collector() {
	const chunks: Uint8Array[] = [];
	let state: 'open' | 'closed' | 'aborted' = 'open';
	const stream = new WritableStream<Uint8Array>({
		write: (c) => void chunks.push(c),
		close: () => void (state = 'closed'),
		abort: () => void (state = 'aborted')
	});
	return { stream, blob: () => new Blob(chunks as Uint8Array<ArrayBuffer>[]), state: () => state };
}

async function unzip(blob: Blob): Promise<Map<string, Uint8Array>> {
	const reader = new ZipReader(new BlobReader(blob));
	const out = new Map<string, Uint8Array>();
	for (const e of await reader.getEntries()) {
		if (e.directory) continue;
		out.set(e.filename, new Uint8Array(await (await e.getData(new BlobWriter())).arrayBuffer()));
	}
	await reader.close();
	return out;
}

/** A zip made by hand, for files a backup would never hold. */
async function zipOf(files: Record<string, string>): Promise<Blob> {
	const w = new BlobWriter();
	const zip = new ZipWriter(w);
	for (const [name, text] of Object.entries(files)) await zip.add(name, new TextReader(text));
	return zip.close();
}

const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);

function library() {
	return memoryFolder({
		'workspaces/default/workspace.json': '{"name":"Default"}',
		'outputs/2026-11/fox-20261128-120000.png': png,
		'outputs/2026-11/fox-20261128-120000.json': '{"id":"x"}',
		'usage/usage.jsonl': '{"cost":0.041}\n',
		'cache/thumbs/a.webp': new Uint8Array([9, 9]),
		'cache/cleanup.json': '{}'
	});
}

describe('writeBackup', () => {
	it('holds every file at its path with its bytes, without cache/', async () => {
		const folder = library();
		expect(await backupPaths(folder)).not.toContain('cache/cleanup.json');
		const out = collector();
		await writeBackup(folder, out.stream);
		expect(out.state()).toBe('closed');
		const files = await unzip(out.blob());
		expect([...files.keys()].sort()).toEqual(['outputs/2026-11/fox-20261128-120000.json', 'outputs/2026-11/fox-20261128-120000.png', 'usage/usage.jsonl', 'workspaces/default/workspace.json']);
		expect(files.get('outputs/2026-11/fox-20261128-120000.png')).toEqual(png);
		expect(new TextDecoder().decode(files.get('usage/usage.jsonl'))).toBe('{"cost":0.041}\n');
	});

	it('makes a valid zip of an empty library', async () => {
		const out = collector();
		await writeBackup(memoryFolder(), out.stream);
		expect((await unzip(out.blob())).size).toBe(0);
	});

	it('reports progress in files and bytes', async () => {
		const seen: number[] = [];
		let last = { files: 0, totalFiles: 0, bytes: 0, totalBytes: 0 };
		await writeBackup(library(), collector().stream, { onProgress: (p) => (seen.push(p.files), (last = p)) });
		expect(seen).toEqual([0, 1, 2, 3, 4]);
		expect(last.bytes).toBe(last.totalBytes);
	});

	it('stops when cancelled partway and aborts the stream', async () => {
		const ctl = new AbortController();
		const out = collector();
		const run = writeBackup(library(), out.stream, { signal: ctl.signal, onProgress: (p) => p.files === 1 && ctl.abort() });
		await expect(run).rejects.toThrow();
		expect(out.state()).toBe('aborted');
	});
});

describe('checkBackup', () => {
	it('refuses a file that is not a zip', async () => {
		await expect(checkBackup(new Blob(['hello']), null)).rejects.toThrow(NOT_A_ZIP);
	});

	it('refuses a zip without a library', async () => {
		await expect(checkBackup(await zipOf({ 'notes/a.txt': 'x' }), null)).rejects.toThrow(NOT_A_LIBRARY);
	});

	it('refuses paths that reach outside the library', async () => {
		await expect(checkBackup(await zipOf({ 'workspaces/a.json': '{}', '../evil.txt': 'x' }), null)).rejects.toThrow(/outside the library \(\.\.\/evil\.txt\)/);
		await expect(checkBackup(await zipOf({ 'workspaces/a.json': '{}', '/etc/evil': 'x' }), null)).rejects.toThrow(/outside the library/);
		await expect(checkBackup(await zipOf({ 'workspaces/a.json': '{}', 'C:/evil': 'x' }), null)).rejects.toThrow(/outside the library/);
		await expect(checkBackup(await zipOf({ 'workspaces/./a.json': '{}' }), null)).rejects.toThrow(/outside the library/);
	});

	it('refuses a backup bigger than the free space', async () => {
		await expect(checkBackup(await zipOf({ 'workspaces/a.json': '0123456789' }), 5)).rejects.toThrow(/^This backup needs .+, but the browser has only .+ free for this site/);
	});
});

describe('restoreInto', () => {
	it('restores a backup to the same files and bytes, without cache/', async () => {
		const out = collector();
		await writeBackup(library(), out.stream);
		const checked = await checkBackup(out.blob(), 1e9);
		const target = memoryFolder();
		await restoreInto(target, checked);
		await checked.close();
		const want = library();
		want.files.delete('cache/thumbs/a.webp');
		want.files.delete('cache/cleanup.json');
		expect(new Map(target.files)).toEqual(new Map(want.files));
	});

	it('skips cache/ in a zip that has it', async () => {
		const checked = await checkBackup(await zipOf({ 'workspaces/a.json': '{}', 'cache/x.json': '{}' }), null);
		expect(checked.files.map((f) => f.path)).toEqual(['workspaces/a.json']);
	});

	it('stops at a failed write, leaving the rest unwritten', async () => {
		const blob = await zipOf({ 'workspaces/a.json': '{}', 'workspaces/b.json': '{}', 'workspaces/c.json': '{}' });
		const checked = await checkBackup(blob, null);
		const target = memoryFolder();
		let writes = 0;
		const failing = { ...target, write: async (p: string, d: Uint8Array | string) => (++writes === 2 ? Promise.reject(new Error('disk full')) : target.write(p, d)) };
		await expect(restoreInto(failing, checked)).rejects.toThrow('disk full');
		expect([...target.files.keys()]).toEqual(['workspaces/a.json']);
	});

	it('reads image bytes back unchanged', async () => {
		const w = new BlobWriter();
		const zip = new ZipWriter(w);
		await zip.add('refs/a.png', new Uint8ArrayReader(png), { level: 0 });
		const checked = await checkBackup(await zip.close(), null);
		const target = memoryFolder();
		await restoreInto(target, checked);
		expect(target.files.get('refs/a.png')).toEqual(png);
	});
});
