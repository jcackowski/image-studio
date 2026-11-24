/**
 * The app's data operations, as functions the page calls directly.
 * Failures throw an Error with a readable message.
 */
import { GENERATION_CHAIN } from '../config';
import { computeSeries, resultKey, seriesInput } from '../series';
import { entriesForWorkspace, summarizeUsage } from '../usage-summary';
import type { AccountUsage, Aspect, CleanupResult, Draft, GenerateResult, LibraryItem, ModelInfo, OutputSidecar, Preview, RefInfo, TrashedResult, UnsavedResult, UsageSummary, Workspace } from '../types';
import { getCatalog, getCleanupCatalog, getModel } from './catalog';
import { cleanup as runCleanup } from './cleanup';
import { generate as runGenerate, preview as runPreview, type GenerateInput } from './generate';
import * as lib from './library';
import { accountUsage, readUsage } from './usage';
import { createWorkspace, listWorkspaces, renameWorkspace, setWorkspaceCleanupModel } from './workspaces';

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

export { createWorkspace, renameWorkspace, setWorkspaceCleanupModel };
export { createSession, currentOf, getSession, listSessions, renameSession, resultIn, sessionCards, sessionItems, sessionResults, updateSession } from './sessions';

/** Models that can clean up a prompt: they read images and return schema-checked JSON. */
export function cleanupModels() {
	return getCleanupCatalog();
}

/** A workspace's results, newest first, with references resolved for Reuse and series numbers for history. */
export async function library(workspace: string): Promise<{ items: LibraryItem[] }> {
	const items = await lib.listLibrary(workspace);
	const series = computeSeries(seriesInput(items));
	const totals = new Map<string, { cost: number; tokens: number }>();
	for (const item of items) {
		const root = series.get(resultKey(item))!.rootId;
		const t = totals.get(root) ?? { cost: 0, tokens: 0 };
		t.cost += item.costUsd ?? 0;
		t.tokens += item.tokens ?? 0;
		totals.set(root, t);
	}
	const out: LibraryItem[] = await Promise.all(
		items.map(async (item) => ({
			...item,
			...series.get(resultKey(item))!,
			seriesCost: totals.get(series.get(resultKey(item))!.rootId)!.cost,
			seriesTokens: totals.get(series.get(resultKey(item))!.rootId)!.tokens,
			refs: (await Promise.all(item.refIds.map((id) => lib.refInfo(id)))).filter((r) => r !== null)
		}))
	);
	return { items: out };
}

/** Moves one result to the trash. */
export const trashResult = lib.trashResult;

/** A workspace's Trash and its size. */
export async function trash(workspace: string): Promise<{ results: number; files: number; bytes: number; items: OutputSidecar[] }> {
	return { ...(await lib.trashSummary(workspace)), items: await lib.listTrash(workspace) };
}

/** Trashed results in every workspace, each with its workspace's name. */
export function allTrash(): Promise<TrashedResult[]> {
	return lib.listAllTrash();
}

export const emptyTrash = lib.emptyTrash;
export const allTrashSummary = lib.allTrashSummary;
export const emptyAllTrash = lib.emptyAllTrash;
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
	instructions?: string;
	previous?: Draft;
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
		instructions: body.instructions,
		previous: body.previous,
		refine: body.refine,
		edit: body.edit
	}, body.cleanupModel);
}

function checkGenerate(body: GenerateInput) {
	if (!body.draft?.prompt && !body.promptOverride) throw new Error('There is no prompt to send.');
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
