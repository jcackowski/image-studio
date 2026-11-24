import type { OutputSidecar, RefInfo, TrashedResult, Workspace } from '#lib/types.ts';
import { resultKey } from '#lib/series.ts';
import { outputBaseName } from '#lib/slug.ts';
import { folder, onFolderChange, queued } from '#lib/data/context.ts';
import { copy, exists, readText, segments, walk, writeJson, type Folder } from '#lib/data/folder.ts';
import { randomHex, sha256Hex } from '#lib/data/hash.ts';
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

/** Images directly in a workspace's source folder (not in its subfolders), by name, with their library paths. */
export async function listSource(workspace: string): Promise<{ dir: string; files: { name: string; path: string }[] }> {
	const { sourceDir } = await requireWorkspace(workspace);
	const files = (await folder().list(sourceDir))
		.filter((e) => e.kind === 'file' && IMAGE_FILE.test(e.name))
		.map((e) => ({ name: e.name, path: `${sourceDir}/${e.name}` }))
		.sort((a, b) => a.name.localeCompare(b.name));
	return { dir: sourceDir, files };
}

export async function importSource(workspace: string, name: string): Promise<RefInfo> {
	const file = (await listSource(workspace)).files.find((x) => x.name === name);
	const bytes = file && (await folder().read(file.path));
	if (!bytes) throw new Error('No such file in the source folder.');
	return saveRef(bytes);
}

/** A new result's random uid: r_ and 16 hex characters. */
export function newUid(): string {
	return `r_${randomHex(8)}`;
}

/** What a caller supplies to save a result; the workspace is required. */
export type ResultMeta = Omit<OutputSidecar, 'id' | 'uid' | 'files' | 'sha256' | 'createdAt' | 'workspace'> & { workspace: string };

export function saveOutputs(images: { bytes: Uint8Array; mediaType?: string }[], meta: ResultMeta): Promise<OutputSidecar> {
	return queued(async () => {
		await requireWorkspace(meta.workspace);
		const f = folder();
		const now = new Date();
		const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
		const dir = `outputs/${month}`;
		const base = await freeBase(dir, outputBaseName(meta.title, meta.model, now));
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
			await writeJson(f, id, sidecar);
			return sidecar;
		} catch (e) {
			// Remove what this save created (a failed write can leave an empty file), so nothing half-saved stays behind.
			for (const path of [...files, id]) await f.remove(path).catch(() => {});
			throw e;
		}
	});
}

/** `first`, or `first-2`, `first-3`…: the first base name in `dir` with no record yet. */
async function freeBase(dir: string, first: string): Promise<string> {
	let base = first;
	for (let n = 2; await exists(folder(), `${dir}/${base}.json`); n++) base = `${first}-${n}`;
	return base;
}

async function readRecord(path: string): Promise<OutputSidecar | null> {
	try {
		const text = await readText(folder(), path);
		return text === null ? null : (JSON.parse(text) as OutputSidecar);
	} catch {
		return null;
	}
}

/**
 * Every record directly under outputs/<month>/, with its id set to its path and `workspace` set to
 * the workspace it shows in: its own when that workspace's file can be read, otherwise Default.
 */
async function listOutputs(known?: Set<string>): Promise<OutputSidecar[]> {
	const ids = known ?? (await knownWorkspaceIds());
	// The id is the record's own path.
	return (await readOutputs()).map(({ path, record }) => ({ ...record, id: path, parentId: record.parentId ?? null, workspace: shownIn(record, ids) }));
}

/**
 * The records as last read from the folder. Reading every record is the slowest thing the app does, and the Library,
 * Trash and estimates all need them, so they are read once and kept until the folder changes: any write through
 * this page, another folder being connected, or folderChanged() (called when the window regains focus, after
 * edits in Explorer).
 */
let outputsCache: Promise<{ path: string; record: OutputSidecar }[]> | null = null;
onFolderChange(() => (outputsCache = null));

/** Every record directly under outputs/<month>/, exactly as stored, with its path. A damaged record is skipped rather than breaking the gallery. */
async function readOutputs(): Promise<{ path: string; record: OutputSidecar }[]> {
	if (!outputsCache) {
		const scan = scanOutputs();
		outputsCache = scan;
		// A failed read isn't kept, so the next call tries again.
		scan.catch(() => {
			if (outputsCache === scan) outputsCache = null;
		});
	}
	// Copies, so a caller changing what it gets can't change the cache.
	return (await outputsCache).map(({ path, record }) => ({ path, record: structuredClone(record) }));
}

async function scanOutputs(): Promise<{ path: string; record: OutputSidecar }[]> {
	const f = folder();
	const out: { path: string; record: OutputSidecar }[] = [];
	for (const month of await f.list('outputs')) {
		if (month.kind !== 'directory') continue;
		for (const entry of await f.list(`outputs/${month.name}`)) {
			if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue;
			const path = `outputs/${month.name}/${entry.name}`;
			const record = await readRecord(path);
			if (record) out.push({ path, record });
		}
	}
	return out;
}

/** The workspace a record shows in: its own when that workspace is known, otherwise Default. */
function shownIn(record: OutputSidecar, known: Set<string>): string {
	return record.workspace && known.has(record.workspace) ? record.workspace : DEFAULT_WORKSPACE;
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

/** The workspace a result shows in, found by its uid or path; null when there is no such result. */
export async function workspaceOfResult(key: string): Promise<string | null> {
	const r = (await listOutputs()).find((x) => resultKey(x) === key || x.id === key);
	return r?.workspace ?? null;
}

const RESULT_ID = /^outputs\/\d{4}-\d{2}\/[\w.-]+\.json$/;

/** True for a library-relative image path under refs/, outputs/ or source/. */
export function isServable(rel: string): boolean {
	let parts: string[];
	try {
		parts = segments(rel);
	} catch {
		return false;
	}
	return parts.length > 1 && ['refs', 'outputs', 'source'].includes(parts[0]) && IMAGE_FILE.test(rel);
}

/** A record's image paths that really are under outputs/. */
function outputFiles(sidecar: OutputSidecar): string[] {
	return sidecar.files.filter((f) => f.startsWith('outputs/') && isServable(f));
}

const NOT_HERE = "That result isn't in this workspace.";

/** Moves a result to the trash by stamping trashedAt in its record. Its images stay where they are. */
export function trashResult(workspace: string, id: string): Promise<void> {
	return queued(async () => {
		await requireWorkspace(workspace);
		if (!RESULT_ID.test(id)) throw new Error('Not a result id.');
		const sidecar = await readRecord(id);
		if (!sidecar) throw new Error('That result no longer exists.');
		if (shownIn(sidecar, await knownWorkspaceIds()) !== workspace) throw new Error(NOT_HERE);
		if (sidecar.trashedAt) return;
		await writeJson(folder(), id, { ...sidecar, trashedAt: new Date().toISOString() });
	});
}

// ---------- A session's results, moved with it (not queued: sessions.ts runs these inside queued()) ----------

/** One session's result records in outputs/, read raw, with their paths. */
async function sessionRecords(workspace: string, session: string): Promise<{ path: string; record: OutputSidecar }[]> {
	const known = await knownWorkspaceIds();
	return (await readOutputs()).filter(({ record }) => shownIn(record, known) === workspace && record.session === session);
}

/**
 * Marks every result of a session trashedWithSession, so they go and come back with it. Live ones get
 * `trashedAt`; ones already in the trash keep theirs. Returns how many were live.
 */
export async function trashSessionResults(workspace: string, session: string, trashedAt: string): Promise<number> {
	let live = 0;
	for (const { path, record } of await sessionRecords(workspace, session)) {
		if (!record.trashedAt) live += 1;
		await writeJson(folder(), path, { ...record, trashedAt: record.trashedAt ?? trashedAt, trashedWithSession: true });
	}
	return live;
}

/** Brings back every result trashed with a session. Returns how many. */
export async function restoreSessionResults(workspace: string, session: string): Promise<number> {
	let n = 0;
	for (const { path, record } of await sessionRecords(workspace, session)) {
		if (!record.trashedWithSession) continue;
		const { trashedAt: _t, trashedWithSession: _s, ...rest } = record;
		await writeJson(folder(), path, rest);
		n += 1;
	}
	return n;
}

/** Permanently deletes every result of a session: images, thumbnails, then records. Returns how many. */
export async function removeSessionResults(workspace: string, session: string): Promise<number> {
	const records = await sessionRecords(workspace, session);
	for (const { path, record } of records) await removeResult(path, outputFiles(record), record.sha256);
	return records.length;
}

const newestDeletedFirst = (a: OutputSidecar, b: OutputSidecar) => (b.trashedAt ?? b.createdAt).localeCompare(a.trashedAt ?? a.createdAt);

/**
 * Trashed results in every workspace. Results trashed with their session are left out: they are listed,
 * restored and deleted with it.
 */
async function allTrashed(known: Set<string>): Promise<OutputSidecar[]> {
	return (await listOutputs(known)).filter((s) => s.trashedAt && !s.trashedWithSession);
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
	return (await allTrashed(new Set(names.keys()))).sort(newestDeletedFirst).map((s) => ({ ...s, workspaceName: names.get(s.workspace!)! }));
}

/** The trashed record for a Trash id in this workspace, and its images. */
async function trashedRecord(workspace: string, id: string): Promise<{ sidecar: OutputSidecar; images: string[] }> {
	await requireWorkspace(workspace);
	if (!RESULT_ID.test(id)) throw new Error('Not a result id.');
	const sidecar = await readRecord(id);
	if (!sidecar || !sidecar.trashedAt) throw new Error('That result is no longer in the trash.');
	if (shownIn(sidecar, await knownWorkspaceIds()) !== workspace) throw new Error(NOT_HERE);
	return { sidecar, images: outputFiles(sidecar) };
}

/**
 * Takes a result out of the trash. If its workspace is in the trash, the workspace comes back too (its other results stay in its Trash);
 * `restoredWorkspace` then names it.
 */
export function restoreResult(workspace: string, id: string): Promise<{ restoredWorkspace: string | null }> {
	return queued(async () => {
		const { sidecar } = await trashedRecord(workspace, id);
		const { trashedAt: _trashedAt, trashedWithWorkspace: _with, trashedWithSession: _session, ...rest } = sidecar;
		const w = await requireWorkspace(workspace);
		// The workspace first, so an interrupted restore leaves the result in a live workspace's Trash.
		if (w.trashedAt) await writeWorkspaceFile({ ...w, trashedAt: undefined });
		await writeJson(folder(), id, rest);
		return { restoredWorkspace: w.trashedAt ? w.name : null };
	});
}

// ---------- Deleting a whole workspace ----------

/** A workspace's results in outputs/, read raw from disk, with their paths. */
async function workspaceRecords(id: string): Promise<{ path: string; record: OutputSidecar }[]> {
	const known = await knownWorkspaceIds();
	return (await readOutputs()).filter(({ record }) => shownIn(record, known) === id);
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
		for (const { path, record } of await workspaceRecords(id)) {
			if (record.trashedAt) continue;
			await writeJson(folder(), path, { ...record, trashedAt, trashedWithWorkspace: true });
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
		await writeWorkspaceFile({ ...w, trashedAt: undefined });
		let results = 0;
		for (const { path, record } of await workspaceRecords(id)) {
			if (!record.trashedAt || !record.trashedWithWorkspace) continue;
			const { trashedAt: _t, trashedWithWorkspace: _w, ...rest } = record;
			await writeJson(folder(), path, rest);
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
 * which frees its name. Its source folder is left on disk; `sourceDir` says where.
 */
export function deleteWorkspaceForever(id: string): Promise<{ results: number; sourceDir: string }> {
	return queued(async () => {
		const w = await requireWorkspace(id);
		if (!w.trashedAt) throw new Error(`Move "${w.name}" to the trash before deleting it forever.`);
		const records = await workspaceRecords(id);
		for (const { path, record } of records) await removeResult(path, outputFiles(record), record.sha256);
		await removeWorkspaceFile(id);
		return { results: records.length, sourceDir: w.sourceDir };
	});
}

/**
 * Images and their thumbnails first and the record last, so an interrupted delete leaves a record
 * that can be deleted again. `sha256` is the record's checksums, which key the thumbnails.
 */
async function removeResult(record: string, images: string[], sha256: string[] = []): Promise<void> {
	for (const rel of images) await folder().remove(rel);
	for (const path of new Set([...sha256.map((s) => thumbPath('', s)), ...images.map((rel) => thumbPath(rel))])) await folder().remove(path);
	await folder().remove(record);
}

/** Permanently deletes one trashed result: its images, then its record. */
export function deleteForever(workspace: string, id: string): Promise<void> {
	return queued(async () => {
		const { sidecar, images } = await trashedRecord(workspace, id);
		await removeResult(id, images, sidecar.sha256);
	});
}

/** Every saved result record, trashed or not. Used to fill the usage log and to place spend by workspace. */
export function allResultRecords(): Promise<OutputSidecar[]> {
	return listOutputs();
}

/** A listed trashed result's record and images, at their paths on disk. */
function trashedFiles(s: OutputSidecar): string[] {
	return [s.id, ...s.files.filter((x) => isServable(x))];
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
 * deleted workspace (with any result still filed under it), which frees their names. Source folders stay on disk.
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
			for (const { path, record } of await workspaceRecords(w.id)) {
				await removeResult(path, outputFiles(record), record.sha256);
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

/**
 * Where an image's thumbnail is kept. Keyed by the image's checksum, so it can never be stale;
 * an older image with no stored checksum is keyed by its path. The cache folder can be deleted safely.
 */
export function thumbPath(image: string, sha256?: string): string {
	return sha256 ? `cache/thumbs/${sha256}.webp` : `cache/thumbs/by-path/${image.replaceAll('/', '~')}.webp`;
}

/** A stored thumbnail, or null when there is none yet. */
export async function readThumb(image: string, sha256?: string): Promise<Blob | null> {
	if (!isServable(image)) throw new Error(`${image} is not an image in the library folder.`);
	const bytes = await folder().read(thumbPath(image, sha256));
	return bytes?.length ? new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/webp' }) : null;
}

export function writeThumb(image: string, sha256: string | undefined, bytes: Uint8Array): Promise<void> {
	if (!isServable(image)) throw new Error(`${image} is not an image in the library folder.`);
	return queued(() => folder().write(thumbPath(image, sha256), bytes));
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

// ---------- Moving results out of the old trash/ folder ----------

const OLD_TRASH_RECORD = /^trash\/outputs\/\d{4}-\d{2}\/[^/]+\.json$/;

/**
 * Libraries from before trashing was a flag in the record kept deleted results in trash/outputs/<month>/.
 * Moves each back to outputs/<month>/ as a trashed result (renamed if its name is taken there), so it
 * shows in the Trash like any other. Images are copied and the record written before the old files go,
 * so an interrupted run leaves a copy that the next run finishes. A record that can't be read stays where
 * it is. trash/ is removed once empty. Returns how many results moved.
 */
export function migrateOldTrash(): Promise<number> {
	return queued(async () => {
		const f = folder();
		const now = new Date().toISOString();
		let moved = 0;
		for (const oldPath of (await walk(f, 'trash/outputs')).filter((p) => OLD_TRASH_RECORD.test(p))) {
			const record = await readRecord(oldPath);
			if (!record) continue;
			const path = oldPath.slice('trash/'.length);
			const dir = path.slice(0, path.lastIndexOf('/'));
			const oldBase = path.slice(dir.length + 1, -'.json'.length);
			const images = outputFiles(record);
			// An earlier run that stopped after writing the record: only the old files are left to remove.
			if (await alreadyMoved(dir, record)) {
				await f.remove(oldPath);
				for (const rel of images) await f.remove(`trash/${rel}`);
				continue;
			}
			const renamed = (base: string) =>
				images.map((rel) => {
					const name = rel.slice(rel.lastIndexOf('/') + 1);
					return `${dir}/${name.startsWith(oldBase) ? base + name.slice(oldBase.length) : `${base}-${name}`}`;
				});
			let base = await freeBase(dir, oldBase);
			for (let n = 2; await anyExists(renamed(base)); n++) base = await freeBase(dir, `${oldBase}-${n}`);
			const files = renamed(base);
			for (let i = 0; i < images.length; i++) await copy(f, `trash/${images[i]}`, files[i]);
			const id = `${dir}/${base}.json`;
			await writeJson(f, id, { ...record, id, files, trashedAt: record.trashedAt ?? now });
			await f.remove(oldPath);
			for (const rel of images) await f.remove(`trash/${rel}`);
			moved += 1;
		}
		if ((await walk(f, 'trash')).length === 0) await f.remove('trash', { recursive: true });
		return moved;
	});
}

/** True when outputs/<month>/ already holds this record's copy: same creation time, model and prompt. */
async function alreadyMoved(dir: string, record: OutputSidecar): Promise<boolean> {
	for (const e of await folder().list(dir)) {
		if (e.kind !== 'file' || !e.name.endsWith('.json')) continue;
		const r = await readRecord(`${dir}/${e.name}`);
		if (r && r.createdAt === record.createdAt && r.model === record.model && r.prompt === record.prompt) return true;
	}
	return false;
}

async function anyExists(paths: string[]): Promise<boolean> {
	for (const p of paths) if (await exists(folder(), p)) return true;
	return false;
}

/** What a folder holds at its top level: a library (outputs/ or refs/), something else, or nothing. */
export async function folderContents(f: Folder): Promise<'library' | 'other' | 'empty'> {
	const names = (await f.list('')).map((e) => e.name);
	return names.some((n) => n === 'outputs' || n === 'refs') ? 'library' : names.length ? 'other' : 'empty';
}
