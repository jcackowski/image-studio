import type { OutputSidecar, RefInfo } from '../types';
import { outputBaseName } from '../slug';
import { folder, queued } from './context';
import { copy, exists, readText, segments, walk } from './folder';
import { sha256Hex } from './hash';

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

export function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
	const binary = atob(b64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
	return out;
}

const SHA = /^[a-f0-9]{64}$/;
const IMAGE_FILE = /\.(png|jpe?g|webp|gif)$/i;

export function saveRef(bytes: Uint8Array): Promise<RefInfo> {
	return queued(async () => {
		const ext = sniffImage(bytes);
		if (!ext) throw new Error('Not a PNG, JPEG, WebP or GIF image.');
		const id = await sha256Hex(bytes);
		const path = `refs/${id}.${ext}`;
		if (!(await exists(folder(), path))) await folder().write(path, bytes);
		return { id, ext, path };
	});
}

export async function refInfo(id: string): Promise<RefInfo | null> {
	if (!SHA.test(id)) return null;
	for (const ext of Object.keys(MIME)) {
		const path = `refs/${id}.${ext}`;
		if (await exists(folder(), path)) return { id, ext, path };
	}
	return null;
}

export async function refDataUrl(id: string): Promise<string> {
	const info = await refInfo(id);
	const bytes = info && (await folder().read(info.path));
	if (!info || !bytes) throw new Error(`Reference ${id.slice(0, 8)} not found.`);
	return `data:${MIME[info.ext]};base64,${bytesToBase64(bytes)}`;
}

export async function listSource(): Promise<string[]> {
	return (await folder().list('source'))
		.filter((e) => e.kind === 'file' && IMAGE_FILE.test(e.name))
		.map((e) => e.name)
		.sort((a, b) => a.localeCompare(b));
}

export async function importSource(name: string): Promise<RefInfo> {
	if (!(await listSource()).includes(name)) throw new Error('No such file in the source folder.');
	const bytes = await folder().read(`source/${name}`);
	if (!bytes) throw new Error('No such file in the source folder.');
	return saveRef(bytes);
}

/** A new result's random uid: r_ and 16 hex characters. */
export function newUid(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(8));
	return `r_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function saveOutputs(
	images: { bytes: Uint8Array; mediaType?: string }[],
	meta: Omit<OutputSidecar, 'id' | 'uid' | 'files' | 'sha256' | 'createdAt'>
): Promise<OutputSidecar> {
	return queued(async () => {
		const f = folder();
		const now = new Date();
		const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
		const dir = `outputs/${month}`;
		const first = outputBaseName(meta.title, meta.model, now);
		let base = first;
		for (let n = 2; await exists(f, `${dir}/${base}.json`); n++) base = `${first}-${n}`;
		const files: string[] = [];
		const sha256: string[] = [];
		const id = `${dir}/${base}.json`;
		try {
			for (let i = 0; i < images.length; i++) {
				const img = images[i];
				const ext = sniffImage(img.bytes) ?? EXT_FOR_MIME[img.mediaType ?? ''] ?? 'png';
				const name = images.length === 1 ? `${base}.${ext}` : `${base}-${i + 1}.${ext}`;
				files.push(`${dir}/${name}`);
				sha256.push(await sha256Hex(img.bytes));
				await f.write(`${dir}/${name}`, img.bytes);
			}
			// The record is written last, so a result only appears once its images are on disk.
			const sidecar: OutputSidecar = { ...meta, id, uid: newUid(), createdAt: now.toISOString(), files, sha256 };
			await f.write(id, JSON.stringify(sidecar, null, 2));
			return sidecar;
		} catch (e) {
			// Remove what this save created (a failed write can leave an empty file), so nothing half-saved stays behind.
			for (const path of [...files, id]) await f.remove(path).catch(() => {});
			throw e;
		}
	});
}

async function readRecord(path: string): Promise<OutputSidecar | null> {
	try {
		const text = await readText(folder(), path);
		return text === null ? null : (JSON.parse(text) as OutputSidecar);
	} catch {
		return null;
	}
}

/** Every record directly under outputs/<month>/, with its id set to its path. */
async function listOutputs(): Promise<OutputSidecar[]> {
	const f = folder();
	const out: OutputSidecar[] = [];
	for (const month of await f.list('outputs')) {
		if (month.kind !== 'directory') continue;
		for (const entry of await f.list(`outputs/${month.name}`)) {
			if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue;
			const id = `outputs/${month.name}/${entry.name}`;
			const sidecar = await readRecord(id);
			// A damaged record is skipped rather than breaking the gallery. The id is the record's own path.
			if (sidecar) out.push({ ...sidecar, id, parentId: sidecar.parentId ?? null });
		}
	}
	return out;
}

/** Results in the Library (not trashed), newest first. */
export async function listLibrary(): Promise<OutputSidecar[]> {
	return (await listOutputs()).filter((s) => !s.trashedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const RESULT_ID = /^outputs\/\d{4}-\d{2}\/[\w.-]+\.json$/;
/** A result in the old trash/ folder, from before trashing was a flag in the record. */
const OLD_TRASH_ID = /^trash\/outputs\/\d{4}-\d{2}\/[\w.-]+\.json$/;

/** True for a library-relative image path under refs/, outputs/, source/ or trash/. */
export function isServable(rel: string): boolean {
	let parts: string[];
	try {
		parts = segments(rel);
	} catch {
		return false;
	}
	return parts.length > 1 && ['refs', 'outputs', 'source', 'trash'].includes(parts[0]) && IMAGE_FILE.test(rel);
}

/** A record's image paths that really are under outputs/. */
function outputFiles(sidecar: OutputSidecar): string[] {
	return sidecar.files.filter((f) => f.startsWith('outputs/') && isServable(f));
}

/** Moves a result to the trash by stamping trashedAt in its record. Its images stay where they are. */
export function trashResult(id: string): Promise<void> {
	return queued(async () => {
		if (!RESULT_ID.test(id)) throw new Error('Not a result id.');
		const sidecar = await readRecord(id);
		if (!sidecar) throw new Error('That result no longer exists.');
		if (sidecar.trashedAt) return;
		await folder().write(id, JSON.stringify({ ...sidecar, trashedAt: new Date().toISOString() }, null, 2));
	});
}

/** Results in the old trash/ folder. Their ids and image paths point into trash/, where the files are. */
async function listOldTrash(): Promise<OutputSidecar[]> {
	const out: OutputSidecar[] = [];
	for (const path of (await walk(folder(), 'trash/outputs')).filter((x) => x.endsWith('.json'))) {
		const s = await readRecord(path);
		if (s) out.push({ ...s, id: path, parentId: s.parentId ?? null, files: outputFiles(s).map((f) => `trash/${f}`) });
	}
	return out;
}

/**
 * Results in the trash, most recently deleted first: records in outputs/ with trashedAt, and anything
 * still in the old trash/ folder. `files` are the images' current paths.
 */
export async function listTrash(): Promise<OutputSidecar[]> {
	const out = [...(await listOutputs()).filter((s) => s.trashedAt), ...(await listOldTrash())];
	return out.sort((a, b) => (b.trashedAt ?? b.createdAt).localeCompare(a.trashedAt ?? a.createdAt));
}

/** The trashed record for a Trash id, and where its record and images are. */
async function trashedRecord(id: string): Promise<{ sidecar: OutputSidecar; record: string; images: string[]; old: boolean }> {
	const old = OLD_TRASH_ID.test(id);
	if (!old && !RESULT_ID.test(id)) throw new Error('Not a result id.');
	const sidecar = await readRecord(id);
	if (!sidecar || (!old && !sidecar.trashedAt)) throw new Error('That result is no longer in the trash.');
	const files = outputFiles(sidecar);
	return { sidecar, record: id, images: old ? files.map((f) => `trash/${f}`) : files, old };
}

/** Takes a result out of the trash. One in the old trash/ folder is copied back to outputs/ first. */
export function restoreResult(id: string): Promise<void> {
	return queued(async () => {
		const f = folder();
		const { sidecar, old } = await trashedRecord(id);
		const { trashedAt: _trashedAt, ...rest } = sidecar;
		if (!old) {
			await f.write(id, JSON.stringify(rest, null, 2));
			return;
		}
		const home = id.slice('trash/'.length);
		const files = outputFiles(sidecar);
		for (const rel of [home, ...files]) {
			if (await exists(f, rel)) throw new Error(`Can't restore: ${rel} already exists in the Library.`);
		}
		// Copy everything first and delete last, so a closed tab never leaves a result with no images.
		for (const rel of files) await copy(f, `trash/${rel}`, rel);
		await f.write(home, JSON.stringify(rest, null, 2));
		await f.remove(id);
		for (const rel of files) await f.remove(`trash/${rel}`);
	});
}

/** Images first and the record last, so an interrupted delete leaves a record that can be deleted again. */
async function removeResult(record: string, images: string[]): Promise<void> {
	for (const rel of images) await folder().remove(rel);
	await folder().remove(record);
}

/** Permanently deletes one trashed result: its images, then its record. */
export function deleteForever(id: string): Promise<void> {
	return queued(async () => {
		const { record, images } = await trashedRecord(id);
		await removeResult(record, images);
	});
}

/** Every saved result record, in outputs/ and in the old trash/ folder. Used once to fill the usage log. */
export async function allResultRecords(): Promise<OutputSidecar[]> {
	const old = (await listOldTrash()).map((s) => ({ ...s, id: s.id.slice('trash/'.length) }));
	return [...(await listOutputs()), ...old];
}

/** How many results, files and bytes are in the trash, both kinds. */
export async function trashSummary(): Promise<{ results: number; files: number; bytes: number }> {
	const f = folder();
	let results = 0;
	let files = 0;
	let bytes = 0;
	for (const s of (await listOutputs()).filter((x) => x.trashedAt)) {
		results += 1;
		for (const path of [s.id, ...outputFiles(s)]) {
			const size = await f.size(path);
			if (size === null) continue;
			files += 1;
			bytes += size;
		}
	}
	const old = await walk(f, 'trash');
	results += old.filter((p) => p.endsWith('.json')).length;
	files += old.length;
	for (const path of old) bytes += (await f.size(path)) ?? 0;
	return { results, files, bytes };
}

/** Permanently deletes every trashed result, and everything in the old trash/ folder. */
export function emptyTrash(): Promise<{ results: number; files: number }> {
	return queued(async () => {
		const summary = await trashSummary();
		for (const s of (await listOutputs()).filter((x) => x.trashedAt)) await removeResult(s.id, outputFiles(s));
		await folder().remove('trash', { recursive: true });
		return { results: summary.results, files: summary.files };
	});
}

/** Stores a generated image as a reference, so it can be refined. */
export async function importOutput(file: string): Promise<RefInfo> {
	const bytes = file.startsWith('outputs/') && isServable(file) ? await folder().read(file) : null;
	if (!bytes) throw new Error('That image no longer exists.');
	return saveRef(bytes);
}

/** Thrown when a result's image is missing, empty, or doesn't match the checksum in its record. */
export class DamagedImageError extends Error {}

/**
 * An image in the folder as a Blob, for display and previews. With `sha256`, the bytes must match it;
 * a missing, empty or altered file throws DamagedImageError.
 */
export async function readImage(rel: string, sha256?: string): Promise<Blob> {
	if (!isServable(rel)) throw new Error(`${rel} is not an image in the library folder.`);
	const bytes = await folder().read(rel);
	if (!bytes) throw new DamagedImageError(`${rel} was not found in the library folder.`);
	if (bytes.length === 0) throw new DamagedImageError(`${rel} is empty.`);
	if (sha256 && (await sha256Hex(bytes)) !== sha256) throw new DamagedImageError(`${rel} doesn't match its checksum.`);
	const ext = rel.split('.').pop()!.toLowerCase().replace('jpeg', 'jpg');
	return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME[ext] ?? 'application/octet-stream' });
}

export async function readCache<T>(kind: string, key: string): Promise<T | null> {
	try {
		const text = await readText(folder(), `cache/${kind}/${key}.json`);
		return text === null ? null : (JSON.parse(text) as T);
	} catch {
		return null;
	}
}

export function writeCache(kind: string, key: string, value: unknown): Promise<void> {
	return queued(() => folder().write(`cache/${kind}/${key}.json`, JSON.stringify(value, null, 2)));
}
