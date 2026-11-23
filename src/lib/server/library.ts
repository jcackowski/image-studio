import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { LIBRARY_DIR, SOURCE_DIR } from '$app/env/private';
import type { OutputSidecar, RefInfo } from '../types';
import { outputBaseName } from '../slug';

export const LIBRARY_ROOT = path.resolve(LIBRARY_DIR ?? 'library');
export const SOURCE_ROOT = path.resolve(SOURCE_DIR ?? path.join(LIBRARY_ROOT, 'source'));
const REFS = path.join(LIBRARY_ROOT, 'refs');
const OUTPUTS = path.join(LIBRARY_ROOT, 'outputs');
const CACHE = path.join(LIBRARY_ROOT, 'cache');
const TRASH = path.join(LIBRARY_ROOT, 'trash');

export const MIME: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif'
};
const EXT_FOR_MIME: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp',
	'image/gif': 'gif'
};

/** Detects the image type from its first bytes; file names and claimed types are ignored. */
export function sniffImage(bytes: Uint8Array): string | null {
	const b = bytes;
	if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
	if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
	if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
		return 'webp';
	return null;
}

const SHA = /^[a-f0-9]{64}$/;

export async function saveRef(bytes: Uint8Array): Promise<RefInfo> {
	const ext = sniffImage(bytes);
	if (!ext) throw new Error('Not a PNG, JPEG, WebP or GIF image.');
	const id = createHash('sha256').update(bytes).digest('hex');
	await mkdir(REFS, { recursive: true });
	const file = path.join(REFS, `${id}.${ext}`);
	if (!existsSync(file)) await writeFile(file, bytes);
	return { id, ext, path: `refs/${id}.${ext}` };
}

async function findRef(id: string): Promise<{ file: string; ext: string } | null> {
	if (!SHA.test(id)) return null;
	for (const ext of Object.keys(MIME)) {
		const file = path.join(REFS, `${id}.${ext}`);
		if (existsSync(file)) return { file, ext };
	}
	return null;
}

export async function refInfo(id: string): Promise<RefInfo | null> {
	const f = await findRef(id);
	return f ? { id, ext: f.ext, path: `refs/${id}.${f.ext}` } : null;
}

export async function refDataUrl(id: string): Promise<string> {
	const f = await findRef(id);
	if (!f) throw new Error(`Reference ${id.slice(0, 8)} not found.`);
	return `data:${MIME[f.ext]};base64,${(await readFile(f.file)).toString('base64')}`;
}

export async function listSource(): Promise<string[]> {
	if (!existsSync(SOURCE_ROOT)) return [];
	const entries = await readdir(SOURCE_ROOT, { withFileTypes: true });
	return entries
		.filter((e) => e.isFile() && /\.(png|jpe?g|webp|gif)$/i.test(e.name))
		.map((e) => e.name)
		.sort((a, b) => a.localeCompare(b));
}

export async function importSource(name: string): Promise<RefInfo> {
	if (name !== path.basename(name) || !(await listSource()).includes(name)) {
		throw new Error('No such file in the source folder.');
	}
	return saveRef(await readFile(path.join(SOURCE_ROOT, name)));
}

export async function saveOutputs(
	images: { bytes: Uint8Array; mediaType?: string }[],
	meta: Omit<OutputSidecar, 'id' | 'files' | 'createdAt'>
): Promise<OutputSidecar> {
	const now = new Date();
	const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
	const dir = path.join(OUTPUTS, month);
	await mkdir(dir, { recursive: true });
	const first = outputBaseName(meta.title, meta.model, now);
	let base = first;
	for (let n = 2; existsSync(path.join(dir, `${base}.json`)); n++) base = `${first}-${n}`;
	const files: string[] = [];
	for (let i = 0; i < images.length; i++) {
		const img = images[i];
		const ext = sniffImage(img.bytes) ?? EXT_FOR_MIME[img.mediaType ?? ''] ?? 'png';
		const name = images.length === 1 ? `${base}.${ext}` : `${base}-${i + 1}.${ext}`;
		await writeFile(path.join(dir, name), img.bytes);
		files.push(`outputs/${month}/${name}`);
	}
	const id = `outputs/${month}/${base}.json`;
	const sidecar: OutputSidecar = { ...meta, id, createdAt: now.toISOString(), files };
	await writeFile(path.join(dir, `${base}.json`), JSON.stringify(sidecar, null, 2));
	return sidecar;
}

export async function listLibrary(): Promise<OutputSidecar[]> {
	if (!existsSync(OUTPUTS)) return [];
	const out: OutputSidecar[] = [];
	for (const month of await readdir(OUTPUTS)) {
		const dir = path.join(OUTPUTS, month);
		for (const name of await readdir(dir)) {
			if (!name.endsWith('.json')) continue;
			try {
				const sidecar = JSON.parse(await readFile(path.join(dir, name), 'utf8')) as OutputSidecar;
				// The id is the record's own path, so records written before ids existed still get one.
				out.push({ ...sidecar, id: `outputs/${month}/${name}`, parentId: sidecar.parentId ?? null });
			} catch {
				// A damaged sidecar is skipped rather than breaking the gallery.
			}
		}
	}
	return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const RESULT_ID = /^outputs\/\d{4}-\d{2}\/[\w.-]+\.json$/;

/** Moves a result's images and its record to library/trash/, keeping the same relative paths. */
export async function trashResult(id: string): Promise<void> {
	if (!RESULT_ID.test(id)) throw new Error('Not a result id.');
	const record = path.resolve(LIBRARY_ROOT, id);
	if (!record.startsWith(OUTPUTS + path.sep) || !existsSync(record)) throw new Error('That result no longer exists.');
	const sidecar = JSON.parse(await readFile(record, 'utf8')) as OutputSidecar;
	for (const rel of sidecar.files.filter((f) => resolveServable(f)?.startsWith(OUTPUTS + path.sep))) {
		const from = path.resolve(LIBRARY_ROOT, rel);
		if (!existsSync(from)) continue;
		const to = path.join(TRASH, rel);
		await mkdir(path.dirname(to), { recursive: true });
		await rename(from, to);
	}
	// The record moves last, stamped with when it was deleted, so the Trash can sort by it.
	const toRecord = path.join(TRASH, id);
	await mkdir(path.dirname(toRecord), { recursive: true });
	await writeFile(toRecord, JSON.stringify({ ...sidecar, trashedAt: new Date().toISOString() }, null, 2));
	await rm(record);
}

/** Results in the trash, most recently deleted first. Ids keep their original outputs/… paths. */
export async function listTrash(): Promise<OutputSidecar[]> {
	const out: OutputSidecar[] = [];
	for (const f of (await walk(path.join(TRASH, 'outputs'))).filter((x) => x.endsWith('.json'))) {
		try {
			const s = JSON.parse(await readFile(f, 'utf8')) as OutputSidecar;
			const id = path.relative(TRASH, f).split(path.sep).join('/');
			out.push({ ...s, id, parentId: s.parentId ?? null });
		} catch {
			// Skip damaged records.
		}
	}
	return out.sort((a, b) => (b.trashedAt ?? b.createdAt).localeCompare(a.trashedAt ?? a.createdAt));
}

function trashRecordPath(id: string): { record: string; sidecarPromise: Promise<OutputSidecar> } {
	if (!RESULT_ID.test(id)) throw new Error('Not a result id.');
	const record = path.resolve(TRASH, id);
	if (!record.startsWith(TRASH + path.sep) || !existsSync(record)) throw new Error('That result is no longer in the trash.');
	return { record, sidecarPromise: readFile(record, 'utf8').then((t) => JSON.parse(t) as OutputSidecar) };
}

/** Moves a trashed result back to outputs/, refusing if something already sits at its old path. */
export async function restoreResult(id: string): Promise<void> {
	const { record, sidecarPromise } = trashRecordPath(id);
	const sidecar = await sidecarPromise;
	const targets = [id, ...sidecar.files];
	for (const rel of targets) {
		if (existsSync(path.resolve(LIBRARY_ROOT, rel))) throw new Error(`Can't restore: ${rel} already exists in the Library.`);
	}
	for (const rel of sidecar.files) {
		const from = path.resolve(TRASH, rel);
		if (!from.startsWith(TRASH + path.sep) || !existsSync(from)) continue;
		const to = path.resolve(LIBRARY_ROOT, rel);
		if (!to.startsWith(OUTPUTS + path.sep)) continue;
		await mkdir(path.dirname(to), { recursive: true });
		await rename(from, to);
	}
	const { trashedAt: _trashedAt, ...rest } = sidecar;
	const to = path.resolve(LIBRARY_ROOT, id);
	await mkdir(path.dirname(to), { recursive: true });
	await writeFile(to, JSON.stringify(rest, null, 2));
	await rm(record);
}

/** Permanently deletes one trashed result: its record and its images. */
export async function deleteForever(id: string): Promise<void> {
	const { record, sidecarPromise } = trashRecordPath(id);
	const sidecar = await sidecarPromise;
	for (const rel of sidecar.files) {
		const file = path.resolve(TRASH, rel);
		if (file.startsWith(TRASH + path.sep)) await rm(file, { force: true });
	}
	await rm(record);
}

async function walk(dir: string): Promise<string[]> {
	if (!existsSync(dir)) return [];
	const out: string[] = [];
	for (const e of await readdir(dir, { withFileTypes: true })) {
		const full = path.join(dir, e.name);
		if (e.isDirectory()) out.push(...(await walk(full)));
		else out.push(full);
	}
	return out;
}

/** Every saved result record, in outputs/ and in the trash. Used once to fill the usage log. */
export async function allResultRecords(): Promise<OutputSidecar[]> {
	const files = [...(await walk(OUTPUTS)), ...(await walk(path.join(TRASH, 'outputs')))].filter((f) => f.endsWith('.json'));
	const out: OutputSidecar[] = [];
	for (const f of files) {
		try {
			const s = JSON.parse(await readFile(f, 'utf8')) as OutputSidecar;
			const id = path.relative(f.startsWith(TRASH) ? TRASH : LIBRARY_ROOT, f).split(path.sep).join('/');
			out.push({ ...s, id, parentId: s.parentId ?? null });
		} catch {
			// Skip damaged records.
		}
	}
	return out;
}

/** How many results and bytes are in library/trash/. */
export async function trashSummary(): Promise<{ results: number; files: number; bytes: number }> {
	const files = await walk(TRASH);
	let bytes = 0;
	for (const f of files) bytes += (await stat(f)).size;
	return { results: files.filter((f) => f.endsWith('.json')).length, files: files.length, bytes };
}

/** Permanently deletes everything in library/trash/. */
export async function emptyTrash(): Promise<{ results: number; files: number }> {
	const summary = await trashSummary();
	if (!TRASH.startsWith(LIBRARY_ROOT + path.sep)) throw new Error('Refusing to delete outside the library.');
	await rm(TRASH, { recursive: true, force: true });
	return { results: summary.results, files: summary.files };
}

/** Stores a generated image as a reference, so it can be refined. */
export async function importOutput(file: string): Promise<RefInfo> {
	const full = resolveServable(file);
	if (!full || !full.startsWith(OUTPUTS + path.sep) || !existsSync(full)) throw new Error('That image no longer exists.');
	return saveRef(await readFile(full));
}

/** Resolves a library-relative path, refusing anything outside refs/, outputs/ or the source folder. */
export function resolveServable(rel: string): string | null {
	const [top, ...rest] = rel.split('/');
	const roots: Record<string, string> = { refs: REFS, outputs: OUTPUTS, source: SOURCE_ROOT, trash: TRASH };
	const root = roots[top];
	if (!root || rest.length === 0) return null;
	const file = path.resolve(root, ...rest);
	if (!file.startsWith(root + path.sep)) return null;
	if (!/\.(png|jpe?g|webp|gif)$/i.test(file)) return null;
	return file;
}

export async function readCache<T>(kind: string, key: string): Promise<T | null> {
	try {
		return JSON.parse(await readFile(path.join(CACHE, kind, `${key}.json`), 'utf8')) as T;
	} catch {
		return null;
	}
}

export async function writeCache(kind: string, key: string, value: unknown): Promise<void> {
	const dir = path.join(CACHE, kind);
	await mkdir(dir, { recursive: true });
	await writeFile(path.join(dir, `${key}.json`), JSON.stringify(value, null, 2));
}
