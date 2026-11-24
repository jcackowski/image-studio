/**
 * The app's data operations, as functions the page calls directly.
 * Failures throw an Error with a readable message.
 */
import { GENERATION_CHAIN } from '#lib/config.ts';
import { entriesForWorkspace, summarizeUsage } from '#lib/usage-summary.ts';
import type { AccountUsage, Aspect, CleanupResult, GenerateResult, ModelInfo, OutputSidecar, Preview, RefInfo, TrashedResult, TrashedSession, UnsavedResult, UsageSummary, Workspace } from '#lib/types.ts';
import { getCatalog, getCleanupCatalog, getModel } from '#lib/data/catalog.ts';
import { cleanup as runCleanup } from '#lib/data/cleanup.ts';
import { generate as runGenerate, preview as runPreview, type GenerateInput } from '#lib/data/generate.ts';
import * as lib from '#lib/data/library.ts';
import { accountUsage, keyInfo, readUsage, type KeyInfo } from '#lib/data/usage.ts';
import { OpenRouterError } from '#lib/data/openrouter.ts';
import { handleFolder } from '#lib/data/folder-fsa.ts';
import { createWorkspace, listWorkspaces, renameWorkspace } from '#lib/data/workspaces.ts';

export async function models(): Promise<{ models: ModelInfo[]; chain: string[] }> {
	let catalog;
	try {
		catalog = await getCatalog();
	} catch (e) {
		throw new Error(`Could not load the model catalog: ${(e as Error).message}`);
	}
	return {
		models: catalog.map((m) => ({ id: m.id, name: m.name, supported_parameters: m.supported_parameters })),
		chain: GENERATION_CHAIN
	};
}

/** Every workspace, Default first, and any workspace files that couldn't be read. */
export function workspaces(): Promise<{ workspaces: Workspace[]; skipped: string[] }> {
	return listWorkspaces();
}

export { createWorkspace, renameWorkspace };
export { createSession, currentOf, deleteSessionForever, getSession, renameSession, restoreSession, sessionCards, sessionItems, trashSession, updateSession } from '#lib/data/sessions.ts';
import { emptyTrashedSessions, listTrashedSessions } from '#lib/data/sessions.ts';

/** Models that can clean up a prompt: they read images and return schema-checked JSON. */
export function cleanupModels() {
	return getCleanupCatalog();
}

/** Moves one result to the trash. */
export const trashResult = lib.trashResult;

/** A workspace's Trash: deleted sessions, and results deleted on their own with the size of those. */
export async function trash(workspace: string): Promise<{ results: number; files: number; bytes: number; items: OutputSidecar[]; sessions: TrashedSession[] }> {
	return { ...(await lib.trashSummary(workspace)), items: await lib.listTrash(workspace), sessions: await listTrashedSessions([workspace]) };
}

/** Trashed results in every workspace, each with its workspace's name. */
export function allTrash(): Promise<TrashedResult[]> {
	return lib.listAllTrash();
}

/** Trashed sessions in every workspace that isn't itself in the trash. */
export function allTrashedSessions(): Promise<TrashedSession[]> {
	return listTrashedSessions();
}

/** Permanently deletes a workspace's Trash: its deleted results, then its deleted sessions with their images. */
export async function emptyTrash(workspace: string): Promise<{ results: number; files: number; sessions: number }> {
	const r = await lib.emptyTrash(workspace);
	const s = await emptyTrashedSessions([workspace]);
	return { ...r, sessions: s.sessions };
}

/** What emptying All trash will delete, with the number of deleted sessions. */
export async function allTrashSummary(): Promise<{ results: number; files: number; bytes: number; workspaces: string[]; sessions: number }> {
	return { ...(await lib.allTrashSummary()), sessions: (await listTrashedSessions()).length };
}

/** Permanently deletes All trash: deleted results, deleted workspaces, then deleted sessions in the rest. */
export async function emptyAllTrash(): Promise<{ results: number; files: number; workspaces: string[]; sessions: number }> {
	const r = await lib.emptyAllTrash();
	const s = await emptyTrashedSessions();
	return { ...r, sessions: s.sessions };
}
export const restoreResult = lib.restoreResult;
export const deleteForever = lib.deleteForever;
export const trashWorkspace = lib.trashWorkspace;
export const restoreWorkspace = lib.restoreWorkspace;
export const listTrashedWorkspaces = lib.listTrashedWorkspaces;
export const deleteWorkspaceForever = lib.deleteWorkspaceForever;

/** Images in a workspace's source folder, to add without dragging from Explorer. */
export function sourceFiles(workspace: string): Promise<{ dir: string; files: { name: string; path: string }[] }> {
	return lib.listSource(workspace);
}

export async function addRefFile(file: Blob): Promise<RefInfo> {
	return lib.saveRef(new Uint8Array(await file.arrayBuffer()));
}

export const addSourceRef = lib.importSource;
export const addOutputRef = lib.importOutput;
export const readImage = lib.readImage;
export const readThumb = lib.readThumb;
export const writeThumb = lib.writeThumb;

/** Saves an image again after its first save failed. Its cost was logged when it was made, so nothing is added to the usage log. */
export async function saveUnsaved(unsaved: UnsavedResult): Promise<OutputSidecar> {
	return lib.saveOutputs(unsaved.images, unsaved.meta);
}

export interface CleanupRequest {
	idea: string;
	refs: { id: string; preview: string }[];
	targetModel: string;
	refine?: { ref: string; pins: Aspect[] };
	/** A message about the current image (image 1): the reply is an instruction for what to change. */
	edit?: boolean;
	/** Tried first; the free chain follows. */
	cleanupModel?: string;
}

export async function cleanup(body: CleanupRequest): Promise<CleanupResult> {
	if (!body.idea?.trim() && !body.refs?.length) throw new Error('Type an idea or add at least one reference.');
	if ((body.refs ?? []).some((r) => !/^data:image\/(jpeg|png|webp);base64,/.test(r.preview))) {
		throw new Error('Reference previews must be image data URLs.');
	}
	let target;
	try {
		target = await getModel(body.targetModel);
	} catch (e) {
		throw new Error(`Could not load the model catalog: ${(e as Error).message}`);
	}
	if (!target) throw new Error(`Unknown image model ${body.targetModel}.`);
	return runCleanup({
		idea: body.idea ?? '',
		refs: (body.refs ?? []).map((r) => ({ id: r.id, url: r.preview })),
		target,
		refine: body.refine,
		edit: body.edit
	}, body.cleanupModel);
}

function checkGenerate(body: GenerateInput) {
	if (!body.draft?.prompt) throw new Error('There is no prompt to send.');
	if (!body.model) throw new Error('No model chosen.');
}

/** The exact request summary and price, without spending anything. */
export async function preview(body: GenerateInput): Promise<Preview> {
	checkGenerate(body);
	return runPreview(body);
}

export async function generate(body: GenerateInput): Promise<GenerateResult> {
	checkGenerate(body);
	try {
		return await runGenerate(body);
	} catch (e) {
		return { kind: 'error', message: (e as Error).message, attempts: [] };
	}
}

/**
 * Local usage summary, for one workspace or (null) all of them, plus this key's OpenRouter usage
 * when it can be fetched. OpenRouter's figures always cover the whole key.
 */
export async function usage(workspace: string | null = null): Promise<{ summary: UsageSummary; account: AccountUsage | null; accountError: string | null }> {
	let entries = await readUsage();
	if (workspace) entries = entriesForWorkspace(entries, await lib.allResultRecords(), workspace);
	const summary = summarizeUsage(entries, new Date());
	let account = null;
	let accountError: string | null = null;
	try {
		account = await accountUsage();
	} catch (e) {
		accountError = (e as Error).message;
	}
	return { summary, account, accountError };
}

export type { KeyInfo };

/**
 * A key's limit and expiry; null when OpenRouter doesn't accept the key (expired, deleted or mistyped).
 * Any other failure, such as no network, throws.
 */
export async function checkKey(key: string): Promise<KeyInfo | null> {
	try {
		return await keyInfo(key);
	} catch (e) {
		if (e instanceof OpenRouterError && e.status === 401) return null;
		throw e;
	}
}

/** Whether a picked folder already holds a library, holds something else, or is empty. Needs read access. */
export function folderContents(handle: FileSystemDirectoryHandle): Promise<'library' | 'other' | 'empty'> {
	return lib.folderContents(handleFolder(handle));
}

/** Brings an older library's files up to date: results in the old trash/ folder move into the Trash. Returns how many moved. */
export function migrateLibrary(): Promise<number> {
	return lib.migrateOldTrash();
}

/** Drops what the app remembers of the folder's contents, so the next read sees changes made outside the app. */
export { folderChanged as rereadFolder } from '#lib/data/context.ts';
