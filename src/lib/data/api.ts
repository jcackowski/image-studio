/**
 * The app's data operations, as functions the page calls directly.
 * Failures throw an Error with a readable message.
 */
import { GENERATION_CHAIN } from '../config';
import { computeSeries, resultKey, seriesInput } from '../series';
import { summarizeUsage } from '../usage-summary';
import type { AccountUsage, CleanupResult, Draft, GenerateResult, LibraryItem, ModelInfo, OutputSidecar, Preview, RefInfo, UnsavedResult, UsageSummary } from '../types';
import { getCatalog, getModel } from './catalog';
import { cleanup as runCleanup } from './cleanup';
import { generate as runGenerate, preview as runPreview, type GenerateInput } from './generate';
import * as lib from './library';
import { accountUsage, readUsage } from './usage';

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

/** Past results, newest first, with references resolved for Reuse and series numbers for history. */
export async function library(): Promise<{ items: LibraryItem[] }> {
	const items = await lib.listLibrary();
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

export async function trash(): Promise<{ results: number; files: number; bytes: number; items: OutputSidecar[] }> {
	return { ...(await lib.trashSummary()), items: await lib.listTrash() };
}

export const emptyTrash = lib.emptyTrash;
export const restoreResult = lib.restoreResult;
export const deleteForever = lib.deleteForever;

/** Images in the source/ folder, to add without dragging from Explorer. */
export async function sourceFiles(): Promise<string[]> {
	return lib.listSource();
}

export async function addRefFile(file: Blob): Promise<RefInfo> {
	return lib.saveRef(new Uint8Array(await file.arrayBuffer()));
}

export const addSourceRef = lib.importSource;
export const addOutputRef = lib.importOutput;
export const readImage = lib.readImage;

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
		previous: body.previous
	});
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

/** Local usage summary, plus this key's OpenRouter usage when it can be fetched. */
export async function usage(): Promise<{ summary: UsageSummary; account: AccountUsage | null; accountError: string | null }> {
	const summary = summarizeUsage(await readUsage(), new Date());
	let account = null;
	let accountError: string | null = null;
	try {
		account = await accountUsage();
	} catch (e) {
		accountError = (e as Error).message;
	}
	return { summary, account, accountError };
}
