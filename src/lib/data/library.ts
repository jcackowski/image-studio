import { FORMATS, type ImageBytes, type OutputSidecar, type RefInfo, type TrashedResult, type UnsavedResult, type Workspace } from '#lib/types.ts';
import { fallbackTitle, outputBaseName } from '#lib/slug.ts';
import { folder, queued } from '#lib/data/context.ts';
import { storedRecords, writeRecord } from '#lib/data/records.ts';
import { exists, move, readText, segments, writeJson, type Folder } from '#lib/data/folder.ts';
import { randomHex, sha256Hex } from '#lib/data/hash.ts';
import { checkRecord } from '#lib/data/validate.ts';
import { DEFAULT_WORKSPACE, knownWorkspaceIds, listWorkspaces, removeWorkspaceFile, requireWorkspace, writeWorkspaceFile } from '#lib/data/workspaces.ts';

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
		// An empty file is what a first write cut short leaves; writing it again repairs the reference.
		if (!(await folder().size(path))) await folder().write(path, bytes);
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

/** A new result's random uid: r_ and 16 hex characters. */
export function newUid(): string {
	return `r_${randomHex(8)}`;
}

/** A new shot's id: sh_ and 12 hex characters. */
export function newShot(): string {
	return `sh_${randomHex(6)}`;
}

/** What a caller supplies to save a result: everything but what saving decides (its path, uid, files, checksums and time). */
export type ResultMeta = UnsavedResult['meta'];

/**
 * Saves a result's images and then its record. `raw` holds the image model's own answers when only the marked areas
 * were taken from them (one per crop sent, saved beside the result as <name>-model.<ext>, numbered when there are
 * several); otherwise it is empty.
 */
export function saveOutputs(images: ImageBytes[], meta: ResultMeta, raw: ImageBytes[] = []): Promise<OutputSidecar> {
	return queued(async () => {
		await requireWorkspace(meta.workspace);
		const f = folder();
		const now = new Date();
		const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
		const dir = `outputs/${month}`;
		const base = await freeBase(dir, outputBaseName(meta.title, meta.model, now));
		const id = `${dir}/${base}.json`;
		/** The file name for the `i`th of `count` images, numbered when there are several. */
		const name = (img: ImageBytes, i: number, count: number, suffix: string) => {
			const ext = sniffImage(img.bytes) ?? EXT_FOR_MIME[img.mediaType ?? ''] ?? 'png';
			return `${dir}/${count === 1 ? base : `${base}-${i + 1}`}${suffix}.${ext}`;
		};
		const files = images.map((img, i) => name(img, i, images.length, ''));
		const sha256 = await Promise.all(images.map((img) => sha256Hex(img.bytes)));
		const rawFiles = raw.map((img, i) => name(img, i, raw.length, '-model'));
		const marked = meta.marked && { ...meta.marked, raw: rawFiles, rawSha256: await Promise.all(raw.map((img) => sha256Hex(img.bytes))) };
		if (raw.length && !marked) throw new Error("The model's own images can only be kept for marked changes.");
		// Checked before anything is written, so a record that would be damaged leaves no files behind.
		const record = checkRecord({ ...meta, id, uid: newUid(), createdAt: now.toISOString(), files, sha256, marked }, id);
		const written: string[] = [];
		try {
			for (let i = 0; i < images.length; i++) {
				written.push(files[i]);
				await f.write(files[i], images[i].bytes);
			}
			for (let i = 0; i < raw.length; i++) {
				written.push(rawFiles[i]);
				await f.write(rawFiles[i], raw[i].bytes);
			}
			// The record is written last, so a result only appears once its images are on disk.
			written.push(id);
			return await writeRecord(record);
		} catch (e) {
			// Remove what this save created (a failed write can leave an empty file), so nothing half-saved stays behind.
			for (const path of written) await f.remove(path).catch(() => {});
			throw e;
		}
	});
}

/** What adding an image from a file needs besides its bytes. `settings` holds the aspect ratio the next message keeps. */
export interface ImportInput {
	name: string;
	settings: Record<string, string>;
	workspace: string;
	session: string;
}

/**
 * Saves an image from a file as a session's result, starting a shot of its own, so it can be worked on like a made
 * one. Nothing is sent or spent, so it costs 0 and has no prompt or model.
 */
export function importImage(bytes: Uint8Array, input: ImportInput): Promise<OutputSidecar> {
	if (!sniffImage(bytes)) return Promise.reject(new Error(`${input.name} isn't a PNG, JPEG, WebP or GIF image.`));
	return saveOutputs([{ bytes }], {
		format: FORMATS.record,
		parentId: null,
		shot: newShot(),
		title: fallbackTitle(input.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ')),
		idea: '',
		prompt: '',
		model: '',
		settings: input.settings,
		refIds: [],
		keep: [],
		recipes: [],
		marked: null,
		imported: { name: input.name },
		cleanupModel: null,
		costUsd: 0,
		tokens: null,
		workspace: input.workspace,
		session: input.session,
		trashedAt: null,
		trashedWithWorkspace: false,
		trashedWithSession: false
	});
}

/** `first`, or `first-2`, `first-3`…: the first base name in `dir` with no record yet. */
async function freeBase(dir: string, first: string): Promise<string> {
	let base = first;
	for (let n = 2; await exists(folder(), `${dir}/${base}.json`); n++) base = `${first}-${n}`;
	return base;
}

/** A record read from disk and checked, or null when it is missing, damaged or made by another version of the app. */
async function readRecord(path: string): Promise<OutputSidecar | null> {
	try {
		const text = await readText(folder(), path);
		return text === null ? null : checkRecord(JSON.parse(text), path);
	} catch {
		return null;
	}
}

/** Every readable record directly under outputs/<month>/, shared and frozen; each one's id is its path. */
async function listOutputs(): Promise<OutputSidecar[]> {
	return (await storedRecords()).map(({ record }) => record);
}

/** A workspace's results in its Library (not trashed), newest first. */
export async function listLibrary(workspace: string): Promise<OutputSidecar[]> {
	await requireWorkspace(workspace);
	return (await listOutputs())
		.filter((s) => s.workspace === workspace && !s.trashedAt)
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Every saved result in every workspace, trashed or not. */
export function listAllResults(): Promise<OutputSidecar[]> {
	return listOutputs();
}

/** The result with this uid, trashed or not; null when there is none. */
export async function findResult(uid: string): Promise<OutputSidecar | null> {
	return (await listOutputs()).find((x) => x.uid === uid) ?? null;
}

const RESULT_ID = /^outputs\/\d{4}-\d{2}\/[\w.-]+\.json$/;

/** True for a library-relative image path under refs/ or outputs/. */
export function isServable(rel: string): boolean {
	let parts: string[];
	try {
		parts = segments(rel);
	} catch {
		return false;
	}
	return parts.length > 1 && ['refs', 'outputs'].includes(parts[0]) && IMAGE_FILE.test(rel);
}

/** Every image a record keeps on disk: its own, and the model's own images kept beside them for marked changes. */
function imagesOf(sidecar: OutputSidecar): string[] {
	return [...sidecar.files, ...(sidecar.marked?.raw ?? [])];
}

/** A record's image paths that really are under outputs/. */
function outputFiles(sidecar: OutputSidecar): string[] {
	return imagesOf(sidecar).filter((f) => f.startsWith('outputs/') && isServable(f));
}

const NOT_HERE = "That result isn't in this workspace.";

/** Moves a result to the trash by stamping trashedAt in its record. Its images stay where they are. */
export function trashResult(workspace: string, id: string): Promise<void> {
	return queued(async () => {
		await requireWorkspace(workspace);
		if (!RESULT_ID.test(id)) throw new Error('Not a result id.');
		const sidecar = await readRecord(id);
		if (!sidecar) throw new Error('That result no longer exists.');
		if (sidecar.workspace !== workspace) throw new Error(NOT_HERE);
		if (sidecar.trashedAt) return;
		await writeRecord({ ...sidecar, trashedAt: new Date().toISOString() });
	});
}

// ---------- A session's results, moved with it (not queued: sessions.ts runs these inside queued()) ----------

/** One session's result records. */
async function sessionRecords(workspace: string, session: string): Promise<OutputSidecar[]> {
	return (await listOutputs()).filter((record) => record.workspace === workspace && record.session === session);
}

/**
 * Marks every result of a session trashedWithSession, so they go and come back with it. Live ones get
 * `trashedAt`; ones already in the trash keep theirs. Returns how many were live.
 */
export async function trashSessionResults(workspace: string, session: string, trashedAt: string): Promise<number> {
	let live = 0;
	for (const record of await sessionRecords(workspace, session)) {
		if (!record.trashedAt) live += 1;
		await writeRecord({ ...record, trashedAt: record.trashedAt ?? trashedAt, trashedWithSession: true });
	}
	return live;
}

/** Brings back every result trashed with a session. Returns how many. */
export async function restoreSessionResults(workspace: string, session: string): Promise<number> {
	let n = 0;
	for (const record of await sessionRecords(workspace, session)) {
		if (!record.trashedWithSession) continue;
		await writeRecord({ ...record, trashedAt: null, trashedWithSession: false });
		n += 1;
	}
	return n;
}

/** Files every result of a session, trashed or not, under another workspace. Images are shared, so only records change. */
export async function refileSessionResults(workspace: string, session: string, to: string): Promise<void> {
	for (const record of await sessionRecords(workspace, session)) await writeRecord({ ...record, workspace: to });
}

/** Permanently deletes every result of a session: images, thumbnails, then records. Returns how many. */
export async function removeSessionResults(workspace: string, session: string): Promise<number> {
	const records = await sessionRecords(workspace, session);
	for (const record of records) await removeResult(record.id, outputFiles(record), record.sha256);
	return records.length;
}

/**
 * Moves every result of a session, or of a whole workspace (`session` null), under `to`, each file keeping its path
 * there: images first and the record last, as removeResult does. Thumbnails are dropped. Returns how many.
 */
export async function moveResults(workspace: string, session: string | null, to: string): Promise<number> {
	const records = session === null ? await workspaceRecords(workspace) : await sessionRecords(workspace, session);
	for (const record of records) {
		for (const rel of outputFiles(record)) await move(folder(), rel, `${to}/${rel}`);
		for (const path of new Set(record.sha256.map(thumbPath))) await folder().remove(path);
		await move(folder(), record.id, `${to}/${record.id}`);
	}
	return records.length;
}

const newestDeletedFirst = (a: OutputSidecar, b: OutputSidecar) => (b.trashedAt ?? b.createdAt).localeCompare(a.trashedAt ?? a.createdAt);

/**
 * Trashed results in every workspace whose file can be read. Results trashed with their session are left
 * out: they are listed, restored and deleted with it.
 */
async function allTrashed(known: Set<string>): Promise<OutputSidecar[]> {
	return (await listOutputs()).filter((s) => s.trashedAt && !s.trashedWithSession && known.has(s.workspace));
}

/** A workspace's Trash, most recently deleted first. `files` are the images' current paths. */
export async function listTrash(workspace: string): Promise<OutputSidecar[]> {
	await requireWorkspace(workspace);
	return (await allTrashed(await knownWorkspaceIds())).filter((s) => s.workspace === workspace).sort(newestDeletedFirst);
}

/** All trash: trashed results in every workspace, most recently deleted first, each with its workspace's name. */
export async function listAllTrash(): Promise<TrashedResult[]> {
	const { workspaces } = await listWorkspaces();
	const names = new Map(workspaces.map((w) => [w.id, w.name]));
	return (await allTrashed(new Set(names.keys()))).sort(newestDeletedFirst).map((s) => ({ ...s, workspaceName: names.get(s.workspace)! }));
}

/** The trashed record for a Trash id in this workspace, and its images. */
async function trashedRecord(workspace: string, id: string): Promise<{ sidecar: OutputSidecar; images: string[] }> {
	await requireWorkspace(workspace);
	if (!RESULT_ID.test(id)) throw new Error('Not a result id.');
	const sidecar = await readRecord(id);
	if (!sidecar || !sidecar.trashedAt) throw new Error('That result is no longer in the trash.');
	if (sidecar.workspace !== workspace) throw new Error(NOT_HERE);
	return { sidecar, images: outputFiles(sidecar) };
}

/**
 * Takes a result out of the trash. If its workspace is in the trash, the workspace comes back too (its other results stay in its Trash);
 * `restoredWorkspace` then names it.
 */
export function restoreResult(workspace: string, id: string): Promise<{ restoredWorkspace: string | null }> {
	return queued(async () => {
		const { sidecar } = await trashedRecord(workspace, id);
		const w = await requireWorkspace(workspace);
		// The workspace first, so an interrupted restore leaves the result in a live workspace's Trash.
		if (w.trashedAt) await writeWorkspaceFile({ ...w, trashedAt: null });
		await writeRecord({ ...sidecar, trashedAt: null, trashedWithWorkspace: false, trashedWithSession: false });
		return { restoredWorkspace: w.trashedAt ? w.name : null };
	});
}

// ---------- Deleting a whole workspace ----------

/** A workspace's result records. */
async function workspaceRecords(id: string): Promise<OutputSidecar[]> {
	return (await listOutputs()).filter((record) => record.workspace === id);
}

/**
 * Moves a workspace and its results to the trash, all with the same trashedAt and marked
 * trashedWithWorkspace, so they can be restored together. Results already in its Trash are left as
 * they are. Default can't be deleted.
 */
export function trashWorkspace(id: string): Promise<{ results: number }> {
	return queued(async () => {
		if (id === DEFAULT_WORKSPACE) throw new Error("Default can't be deleted: there must always be one workspace.");
		const w = await requireWorkspace(id);
		if (w.trashedAt) throw new Error(`"${w.name}" is already in the trash.`);
		const trashedAt = new Date().toISOString();
		let results = 0;
		// Results first and the workspace last: an interrupted delete leaves a live workspace with some results in its Trash.
		for (const record of await workspaceRecords(id)) {
			if (record.trashedAt) continue;
			await writeRecord({ ...record, trashedAt, trashedWithWorkspace: true });
			results += 1;
		}
		await writeWorkspaceFile({ ...w, trashedAt });
		return { results };
	});
}

/** Brings back a trashed workspace and exactly the results trashed with it. */
export function restoreWorkspace(id: string): Promise<{ results: number }> {
	return queued(async () => {
		const w = await requireWorkspace(id);
		if (!w.trashedAt) throw new Error(`"${w.name}" isn't in the trash.`);
		// The workspace first: an interrupted restore leaves a live workspace with some results still in its Trash.
		await writeWorkspaceFile({ ...w, trashedAt: null });
		let results = 0;
		for (const record of await workspaceRecords(id)) {
			if (!record.trashedAt || !record.trashedWithWorkspace) continue;
			await writeRecord({ ...record, trashedAt: null, trashedWithWorkspace: false });
			results += 1;
		}
		return { results };
	});
}

/** Trashed workspaces, most recently deleted first, with how many results each holds. */
export async function listTrashedWorkspaces(): Promise<{ workspace: Workspace; results: number }[]> {
	const trashed = (await listWorkspaces()).workspaces.filter((w) => w.trashedAt);
	if (trashed.length === 0) return [];
	const all = await listOutputs();
	return trashed
		.map((w) => ({ workspace: w, results: all.filter((s) => s.workspace === w.id).length }))
		.sort((a, b) => b.workspace.trashedAt!.localeCompare(a.workspace.trashedAt!));
}

/**
 * Permanently deletes a trashed workspace: every result in it (images, then records), then its file,
 * which frees its name.
 */
export function deleteWorkspaceForever(id: string): Promise<{ results: number }> {
	return queued(async () => {
		const w = await requireWorkspace(id);
		if (!w.trashedAt) throw new Error(`Move "${w.name}" to the trash before deleting it forever.`);
		const records = await workspaceRecords(id);
		for (const record of records) await removeResult(record.id, outputFiles(record), record.sha256);
		await removeWorkspaceFile(id);
		return { results: records.length };
	});
}

/**
 * Images and their thumbnails first and the record last, so an interrupted delete leaves a record
 * that can be deleted again. `sha256` is the record's checksums, which key the thumbnails.
 */
async function removeResult(record: string, images: string[], sha256: string[]): Promise<void> {
	for (const rel of images) await folder().remove(rel);
	for (const path of new Set(sha256.map(thumbPath))) await folder().remove(path);
	await folder().remove(record);
}

/** Permanently deletes one trashed result: its images, then its record. */
export function deleteForever(workspace: string, id: string): Promise<void> {
	return queued(async () => {
		const { sidecar, images } = await trashedRecord(workspace, id);
		await removeResult(id, images, sidecar.sha256);
	});
}

/** Every saved result record, trashed or not. Used to place spend by workspace. */
export function allResultRecords(): Promise<OutputSidecar[]> {
	return listOutputs();
}

/** A listed trashed result's record and images, at their paths on disk. */
function trashedFiles(s: OutputSidecar): string[] {
	return [s.id, ...imagesOf(s).filter((x) => isServable(x))];
}

/** How many results, files and bytes are in a workspace's Trash. */
export async function trashSummary(workspace: string): Promise<{ results: number; files: number; bytes: number }> {
	const items = await listTrash(workspace);
	return { results: items.length, ...(await measureTrashed(items)) };
}

/** Permanently deletes every result in a workspace's Trash. Other workspaces' trash is untouched. */
export function emptyTrash(workspace: string): Promise<{ results: number; files: number }> {
	return queued(async () => {
		const summary = await trashSummary(workspace);
		for (const s of await listTrash(workspace)) {
			const [record, ...images] = trashedFiles(s);
			await removeResult(record, images, s.sha256);
		}
		return { results: summary.results, files: summary.files };
	});
}

/** Counts the files and bytes on disk for a list of trashed results. */
async function measureTrashed(items: OutputSidecar[]): Promise<{ files: number; bytes: number }> {
	const f = folder();
	let files = 0;
	let bytes = 0;
	for (const s of items) {
		for (const path of trashedFiles(s)) {
			const size = await f.size(path);
			if (size === null) continue;
			files += 1;
			bytes += size;
		}
	}
	return { files, bytes };
}

/** What emptying All trash would delete: every trashed result, and every deleted workspace by name. */
export async function allTrashSummary(): Promise<{ results: number; files: number; bytes: number; workspaces: string[] }> {
	const items = await allTrashed(await knownWorkspaceIds());
	const workspaces = (await listTrashedWorkspaces()).map((t) => t.workspace.name);
	return { results: items.length, ...(await measureTrashed(items)), workspaces };
}

/**
 * Permanently deletes everything in All trash: every trashed result in every workspace, then every
 * deleted workspace (with any result still filed under it), which frees their names.
 */
export function emptyAllTrash(): Promise<{ results: number; files: number; workspaces: string[] }> {
	return queued(async () => {
		const items = await allTrashed(await knownWorkspaceIds());
		const { files } = await measureTrashed(items);
		for (const s of items) {
			const [record, ...images] = trashedFiles(s);
			await removeResult(record, images, s.sha256);
		}
		let results = items.length;
		const gone = (await listWorkspaces()).workspaces.filter((w) => w.trashedAt);
		for (const w of gone) {
			for (const record of await workspaceRecords(w.id)) {
				await removeResult(record.id, outputFiles(record), record.sha256);
				results += 1;
			}
			await removeWorkspaceFile(w.id);
		}
		return { results, files, workspaces: gone.map((w) => w.name) };
	});
}

/** Stores an image of a result in this workspace's Library as a reference, so it can be refined. */
export async function importOutput(workspace: string, file: string): Promise<RefInfo> {
	const inLibrary = (await listLibrary(workspace)).some((s) => s.files.includes(file));
	if (!inLibrary) throw new Error("That image isn't in this workspace's Library.");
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

/** Where a result image's thumbnail is kept. Keyed by the image's checksum, so it can never be stale; the cache folder can be deleted safely. */
export function thumbPath(sha256: string): string {
	return `cache/thumbs/${sha256}.webp`;
}

/** A stored thumbnail of a result image, or null when there is none yet. */
export async function readThumb(image: string, sha256: string): Promise<Blob | null> {
	if (!isServable(image)) throw new Error(`${image} is not an image in the library folder.`);
	const bytes = await folder().read(thumbPath(sha256));
	return bytes?.length ? new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/webp' }) : null;
}

export function writeThumb(image: string, sha256: string, bytes: Uint8Array): Promise<void> {
	if (!isServable(image)) throw new Error(`${image} is not an image in the library folder.`);
	return queued(() => folder().write(thumbPath(sha256), bytes));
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
	return queued(() => writeJson(folder(), `cache/${kind}/${key}.json`, value));
}

/** What a folder holds at its top level: a library (workspaces/, outputs/ or refs/), something else, or nothing. */
export async function folderContents(f: Folder): Promise<'library' | 'other' | 'empty'> {
	const names = (await f.list('')).map((e) => e.name);
	return names.some((n) => n === 'workspaces' || n === 'outputs' || n === 'refs') ? 'library' : names.length ? 'other' : 'empty';
}
