/**
 * What a session's controls do: references, Keep and settings, Clean up, Send, and the image actions.
 * Each takes the studio and the session's Composer, and changes the session only through session-changes.ts
 * (StudioState.change saves the result). A task keeps its Composer, so it finishes in that session after you move away.
 */
import { goto } from '$app/navigation';
import * as api from '#lib/data/api.ts';
import { MIME, sniffImage } from '#lib/data/library.ts';
import { randomHex } from '#lib/data/hash.ts';
import { makePreview, isImageFile } from '#lib/client/images.ts';
import { renderGuide } from '#lib/client/marks-guide.ts';
import { markedPaster } from '#lib/client/paste-back.ts';
import type { GenerateInput } from '#lib/data/generate.ts';
import { boxShare, cropsFor, type Crop } from '#lib/marked-crops.ts';
import { costLabel, plural, shortModel } from '#lib/client/format.ts';
import { routes } from '#lib/client/routes.ts';
import type { Composer, Held, PendingMessage } from '#lib/client/composer.svelte.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import { CLEANUP_CHAIN } from '#lib/config.ts';
import { withPaidFallback } from '#lib/client/fallback.ts';
import * as change from '#lib/session-changes.ts';
import { cleanupInput, messageRequest, messageSetup, markedText, uiChoices, type NextMessage } from '#lib/session-request.ts';
import { marksSummary, readyToSend, savedOutline, type Mark } from '#lib/marks.ts';
import { outputBaseName } from '#lib/slug.ts';
import { nearestAspect } from '#lib/aspect.ts';
import type { ChatMessageEntry, Missed, ModelInfo, OutputSidecar, ParamSpec, Recipe, RefInfo, Session, SessionItem, UnsavedResult } from '#lib/types.ts';

type S = StudioState;

/** Whether a chat model is free, from the loaded list or its id. */
export function isFreeModel(s: S, id: string): boolean {
	return s.chatModels.find((m) => m.id === id)?.free ?? id.endsWith(':free');
}

/** Says the paid model is now answering, and why. */
export function sayPaidSwitch(s: S, c: Composer, why: 'slow' | 'failed', auto: boolean) {
	const name = s.paidFallbackName;
	const reason = why === 'slow' ? 'free models were slow' : 'free models failed';
	c.status = auto ? `Switched to ${name} (paid): ${reason}.` : `Trying ${name} (paid)…`;
}

/**
 * A change for a dialog that shows what went wrong: an invalid change or a failed save throws instead of
 * showing as the session's error.
 */
async function changeOrThrow(c: Composer, fn: (s: Session) => Session) {
	const next = fn(c.session);
	c.session = next;
	if (!c.saved) return;
	const saved = await api.saveSession(next);
	if (c.session === next) c.session = saved;
}

// ---------- The estimate ----------

/** The latest estimate request per session, so an older reply that arrives late is ignored. */
const previewRuns = new WeakMap<Composer, number>();

/** Works out the estimate and adjustments for the next message, as Send would build it. */
export async function refreshPreview(s: S, c: Composer) {
	const target = c.session.target;
	if (!target) return;
	const run = (previewRuns.get(c) ?? 0) + 1;
	previewRuns.set(c, run);
	const plan = s.messagePlan(c);
	const text = c.marks.length ? markedText(plan, c.marks, c.text) : c.text.trim() || 'Your message';
	const req = messageRequest(plan, text);
	let preview: Composer['preview'] = null;
	try {
		const crops = c.marks.length ? await cropsOn(s, c, c.marks, target) : null;
		preview = await api.preview({
			idea: '',
			draft: req.draft,
			ui: uiChoices(c.session),
			refIds: req.refIds,
			lead: req.lead,
			keepPlan: req.keepPlan,
			cleanupModel: null,
			model: target,
			workspace: c.workspace
		}, crops);
	} catch {
		// No estimate; sending still works.
	}
	if (previewRuns.get(c) === run) c.preview = preview;
}

const previewTimers = new WeakMap<Composer, ReturnType<typeof setTimeout>>();

/** The estimate follows the text a moment after typing stops (the prompt length doesn't change the price, but settings can). */
export function schedulePreview(s: S, c: Composer) {
	clearTimeout(previewTimers.get(c));
	previewTimers.set(c, setTimeout(() => refreshPreview(s, c), 400));
}

/** Applies a change, then reruns the estimate. */
async function changed(s: S, c: Composer, fn: (x: Session) => Session): Promise<boolean> {
	const ok = await s.change(c, fn);
	await refreshPreview(s, c);
	return ok;
}

// ---------- References, Keep and settings ----------

async function addRef(s: S, c: Composer, info: RefInfo, preview: string, label: string): Promise<boolean> {
	if (c.session.references.some((r) => r.id === info.id)) return false;
	if (preview) c.previews[info.id] = preview;
	if (!(await s.change(c, (x) => change.addRef(x, { id: info.id, path: info.path, label })))) return false;
	await s.ensureSession(c);
	return true;
}

/** Runs an upload-style task: the session is busy, and a failure shows as its error. */
async function uploading(c: Composer, task: () => Promise<void>) {
	c.busy = 'upload';
	c.error = '';
	try {
		await task();
	} catch (e) {
		c.fail((e as Error).message);
	} finally {
		c.busy = '';
	}
}

/** The label a pasted image has until a model names it; a rename before then is kept. */
const PASTED_LABEL = 'pasted-image';

/** Asks a free vision model to name a pasted reference, and uses the name if the label is still the placeholder. */
async function nameRefInBackground(s: S, c: Composer, ref: { id: string; preview: string }) {
	const say = (text: string) => {
		if (!c.busy) c.status = text;
	};
	try {
		const res = await api.nameRef(ref, c.workspace, c.session.id);
		if (!res.ok) {
			say(`Couldn't name the pasted image (${res.message}) Use its Rename button to name it.`);
			return;
		}
		if (c.session.references.find((r) => r.id === ref.id)?.label !== PASTED_LABEL) return;
		if (!(await s.change(c, (x) => change.renameRef(x, ref.id, res.value)))) return;
		say(`Named the pasted image ${res.value}.`);
		await refreshPreview(s, c);
	} catch (e) {
		say(`Couldn't name the pasted image: ${(e as Error).message}`);
	}
}

/** Adds image files to the board. Pasted images (`autoName`) are named afterwards by a free vision model. */
export async function addFiles(s: S, c: Composer, files: File[], opts: { autoName?: boolean } = {}) {
	const images = files.filter(isImageFile);
	const skipped = files.length - images.length;
	if (images.length === 0) {
		c.fail('Those files are not PNG, JPEG, WebP or GIF images.');
		return;
	}
	const toName: { id: string; preview: string }[] = [];
	await uploading(c, async () => {
		c.status = `Adding ${plural(images.length, 'image')}…`;
		for (const file of images) {
			const info = await api.addRefFile(file);
			const preview = await makePreview(file);
			const added = await addRef(s, c, info, preview, opts.autoName ? PASTED_LABEL : file.name);
			if (added && opts.autoName) toName.push({ id: info.id, preview });
		}
		const naming = toName.length ? ` Naming ${toName.length === 1 ? 'it' : 'them'}…` : '';
		c.status = `Added ${plural(images.length, 'image')}.${skipped ? ` Skipped ${plural(skipped, 'file')} that were not images.` : ''}${naming}`;
		await refreshPreview(s, c);
	});
	// Naming runs after the upload finishes, so the board is usable while the model looks at the images.
	for (const ref of toName) void nameRefInBackground(s, c, ref);
}

/**
 * Adds an image from a file to the session as its next image, starting a shot of its own, and works on it: Mark
 * changes and typed changes then apply to it with nothing sent. Only the first image file is used.
 */
export async function importImage(s: S, c: Composer, files: File[]) {
	const file = files.find(isImageFile);
	if (!file) {
		c.fail('That file is not a PNG, JPEG, WebP or GIF image.');
		return;
	}
	await uploading(c, async () => {
		c.status = `Adding ${file.name}…`;
		const bitmap = await createImageBitmap(file);
		const aspect = nearestAspect(bitmap.width, bitmap.height, s.enumValues('aspect_ratio', c.session.target));
		bitmap.close();
		await s.ensureSession(c);
		const r = await api.importImage(file, { name: file.name, settings: aspect ? { aspect_ratio: aspect } : {}, workspace: c.workspace, session: c.session.id });
		c.marks = [];
		c.wholeImage = false;
		await s.reloadItems(c);
		await s.change(c, (x) => change.resultSaved(change.titleFromImage(x, r.title), r.uid));
		if (c.workspace === s.workspace) await s.reloadCards();
		c.status = `Added image #${c.items.length} from ${file.name}. Mark what to change on it.`;
		await refreshPreview(s, c);
	});
}

/** Puts one of the session's images on its references board. */
export async function addResultRef(s: S, c: Composer, item: SessionItem) {
	await uploading(c, async () => {
		const info = await api.addOutputRef(c.workspace, item.files[0]);
		const added = await addRef(s, c, info, '', `Image #${item.seq}`);
		c.status = added ? `Added image #${item.seq} to the references.` : `Image #${item.seq} is already in the references.`;
		await refreshPreview(s, c);
	});
}

/** Renames a board reference (by its place on the board); the name is saved in kebab case and named in prompts. Throws for the dialog. */
export async function renameRef(s: S, c: Composer, i: number, name: string) {
	const id = c.session.references[i]?.id;
	if (!id) throw new Error('That reference is no longer on the board.');
	await changeOrThrow(c, (x) => change.renameRef(x, id, name));
	c.status = `Renamed the reference to ${c.session.references.find((r) => r.id === id)?.label}.`;
	await refreshPreview(s, c);
}

/** Takes a reference off the board, by its place on it. */
export async function removeRef(s: S, c: Composer, i: number) {
	const gone = c.session.references[i];
	if (!gone) return;
	if (await changed(s, c, (x) => change.removeRef(x, gone.id))) c.status = `Removed ${gone.label}.`;
}

/** Ticks a board or recipe reference for the next message, or leaves it out. */
export async function toggleRef(s: S, c: Composer, id: string) {
	await changed(s, c, (x) => change.toggleRef(x, id));
}

/** Sets a board reference's role, which the prompt names it by. */
export async function setRefRole(s: S, c: Composer, id: string, role: Parameters<typeof change.setRefRole>[2]) {
	await changed(s, c, (x) => change.setRefRole(x, id, role));
}

/** Takes a recipe and its references out of the session; the recipe itself is unchanged. */
export async function removeRecipe(s: S, c: Composer, id: string) {
	const name = c.session.recipes.find((r) => r.id === id)?.name ?? 'the recipe';
	if (await changed(s, c, (x) => change.removeRecipe(x, id))) c.status = `Removed ${name} and its references from this session.`;
}

/** Empty means automatic. */
export async function changeAspect(s: S, c: Composer, aspect: string) {
	await changed(s, c, (x) => change.setAspect(x, aspect));
}

/** Empty means automatic. */
export async function changeResolution(s: S, c: Composer, resolution: string) {
	await changed(s, c, (x) => change.setResolution(x, resolution));
}

/** The image model changed: settings it doesn't offer go back to automatic. */
export async function changeTarget(s: S, c: Composer, target: string) {
	await changed(s, c, (x) => change.setTarget(x, target, s.offers(target)));
}

export async function setCleanupModel(s: S, c: Composer, id: string, name: string) {
	if (await s.change(c, (x) => change.setCleanupModel(x, id))) c.status = `Clean up in this session now starts with ${name}.`;
}

export async function setPlanModel(s: S, c: Composer, id: string, name: string) {
	if (await s.change(c, (x) => change.setPlanModel(x, id))) c.status = `Plan image in this session now starts with ${name}.`;
}

/** A new marker's id and time, for Prompts. */
function stamp(): change.Stamp {
	return { id: `m_${randomHex(6)}`, at: new Date().toISOString() };
}

/** Makes an image the one the next message works on; Prompts marks the move when it isn't to the latest image. */
export async function workOn(s: S, c: Composer, item: SessionItem) {
	// Marked areas, and a whole-image change, belong to the image they were meant for.
	c.marks = [];
	c.wholeImage = false;
	if (!(await changed(s, c, (x) => change.steer(x, { kind: 'image', result: item.uid }, stamp())))) return;
	c.status = `Working on #${item.seq}. Your next message changes it.`;
	await s.reloadCards();
}

/**
 * Replaces the marked changes, as the Mark changes dialog leaves them. Marking the first area sets the message's
 * cleanup aside, since marked changes are sent as written.
 */
export async function setMarks(s: S, c: Composer, marks: Mark[]) {
	if (!s.workingItem(c)) return;
	const had = c.marks.length > 0;
	c.marks = marks;
	if (marks.length && !had) c.cleaned = null;
	if (had && !marks.length) c.status = 'Marks cleared.';
	await refreshPreview(s, c);
}

/** Starts a new shot: the next message makes a new image, with no image attached and nothing kept from one. */
export async function newShot(s: S, c: Composer) {
	c.marks = [];
	c.wholeImage = false;
	if (!(await changed(s, c, (x) => change.steer(x, { kind: 'new-shot' }, stamp())))) return;
	c.status = "New shot: your next message makes a new image. The session's recipes still apply.";
	await s.reloadCards();
}

/** Uses the saved version of a recipe in place of the session's older copy (see useRecipeVersion in session-changes.ts). */
export async function useRecipeVersion(s: S, c: Composer, recipe: Recipe) {
	if (await changed(s, c, (x) => change.useRecipeVersion(x, recipe))) c.status = `Now using ${recipe.name} v${recipe.version} in this session.`;
}

/**
 * Applies a recipe to the session: added while the working image stays, in a new shot, or restyling the working
 * image (see applyRecipe in session-changes.ts). Throws for the dialog.
 */
export async function applyRecipe(s: S, c: Composer, recipe: Recipe, mode: change.ApplyMode) {
	await changeOrThrow(c, (x) => change.applyRecipe(x, recipe, mode));
	await refreshPreview(s, c);
	await s.reloadCards();
	const seq = s.workingItem(c)?.seq;
	c.status =
		mode.kind === 'new-shot'
			? `Applied ${recipe.name} v${recipe.version} in a new shot: your next message makes a new image with it.`
			: mode.kind === 'restyle'
				? `Applied ${recipe.name} v${recipe.version}: your next message restyles the current image.`
				: `Added ${recipe.name} v${recipe.version}.${seq ? ` You're still working on #${seq}.` : ''}`;
}

// ---------- Send ----------

/** A message as Prompts records it, with what its image request used. */
function messageEntry(
	id: string,
	at: string,
	text: string,
	plan: NextMessage,
	sent: { refIds: string[]; model: string; settings: Record<string, string> },
	outcome: Pick<ChatMessageEntry, 'result' | 'costUsd' | 'error'>
): ChatMessageEntry {
	return { kind: 'message', id, at, text, cleanedBy: plan.cleanedBy, setup: messageSetup(plan, sent), ...outcome };
}

/**
 * The guide for marked changes (the working image with the areas outlined), drawn and saved in refs/ unless an
 * earlier try already did. It is kept on the pending message, through `c.pending` so a retry sees it.
 */
async function guideFor(s: S, c: Composer, marked: NonNullable<PendingMessage['marked']>): Promise<{ id: string; path: string }> {
	if (marked.guide) return marked.guide;
	const item = s.workingItem(c);
	if (!item) throw new Error('There is no image to mark changes on.');
	c.status = 'Drawing the marked areas…';
	const info = await api.addRefFile(await renderGuide(await api.readImage(item.files[0], item.sha256[0]), marked.marks));
	const guide = { id: info.id, path: info.path };
	if (c.pending?.marked) c.pending.marked.guide = guide;
	return guide;
}

/** An enum parameter's values as text, or null when the model doesn't take it. */
function enumValues(spec: ParamSpec | undefined): string[] | null {
	return spec?.type === 'enum' ? spec.values.map(String) : null;
}

/** The working image's size in pixels, by checksum: read once, for the estimate as marks change. */
const imageSizes = new Map<string, { width: number; height: number }>();

async function sizeOf(sha256: string, image: Blob): Promise<{ width: number; height: number }> {
	let size = imageSizes.get(sha256);
	if (!size) {
		const bitmap = await createImageBitmap(image);
		size = { width: bitmap.width, height: bitmap.height };
		bitmap.close();
		imageSizes.set(sha256, size);
	}
	return size;
}

/** The working image, its size, the marked areas' outlines and the crops they would be sent as to `modelId`. */
async function cropPlan(s: S, c: Composer, marks: readonly Mark[], modelId: string) {
	const item = s.workingItem(c);
	if (!item) throw new Error('There is no image to mark changes on.');
	const base = await api.readImage(item.files[0], item.sha256[0]);
	const { width, height } = await sizeOf(item.sha256[0], base);
	const model: ModelInfo | undefined = s.models.find((m) => m.id === modelId);
	const areas = marks.map((m) => savedOutline(m.points));
	const { crops, chains } = cropsFor(areas, width, height, {
		ratios: enumValues(model?.supported_parameters.aspect_ratio),
		resolutions: enumValues(model?.supported_parameters.resolution)
	});
	return { base, width, height, areas, crops, chains };
}

/** The crops marked changes on the working image would send to `modelId` (see marked-crops.ts). */
async function cropsOn(s: S, c: Composer, marks: readonly Mark[], modelId: string): Promise<Crop[]> {
	return (await cropPlan(s, c, marks, modelId)).crops;
}

/** What the status says while `count` marked requests go to `name` in `chains` chains (one after another within each). */
function sendingStatus(count: number, chains: number, name: string): string {
	if (count < 2) return `Generating with ${name}. This can take a minute…`;
	if (chains === count) return `Sending ${count} marked areas to ${name} at once. This can take a minute…`;
	if (chains === 1) return `Sending ${count} marked areas to ${name} one after another, since they're close. This can take a few minutes…`;
	return `Sending ${count} marked areas to ${name}; areas close together go one after another. This can take a few minutes…`;
}

/** A Blob as a data URL, as an image request carries it. */
function dataUrl(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(new Error('Could not read the cut image.'));
		reader.readAsDataURL(blob);
	});
}

/**
 * For marked changes: a crop of the image worked on round each marked area (or areas close enough to share one), each
 * sent with its own guide and prompt, in chains (see marked-crops.ts), and how to cut each crop when its turn comes
 * and paste the answers into the image worked on, so the rest of the picture isn't redrawn (see client/paste-back.ts).
 */
async function marksFor(s: S, c: Composer, plan: NextMessage, marks: readonly Mark[], note: string, modelId: string): Promise<NonNullable<GenerateInput['marked']>> {
	const { base, width, height, areas, crops, chains } = await cropPlan(s, c, marks, modelId);
	const paster = await markedPaster(base, marks, areas, crops);
	return {
		areas,
		notes: marks.map((m) => m.note),
		note,
		crops: crops.map((crop) => ({ ...crop, share: boxShare(crop.box, width, height), prompt: markedText(plan, crop.areas.map((a) => marks[a]), note) })),
		chains,
		paster: {
			async cut(i) {
				const cut = await paster.cut(i);
				return { image: await dataUrl(cut.image), guide: await dataUrl(cut.guide) };
			},
			paste: (i, answer) => paster.paste(i, answer),
			result: () => paster.result()
		}
	};
}

/** The image a marked result was made from, when it is still in the session and the result's notes were kept. */
export function triedOn(c: Composer, item: SessionItem): SessionItem | null {
	if (!item.marked?.notes.length || !item.parentId) return null;
	return c.items.find((x) => x.uid === item.parentId) ?? null;
}

/**
 * Puts a marked result's areas and notes back on the image they were drawn on, to change and send again. Nothing
 * is sent.
 */
export async function tryAgain(s: S, c: Composer, item: SessionItem) {
	const parent = triedOn(c, item);
	if (!parent || !item.marked) return;
	const marks = item.marked.areas.map((points, i) => ({ points, note: item.marked!.notes[i] }));
	if (s.workingItem(c)?.uid !== parent.uid) await workOn(s, c, parent);
	await setMarks(s, c, marks);
	c.status = `The marks from #${item.seq} are back on #${parent.seq}. Change anything you like, then Send.`;
}

/**
 * Sends the session's message, or retries its pending one with another model. With marked changes it sends only the
 * areas and their notes with the image and its guide (they stay until an image is saved), and the text box is left
 * as it is, for a later change to the whole image.
 */
export async function send(s: S, c: Composer, modelId = c.session.target) {
	if (!modelId) return;
	if (c.held) {
		// Paid answers are still held; nothing else is sent until they are downloaded or discarded.
		const one = c.held.answers.length === 1;
		c.status = `${c.held.reason} Download the model's ${one ? 'image' : 'images'} or discard ${one ? 'it' : 'them'} before sending again.`;
		return;
	}
	const retry = c.pending;
	const marked: PendingMessage['marked'] = retry ? retry.marked : c.marks.length ? { marks: c.marks, note: '', guide: null } : null;
	if (marked && !readyToSend(marked.marks)) return;
	/** The message as Prompts shows it; marked changes show their notes, and their prompt is built once the plan is known. */
	const text = retry ? retry.text : marked ? marksSummary(marked.marks, marked.note) : c.text.trim();
	if (!text) return;
	/** What goes back in the text box if nothing is sent: your own text (marked changes never took it). */
	const yours = marked ? '' : text;
	c.busy = 'generate';
	c.startedAt = Date.now();
	c.error = '';
	const pending: PendingMessage = retry ?? { text, at: new Date().toISOString(), cleaned: marked ? null : c.cleaned, marked };
	c.pending = pending;
	if (!retry && !marked) {
		c.text = '';
		c.cleaned = null;
		c.planned = null;
	}
	const name = s.models.find((m) => m.id === modelId)?.name ?? modelId;
	const id = `m_${randomHex(6)}`;
	try {
		await s.ensureSession(c);
		const plan = marked ? s.markedPlan(c, modelId, await guideFor(s, c, marked)) : s.nextMessage(c, modelId, pending.cleaned);
		if (plan.working) {
			// The working image goes in refs/ like any reference; its id there is the checksum it was planned with.
			const info = await api.addOutputRef(c.workspace, plan.working.item.files[0]);
			if (info.id !== plan.working.ref) throw new Error(`Image #${plan.working.item.seq} doesn't match its checksum.`);
		}
		const req = messageRequest(plan, marked ? markedText(plan, marked.marks, marked.note) : text, c.session.title || undefined);
		const marks = marked ? await marksFor(s, c, plan, marked.marks, marked.note, modelId) : null;
		c.status = sendingStatus(marks?.crops.length ?? 0, marks?.chains.length ?? 0, name);
		const res = await api.generate({
			idea: text,
			draft: req.draft,
			ui: uiChoices(c.session),
			refIds: req.refIds,
			lead: req.lead,
			keepPlan: req.keepPlan,
			keep: req.keep,
			recipes: req.recipes,
			marked: marks ?? undefined,
			cleanupModel: plan.cleanedBy,
			model: modelId,
			parentId: req.parentId,
			workspace: c.workspace,
			session: c.session.id
		});
		const failures = res.attempts.map((a) => `${a.model}: ${a.error}`);
		if (res.kind === 'fallback') {
			c.status = '';
			c.fallback = { options: res.options, failures };
			return;
		}
		c.pending = null;
		if (res.kind === 'done') {
			const r = res.sidecar;
			const skipped = res.attempts.length && !res.missed.areas.length ? ` ${plural(res.attempts.length, 'model')} failed first and were skipped.` : '';
			await savedImage(s, c, r, messageEntry(id, pending.at, text, plan, r, { result: r.uid, costUsd: r.costUsd, error: null }), skipped);
			if (marked) await keepMissed(s, c, marked.marks, res.missed, null);
		} else if (res.kind === 'notPasted') {
			const from = s.workingItem(c)?.seq ?? c.items.length;
			await keepMissed(s, c, marked?.marks ?? [], res.missed, { id, at: pending.at, text, plan }, from);
		} else if (res.kind === 'unsaved') {
			const meta = res.unsaved.meta;
			await s.change(c, (x) => change.addMessage(x, messageEntry(id, pending.at, text, plan, meta, { result: null, costUsd: meta.costUsd, error: res.message }), stamp));
			showUnsaved(s, c, res.unsaved, res.message, id);
			if (marked) await keepMissed(s, c, marked.marks, res.missed, null);
		} else {
			const message = `${res.message}${failures.length ? ` (${failures.join(' | ')})` : ''}`;
			const planned = { refIds: plan.sent.map((x) => x.id), model: modelId, settings: {} };
			await s.change(c, (x) => change.addMessage(x, messageEntry(id, pending.at, text, plan, planned, { result: null, costUsd: null, error: message }), stamp));
			if (!c.text) c.text = yours;
			c.fail(message);
		}
	} catch (e) {
		c.pending = null;
		if (!c.text) c.text = yours;
		c.fail((e as Error).message);
	} finally {
		c.busy = '';
		c.startedAt = null;
	}
}

/**
 * After an image is saved: its message goes in the chat, and it becomes the image worked on, so marks drawn on the
 * old one go and a whole-image change (for one message) ends.
 */
async function savedImage(s: S, c: Composer, r: OutputSidecar, entry: ChatMessageEntry, note: string) {
	c.marks = [];
	c.wholeImage = false;
	await s.reloadItems(c);
	await s.change(c, (x) => change.resultSaved(change.titleFromImage(change.addMessage(x, entry, stamp), r.title), r.uid));
	if (c.workspace === s.workspace) await s.reloadCards();
	const cost = r.costUsd === null ? 'Cost not reported' : `Cost ${costLabel(r.costUsd)}`;
	c.status = `Saved image #${c.items.length} from ${shortModel(r.model)}. ${cost}.${note}`;
	await refreshPreview(s, c);
}

/** An object URL for an image's bytes, of the type they are. */
function imageUrl(bytes: Uint8Array): string {
	return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME[sniffImage(bytes) ?? 'png'] }));
}

/**
 * After a marked change: the marks of the areas it didn't change stay (on the image it saved, which has the same
 * size, or on the one they were drawn on when nothing was saved), with why in the status, and paid answers that
 * didn't line up are held to download or discard. `message` goes in the chat once they are discarded, when nothing
 * from the send was saved.
 */
async function keepMissed(s: S, c: Composer, marks: readonly Mark[], missed: Missed, message: Held['message'], from = c.items.length) {
	if (!missed.areas.length) return;
	const left = missed.areas.flatMap((m) => m.areas).sort((a, b) => a - b);
	const lead = message ? 'Nothing was saved.' : `${c.status} Not every marked area changed.`;
	await setMarks(s, c, left.map((i) => marks[i]));
	const why = missed.areas
		.map((m) => `${m.areas.length > 1 ? 'Areas' : 'Area'} ${m.areas.map((a) => a + 1).join(' and ')}: ${m.reason.replace(/[.\s]+$/, '')}.`)
		.join(' ');
	// The marks left are numbered from 1 again, so say what they are now when that changed them.
	const renumbered = left.some((a, i) => a !== i);
	const now = renumbered ? `, now ${left.length > 1 ? 'numbered' : 'number'} ${left.map((_, i) => i + 1).join(' and ')}` : '';
	const kept = `${left.length > 1 ? 'Their marks are' : 'Its mark is'} still on #${from} to send again${now}.`;
	c.status = `${lead} ${why} ${kept}`;
	if (missed.held.length) {
		c.held = {
			answers: missed.held.map((held) => ({ held, url: imageUrl(held.images[0].bytes) })),
			from,
			reason: heldReason(missed, message !== null),
			message
		};
	}
}

/** Why answers are held: which areas their images were for, as numbered when sent. */
function heldReason(missed: Missed, nothingSaved: boolean): string {
	const areas = missed.areas.filter((m) => m.reason.includes('line up')).flatMap((m) => m.areas.map((a) => a + 1));
	const one = missed.held.length === 1;
	const which = `${areas.length > 1 ? 'areas' : 'area'} ${areas.join(' and ')}`;
	const what = one ? `The model's image for ${which} didn't line up with it` : `The model's images for ${which} didn't line up with them`;
	return `${what}, so ${nothingSaved ? 'nothing was saved' : `${one ? "it wasn't" : "they weren't"} pasted`}.`;
}

/** Discards the held answers; their cost is logged, and their areas' marks stay to change and send again. */
export async function discardHeldAnswers(s: S, c: Composer) {
	const h = c.held;
	if (!h) return;
	c.busy = 'generate';
	c.error = '';
	try {
		for (const a of h.answers) await api.discardHeld(a.held.meta);
		for (const a of h.answers) URL.revokeObjectURL(a.url);
		c.held = null;
		if (h.message) {
			const { id, at, text, plan } = h.message;
			const cost = h.answers.reduce<number | null>((t, a) => (t === null || a.held.meta.costUsd === null ? null : t + a.held.meta.costUsd), 0);
			const meta = h.answers[0].held.meta;
			await s.change(c, (x) => change.addMessage(x, messageEntry(id, at, text, plan, meta, { result: null, costUsd: cost, error: `Discarded: ${h.reason.charAt(0).toLowerCase()}${h.reason.slice(1)}` }), stamp));
		}
		c.status = `Discarded the model's ${h.answers.length === 1 ? 'image' : 'images'}. The marks are still on #${h.from}: change them, or the image model, and Send again.`;
	} catch (e) {
		c.fail((e as Error).message);
	} finally {
		c.busy = '';
	}
}

/** Closing the model offer sends nothing; the message goes back in the text box. */
export function closeFallback(c: Composer) {
	c.fallback = null;
	if (c.pending && !c.pending.marked && !c.text) c.text = c.pending.text;
	c.pending = null;
}

/** Sends the pending message with a model picked from the offer, which becomes the session's image model. */
export async function pickFallback(s: S, c: Composer, id: string) {
	c.fallback = null;
	await s.change(c, (x) => change.setTarget(x, id));
	await send(s, c, id);
}

// ---------- A paid image that couldn't be saved ----------

function showUnsaved(s: S, c: Composer, result: UnsavedResult, message: string, messageId: string) {
	s.discardUnsaved(c);
	const base = outputBaseName(result.meta.title, result.meta.model, new Date());
	const images = result.images.map((img, i) => {
		const ext = sniffImage(img.bytes) ?? 'png';
		const blob = new Blob([img.bytes as Uint8Array<ArrayBuffer>], { type: MIME[ext] });
		return { url: URL.createObjectURL(blob), name: result.images.length === 1 ? `${base}.${ext}` : `${base}-${i + 1}.${ext}` };
	});
	c.unsaved = { result, message, messageId, images };
	c.fail(message);
}

export async function retrySave(s: S, c: Composer) {
	const unsaved = c.unsaved;
	if (!unsaved) return;
	c.busy = 'generate';
	c.error = '';
	c.status = 'Saving the image again…';
	try {
		const sidecar = await api.saveUnsaved(unsaved.result);
		s.discardUnsaved(c);
		await s.reloadItems(c);
		await s.change(c, (x) => change.resultSaved(change.updateMessage(x, unsaved.messageId, { error: null, result: sidecar.uid }), sidecar.uid));
		if (c.workspace === s.workspace) await s.reloadCards();
		c.status = `Saved ${plural(sidecar.files.length, 'image')} to the library folder.`;
	} catch (e) {
		c.fail(`Still couldn't save it: ${(e as Error).message} You can download it instead.`);
	} finally {
		c.busy = '';
	}
}

// ---------- Clean up ----------

/**
 * Rewrites the message in the text box with the cleanup model; nothing is sent to the image model. It is sent
 * the same images, in the same order, as the image request (cleanupInput). With a working image, that image is
 * image 1 and the reply is an instruction for what to change in it.
 */
export async function cleanUp(s: S, c: Composer) {
	const text = c.text.trim();
	const target = c.session.target;
	if (!text || !target) return;
	const stopper = (c.stopper = new AbortController());
	const stopped = 'Clean up stopped. Your message is unchanged.';
	c.busy = 'cleanup';
	c.startedAt = Date.now();
	c.error = '';
	c.status = 'Cleaning up your message…';
	try {
		const plan = s.nextMessage(c);
		const input = cleanupInput(plan);
		const refs: { id: string; preview: string }[] = [];
		for (const r of input.refs) {
			let preview = r.source === 'board' ? (c.previews[r.id] ?? '') : '';
			if (!preview) preview = await makePreview(await api.readImage(r.path, r.sha256 ?? undefined));
			if (r.source === 'board') c.previews[r.id] = preview;
			refs.push({ id: r.id, preview });
		}
		const chosen = c.session.cleanupModel || CLEANUP_CHAIN[0];
		const res = await withPaidFallback(
			c,
			'cleanup',
			isFreeModel(s, chosen),
			s.paidFallback.id,
			(o) =>
				api.cleanup({
					idea: text,
					refs,
					targetModel: target,
					cleanupModel: chosen,
					edit: input.edit,
					recipes: input.recipes,
					workspace: c.workspace,
					session: c.session.id,
					...o
				}),
			(why, auto) => sayPaidSwitch(s, c, why, auto),
			stopper.signal
		);
		// Checked before the result, so a reply that arrived as Stop was pressed isn't used either.
		if (stopper.signal.aborted) {
			c.status = stopped;
			return;
		}
		if (!res.ok) {
			const tried = res.attempts.map((a) => `${a.model}: ${a.error}`).join(' | ');
			c.fail(`${res.message} Your message is unchanged and nothing was paid for.${tried ? ` (${tried})` : ''}`);
			return;
		}
		const d = res.draft;
		// Only use the cleaned text if you haven't typed since pressing Clean up.
		if (c.text.trim() !== text) {
			c.status = 'You changed the message while it was being cleaned up, so the cleanup was not used.';
			return;
		}
		c.cleaned = { original: c.text, model: res.model, suggested: d.suggested, forCurrent: plan.working?.item.uid ?? null };
		c.text = d.prompt;
		if (d.title && !c.session.named) {
			await s.change(c, (x) => change.suggestTitle(x, d.title!));
			if (c.saved && c.workspace === s.workspace) await s.reloadCards();
		}
		const who = res.model !== chosen ? `${chosen} didn't answer, so ${res.model} cleaned it up. ` : '';
		const done = res.cached ? 'Cleaned up (same message as before, so the saved result was reused).' : 'Cleaned up. Edit it or Send.';
		const asks = d.questions.length ? ` The model asks: ${d.questions.join(' ')}` : '';
		c.status = `${who}${done}${asks}`;
		await refreshPreview(s, c);
	} catch (e) {
		if (stopper.signal.aborted) c.status = stopped;
		else c.fail((e as Error).message);
	} finally {
		c.busy = '';
		c.startedAt = null;
		c.stopper = null;
	}
}

export function undoCleanup(s: S, c: Composer) {
	if (!c.cleaned) return;
	c.text = c.cleaned.original;
	c.cleaned = null;
	c.status = 'Back to your own text.';
	refreshPreview(s, c);
}

// ---------- The session and its images ----------

/** Renames the session; throws for the dialog. A session you named is never renamed by a cleanup. */
export async function renameSession(s: S, c: Composer, title: string) {
	if (!c.saved) return;
	await changeOrThrow(c, (x) => change.setTitle(x, title, true));
	await s.reloadCards();
	c.status = `Renamed to ${c.session.title}.`;
}

/** Moves the session and its images to the trash together, forgets its open copy and goes to the Library. */
export async function trashSession(s: S, c: Composer) {
	if (!c.saved) return;
	const session = c.session;
	const { images } = await api.trashSession(session.workspace, session.id);
	s.composers.delete(session.id);
	if (s.cur === c) await goto(routes.library);
	await Promise.all([s.reloadCards(), s.trash.load()]);
	s.say(`Moved "${session.title || 'Untitled session'}" and its ${plural(images, 'image')} to the trash. Restore it from Trash.`);
}

/** Moves one image to the trash; if the next message worked on it, it works on the latest image left instead (or starts a new shot). */
export async function trashImage(s: S, c: Composer, item: SessionItem) {
	if (!c.saved) return;
	await api.trashResult(c.workspace, item.id);
	await s.reloadItems(c);
	const w = c.session.working;
	if (w.kind === 'image' && w.result === item.uid) {
		const latest = c.items.at(-1);
		c.marks = [];
		c.wholeImage = false;
		await s.change(c, (x) => change.steer(x, latest ? { kind: 'image', result: latest.uid } : { kind: 'new-shot' }, stamp()));
	}
	await Promise.all([s.reloadCards(), s.trash.load()]);
	c.status = `Moved image #${item.seq} to the trash.`;
	await refreshPreview(s, c);
}

/**
 * Starts a session in the current workspace from a recipe: a copy of the recipe, with its defaults
 * and Keep, and its starter message in the message box. The session's file is written straight away. Throws for
 * the dialog that started it.
 */
export async function startFromRecipe(s: S, recipe: Recipe) {
	const c = s.makeComposer(s.workspace);
	const created = await api.createSession(s.workspace, change.sessionFromRecipe(c.session, recipe));
	c.load(created, []);
	c.text = recipe.starter;
	s.composers.set(created.id, c);
	await goto(routes.session(created.id));
	await s.reloadCards();
	s.say(`Started a session from ${recipe.name} v${recipe.version} in ${s.currentWorkspace.name}.${recipe.starter.trim() ? ' Its starter message is in the message box.' : ''}`);
}

/** Adds an image to a session's board: the open one's page copy when it is open, else its file; null starts a new session. */
export async function putOnBoard(s: S, files: string[], label: string, target: string | null) {
	const info = await api.addOutputRef(s.workspace, files[0]);
	const ref = { id: info.id, path: info.path, label };
	if (target === null) {
		const c = s.makeComposer(s.workspace);
		c.session = change.addRef(c.session, ref);
		await s.ensureSession(c);
		s.say(`Started a new session with ${label} on its references.`);
		await goto(routes.session(c.key));
		return;
	}
	const open = s.composers.get(target);
	const title = open?.title ?? s.cards.find((x) => x.session.id === target)?.session.title ?? 'that session';
	if (open) {
		if (!(await s.change(open, (x) => change.addRef(x, ref)))) throw new Error(open.error);
	} else {
		const session = await api.getSession(s.workspace, target);
		const next = change.addRef(session, ref);
		if (next !== session) await api.saveSession(next);
	}
	await s.reloadCards();
	s.say(`Added ${label} to the references of ${title}.`);
}
