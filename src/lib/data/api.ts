/**
 * The app's data operations, as functions the page calls directly.
 * Failures throw an Error with a readable message.
 */
import { GENERATION_CHAIN } from '#lib/config.ts';
import { entriesForWorkspace, summarizeUsage } from '#lib/usage-summary.ts';
import type { AccountUsage, Aspect, CleanupResult, CleanupRound, GenerateResult, ModelInfo, OutputSidecar, PlanAnswer, PlanDraft, PlanQuestion, PlanStart, Preview, RefInfo, SkippedFile, TrashedResult, TrashedSession, UnsavedResult, UsageSummary, Workspace, WorkspaceDetails } from '#lib/types.ts';
import { getCatalog, getChatCatalog, getModel } from '#lib/data/catalog.ts';
import type { ChainResult } from '#lib/data/chat-chain.ts';
import type { RecipeLines } from '#lib/request-plan.ts';
import { cleanup as runCleanup } from '#lib/data/cleanup.ts';
import type { CleanupMarks } from '#lib/data/cleanup-core.ts';
import { nameRef as runNameRef } from '#lib/data/ref-name.ts';
import { rewriteRecipeLine as runRewriteRecipeLine } from '#lib/data/recipe-lines.ts';
import { planPrompt as runPlanPrompt, planQuestions as runPlanQuestions, planStart as runPlanStart, type PlanRun } from '#lib/data/plan.ts';
import { discardHeld, generate as runGenerate, preview as runPreview, type GenerateInput, type PreviewInput } from '#lib/data/generate.ts';
import * as lib from '#lib/data/library.ts';
import { accountUsage, keyInfo, readUsage, sessionSpend as readSessionSpend, type KeyInfo } from '#lib/data/usage.ts';
import { OpenRouterError } from '#lib/data/openrouter.ts';
import { handleFolder } from '#lib/data/folder-fsa.ts';
import { BROWSER_WORDING } from '#lib/data/browser-storage.ts';
import type { Folder } from '#lib/data/folder.ts';
import { onFolderChange } from '#lib/data/context.ts';
import { storedRecords } from '#lib/data/records.ts';
import { migrateLibrary } from '#lib/data/migrate.ts';
import { createWorkspace, ensureDefaultWorkspace, listWorkspaces, requireWorkspace, updateWorkspace } from '#lib/data/workspaces.ts';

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
export function workspaces(): Promise<{ workspaces: Workspace[]; skipped: SkippedFile[] }> {
	return listWorkspaces();
}

export { createWorkspace, updateWorkspace };

/** A workspace's description and rules as they are now, so an edit applies to the next request. */
async function details(workspace: string): Promise<WorkspaceDetails> {
	const { description, rules } = await requireWorkspace(workspace);
	return { description, rules };
}
export { createSession, deleteSessionForever, getSession, moveSession, renameSession, restoreSession, saveSession, sessionCards, sessionItems, trashSession, workingOf } from '#lib/data/sessions.ts';
import { emptyTrashedSessions, finishMoves, listTrashedSessions, sessionWorkspaces } from '#lib/data/sessions.ts';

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

/** What emptying All trash will delete, with the numbers of deleted sessions and recipes. */
export async function allTrashSummary(): Promise<{ results: number; files: number; bytes: number; workspaces: string[]; sessions: number; recipes: number }> {
	return { ...(await lib.allTrashSummary()), sessions: (await listTrashedSessions()).length, recipes: (await listTrashedRecipes()).length };
}

/** Permanently deletes All trash: deleted results, deleted workspaces, deleted sessions in the rest, then deleted recipes. */
export async function emptyAllTrash(): Promise<{ results: number; files: number; workspaces: string[]; sessions: number; recipes: number }> {
	const r = await lib.emptyAllTrash();
	const s = await emptyTrashedSessions();
	const recipes = await deleteTrashedRecipes();
	return { ...r, sessions: s.sessions, recipes };
}

export {
	createRecipe,
	deleteRecipeForever,
	deleteTrashedRecipes,
	getRecipe,
	listRecipes,
	listTrashedRecipes,
	recipeExamples,
	restoreRecipe,
	restoreRecipeVersion,
	saveRecipe,
	trashRecipe
} from '#lib/data/recipes.ts';
import { deleteTrashedRecipes, listRecipes, listTrashedRecipes } from '#lib/data/recipes.ts';
export { listUnreadable, moveUnreadable, BROKEN_DIR, type UnreadableFile } from '#lib/data/unreadable.ts';
export const restoreResult = lib.restoreResult;
export const deleteForever = lib.deleteForever;
export const trashWorkspace = lib.trashWorkspace;
export const restoreWorkspace = lib.restoreWorkspace;
export const listTrashedWorkspaces = lib.listTrashedWorkspaces;
export const deleteWorkspaceForever = lib.deleteWorkspaceForever;

/**
 * A kebab-case name for a reference image from a free vision model; `preview` is a small image data URL. Logged for
 * `workspace` and `session` (null outside a session).
 */
export async function nameRef(ref: { id: string; preview: string }, workspace: string, session: string | null): Promise<ChainResult<string>> {
	if (!/^data:image\/(jpeg|png|webp);base64,/.test(ref.preview)) throw new Error('The preview must be an image data URL.');
	return runNameRef({ id: ref.id, url: ref.preview }, workspace, session);
}

/**
 * Writes one recipe Always line for `aspect` from one image with a free vision model, or updates `current` to match
 * it; `preview` is a small image data URL and `id` the image's id, which the lines are saved under. Logged for
 * `workspace` and `session` as recipe drafting.
 */
export async function rewriteRecipeLine(image: { id: string; preview: string }, aspect: Aspect, current: string, workspace: string, session: string): Promise<ChainResult<string>> {
	if (!/^data:image\/(jpeg|png|webp);base64,/.test(image.preview)) throw new Error('The preview must be an image data URL.');
	return runRewriteRecipeLine({ id: image.id, url: image.preview }, aspect, current, workspace, session);
}

export async function addRefFile(file: Blob): Promise<RefInfo> {
	return lib.saveRef(new Uint8Array(await file.arrayBuffer()));
}

/** Adds an image from a file to a session as a result of its own (see library.importImage). */
export async function importImage(file: Blob, input: lib.ImportInput): Promise<OutputSidecar> {
	return lib.importImage(new Uint8Array(await file.arrayBuffer()), input);
}

export const addOutputRef = lib.importOutput;
export const readImage = lib.readImage;
export const readThumb = lib.readThumb;
export const writeThumb = lib.writeThumb;

/** Saves an image again after its first save failed. Its cost was logged when it was made, so nothing is added to the usage log. */
export async function saveUnsaved(unsaved: UnsavedResult): Promise<OutputSidecar> {
	return lib.saveOutputs(unsaved.images, unsaved.meta, unsaved.raw);
}

/** Discards a marked change's answer that didn't line up with its crop; its cost is still logged. */
export { discardHeld };

export interface CleanupRequest {
	idea: string;
	/** The images in the order the image request sends them, so image N means the same in both (see cleanupInput). */
	refs: { id: string; preview: string }[];
	targetModel: string;
	/** A message about the current image (image 1): the reply is an instruction for what to change. */
	edit?: boolean;
	/** Marked changes on image 1, with its outlined copy as image 2; the message itself is then empty. */
	marks?: CleanupMarks;
	/** The questions asked so far, with their answers. */
	rounds?: CleanupRound[];
	/** Settle what is open instead of asking more. */
	finish?: boolean;
	/** The Keep lines and notes from recipes, which the rewrite must not contradict (see cleanupInput). */
	recipes: RecipeLines;
	/** Tried first; the free chain follows. */
	cleanupModel?: string;
	/** Try this model alone (the paid fallback). */
	only?: string;
	/** Aborting it stops the cleanup. */
	signal?: AbortSignal;
	/** The workspace the cleanup is for, logged with each call. */
	workspace: string;
	/** The session the cleanup is for, logged with each call. */
	session: string;
}

async function imageModel(id: string) {
	let target;
	try {
		target = await getModel(id);
	} catch (e) {
		throw new Error(`Could not load the model catalog: ${(e as Error).message}`);
	}
	if (!target) throw new Error(`Unknown image model ${id}.`);
	return target;
}

export async function cleanup(body: CleanupRequest): Promise<CleanupResult> {
	if (!body.idea?.trim() && !body.refs?.length) throw new Error('Type an idea or add at least one reference.');
	if ((body.refs ?? []).some((r) => !/^data:image\/(jpeg|png|webp);base64,/.test(r.preview))) {
		throw new Error('Reference previews must be image data URLs.');
	}
	const target = await imageModel(body.targetModel);
	return runCleanup(
		{
			idea: body.idea ?? '',
			refs: (body.refs ?? []).map((r) => ({ id: r.id, url: r.preview })),
			target,
			edit: body.edit,
			marks: body.marks,
			rounds: body.rounds,
			finish: body.finish,
			recipes: body.recipes,
			workspace: await details(body.workspace)
		},
		body.cleanupModel,
		{ only: body.only, signal: body.signal, workspace: body.workspace, session: body.session }
	);
}

/** Models Plan can use: any chat model that returns schema-checked JSON. */
export function planModels() {
	return getChatCatalog();
}

/** What a plan step needs besides its own inputs: the story, the image model, and which models to try. */
export interface PlanRequest extends PlanRun {
	story: string;
	targetModel: string;
	/** The Keep lines and notes from the session's recipes (recipeLines of the next message's Keep plan), which the plan must not contradict. */
	recipes: RecipeLines;
	/** The workspace the plan is for, logged with each call. */
	workspace: string;
	/** The session the plan is for, logged with each call. */
	session: string;
}

/** Plan step 1: what the story seems to want, what it settles, and which moment to show. */
export async function planStart(body: PlanRequest): Promise<ChainResult<PlanStart>> {
	if (!body.story.trim()) throw new Error('There is no story to plan from.');
	return runPlanStart({ story: body.story, target: await imageModel(body.targetModel), recipes: body.recipes, workspace: await details(body.workspace) }, body);
}

/** Plan step 2: the rest of the questions, for the chosen moment. */
export async function planQuestions(body: PlanRequest & { assumed: string[]; moment: PlanQuestion; answer: PlanAnswer }): Promise<ChainResult<PlanQuestion[]>> {
	return runPlanQuestions({ story: body.story, target: await imageModel(body.targetModel), assumed: body.assumed, moment: body.moment, answer: body.answer, recipes: body.recipes, workspace: await details(body.workspace) }, body);
}

/** Plan step 3: the prompt, from the story and every answer. */
export async function planPrompt(body: PlanRequest & { assumed: string[]; questions: PlanQuestion[]; answers: PlanAnswer[] }): Promise<ChainResult<PlanDraft>> {
	return runPlanPrompt(
		{ story: body.story, target: await imageModel(body.targetModel), assumed: body.assumed, questions: body.questions, answers: body.answers, recipes: body.recipes, workspace: await details(body.workspace) },
		body
	);
}

function checkGenerate(body: PreviewInput) {
	if (!body.draft?.prompt) throw new Error('There is no prompt to send.');
	if (!body.model) throw new Error('No model chosen.');
}

/** The exact request summary and price, without spending anything; for marked changes, `crops` are what Send would send. */
export async function preview(body: PreviewInput, crops: { resolution: string | null }[] | null = null): Promise<Preview> {
	checkGenerate(body);
	return runPreview(body, crops);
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
/** What a session has cost, from the usage log: its images, deleted ones too, and the calls made for it behind the scenes. */
export const sessionSpend = readSessionSpend;

export async function usage(workspace: string | null = null): Promise<{ summary: UsageSummary; account: AccountUsage | null; accountError: string | null }> {
	let entries = await readUsage();
	if (workspace) entries = entriesForWorkspace(entries, await lib.allResultRecords(), await sessionWorkspaces(), workspace);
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

/**
 * Readies the connected folder as a library: files in an older format are converted (their originals copied into
 * backup/<time>/), an empty folder gets its Default workspace file, and session moves that were cut off are finished. Returns what was converted, and whether
 * Default's file was found empty and made again.
 */
export async function openLibrary(): Promise<{ files: number; backup: string | null; defaultRecreated: boolean }> {
	const converted = await migrateLibrary();
	const made = await ensureDefaultWorkspace();
	await finishMoves();
	return { ...converted, defaultRecreated: made === 'recreated' };
}

/** Drops what the app remembers of the folder's contents, so the next read sees changes made outside the app. */
export { rereadFolder } from '#lib/data/context.ts';

export { backUpLibrary, discardBackupFiles, restoreLibrary, type RestoreTarget } from '#lib/data/backup.ts';
export type { BackupProgress } from '#lib/data/zip-library.ts';
export { browserLibrary } from '#lib/data/browser-storage.ts';

/** A folder the user picked, as the app reads and writes it. */
export function pickedFolder(handle: FileSystemDirectoryHandle): Folder {
	return handleFolder(handle);
}

/** The library's folder in browser storage, as the app reads and writes it. */
export function browserFolder(handle: FileSystemDirectoryHandle): Folder {
	return handleFolder(handle, BROWSER_WORDING);
}

/** Runs `listener` with the path of each change the app makes to the library, once it has been made. */
export function onLibraryWrite(listener: (path: string) => void): void {
	onFolderChange((c) => {
		if (c.kind === 'write' || c.kind === 'append' || c.kind === 'remove' || c.kind === 'makeDir') listener(c.path);
	});
}

/** How many images were made after `since` (ms), and whether the library holds no images or recipes at all. */
export async function imagesSince(since: number): Promise<{ images: number; empty: boolean }> {
	const records = await storedRecords();
	const images = records.filter((r) => Date.parse(r.record.createdAt) > since).length;
	return { images, empty: records.length === 0 && (await listRecipes()).recipes.length === 0 };
}
