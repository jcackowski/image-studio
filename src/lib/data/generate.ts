import { DEFAULTS, GENERATION_CHAIN } from '#lib/config.ts';
import { FORMATS } from '#lib/types.ts';
import type { Point } from '#lib/marks.ts';
import type { Crop } from '#lib/marked-crops.ts';
import type { Box } from '#lib/paste-back.ts';
import type {
	Attempt,
	CatalogModel,
	Draft,
	FallbackOption,
	GenerateResult,
	ImageBytes,
	KeepEntry,
	MarkedUse,
	Missed,
	OutputSidecar,
	Preview,
	RecipeUse,
	UiChoices,
	UnsavedResult,
	UsageEntry,
	Workspace
} from '#lib/types.ts';
import type { KeepPlan } from '#lib/request-plan.ts';
import { buildRequest, type BuildResult } from '#lib/data/build-request.ts';
import { getCatalog, getPrices } from '#lib/data/catalog.ts';
import { apiKey } from '#lib/data/context.ts';
import { base64ToBytes, findResult, listAllResults, newShot, refDataUrl, saveOutputs } from '#lib/data/library.ts';
import { getSession } from '#lib/data/sessions.ts';
import { requireWorkspace } from '#lib/data/workspaces.ts';
import { fallbackTitle } from '#lib/slug.ts';
import { recordUsage } from '#lib/data/usage.ts';
import { OpenRouterError, openrouter } from '#lib/data/openrouter.ts';

export interface GenerateInput {
	idea: string;
	draft: Draft;
	ui: UiChoices;
	refIds: string[];
	/** How many of `refIds` lead the request in their given order: 2 for marked changes (the image and its guide), else 0. */
	lead: number;
	cleanupModel: string | null;
	/** First model to try. A model outside the chain is tried on its own. */
	model: string;
	/** The result being refined (its uid), recorded so the new one joins its shot. */
	parentId?: string | null;
	/** The workspace the new result is saved in. A refined result always goes in its parent's workspace. */
	workspace: string;
	/** The session the new result belongs to; it must be in the result's workspace. */
	session: string;
	/** The recipe lines sent after the prompt (see keepPlan), if any. */
	keepPlan?: KeepPlan;
	/** Aspects kept and where from, stored on the result as sent. */
	keep?: KeepEntry[];
	/** Recipes that were on, stored on the result as sent. */
	recipes?: RecipeUse[];
	/**
	 * For marked changes: the areas, each crop to send, the chains they go in (chains at the same time, a chain's crops
	 * one after another; see marked-crops.ts), and how to cut the crops and paste the answers (client/paste-back.ts).
	 */
	marked?: { areas: Point[][]; notes: string[]; note: string; crops: CropSend[]; chains: number[][]; paster: CropPaster };
}

/** One request of a marked change: its crop (`box` in pixels, `share` as 0 to 1), shape, resolution and prompt. */
export interface CropSend extends Crop {
	share: Box;
	prompt: string;
}

/**
 * Cuts each crop from the image worked on as it is when its request goes (with earlier answers in its chain pasted),
 * as data URLs of the crop and its guide, sent as images 1 and 2; pastes an answer back (false when it doesn't line
 * up); and gives the image with every pasted answer (null when none was).
 */
export interface CropPaster {
	cut(i: number): Promise<{ image: string; guide: string }>;
	paste(i: number, answer: Uint8Array): Promise<boolean>;
	result(): Promise<Uint8Array | null>;
}

/** What an estimate needs: a request as it would be sent, without where its result would go. */
export type PreviewInput = Omit<GenerateInput, 'session' | 'keep' | 'recipes' | 'marked'>;


interface ImagesResponse {
	data?: { b64_json?: string; url?: string; media_type?: string }[];
	usage?: { cost?: number; total_tokens?: number };
}

function chainFrom(model: string): string[] {
	const i = GENERATION_CHAIN.indexOf(model);
	return i === -1 ? [model] : GENERATION_CHAIN.slice(i);
}

async function findModel(id: string): Promise<CatalogModel> {
	const m = (await getCatalog()).find((x) => x.id === id);
	if (!m) throw new Error(`Model ${id} is not in the OpenRouter image catalog.`);
	return m;
}

async function loadRefs(ids: string[]) {
	return Promise.all(ids.map(async (id) => ({ id, url: await refDataUrl(id) })));
}

/** `rules` are the workspace's, read when the request is built so an edit applies to the next one. */
function build(model: CatalogModel, input: PreviewInput, refs: { id: string; url: string }[], rules: string[]): BuildResult {
	return buildRequest({
		model,
		draft: input.draft,
		refs,
		lead: input.lead,
		ui: input.ui,
		defaults: DEFAULTS,
		keep: input.keepPlan,
		rules
	});
}

/**
 * The workspace a new result goes in: its parent's when the parent still exists (trashed or not), otherwise
 * the chosen one. Its rules are the ones the request is sent with.
 */
async function placement(input: PreviewInput): Promise<{ workspace: Workspace; parent: OutputSidecar | null }> {
	const parent = input.parentId ? await findResult(input.parentId) : null;
	return { workspace: await requireWorkspace(parent?.workspace ?? input.workspace), parent };
}

/** What a send would cost at `resolution`: the listed price per image, or the average of past images. */
async function estimateAt(model: string, resolution: string | undefined): Promise<{ usd: number; basis: string } | null> {
	const price = (await getPrices([model], resolution))[model];
	return price.kind === 'per-image' ? { usd: price.usd, basis: 'listed per-image price' } : await pastAverage(model, resolution);
}

/**
 * The request as Send would build it and what it would cost. For marked changes `crops` are the resolutions of the
 * crops it would send, one image each.
 */
export async function preview(input: PreviewInput, crops: { resolution: string | null }[] | null = null): Promise<Preview> {
	const model = await findModel(input.model);
	const { workspace } = await placement(input);
	// Placeholder URLs: the preview only needs the ordering, not the image bytes.
	const refs = input.refIds.map((id) => ({ id, url: '' }));
	const r = build(model, input, refs, workspace.rules);
	const price = (await getPrices([model.id], r.settings.resolution))[model.id];
	const parts = await Promise.all((crops ?? [{ resolution: null }]).map((c) => estimateAt(model.id, c.resolution ?? r.settings.resolution)));
	const known = parts.every((p) => p !== null);
	return {
		model: model.id,
		modelName: model.name,
		prompt: r.prompt,
		settings: r.settings,
		adjustments: r.adjustments,
		usedRefIds: r.usedRefIds,
		droppedRefIds: r.droppedRefIds,
		price,
		estimate: known ? { usd: parts.reduce((a, p) => a + p!.usd, 0), basis: parts[0]!.basis, images: parts.length } : null
	};
}

/** Per-token models: the average actual cost of past images from the same model and resolution. */
async function pastAverage(model: string, resolution?: string): Promise<{ usd: number; basis: string } | null> {
	const costs = (await listAllResults())
		.filter((s) => s.model === model && s.settings.resolution === resolution && typeof s.costUsd === 'number')
		.map((s) => s.costUsd! / Math.max(1, s.marked?.crops.length ?? s.files.length));
	if (costs.length === 0) return null;
	const avg = costs.reduce((a, b) => a + b, 0) / costs.length;
	return { usd: avg, basis: `average of ${costs.length} past image${costs.length === 1 ? '' : 's'}` };
}

async function decodeImage(img: NonNullable<ImagesResponse['data']>[number]) {
	if (img.b64_json) return { bytes: base64ToBytes(img.b64_json), mediaType: img.media_type };
	if (img.url?.startsWith('data:')) {
		const [, b64] = img.url.split(',', 2);
		return { bytes: base64ToBytes(b64), mediaType: img.media_type };
	}
	if (img.url) {
		const res = await fetch(img.url, { signal: AbortSignal.timeout(120_000) });
		if (!res.ok) throw new Error(`Could not download the generated image (HTTP ${res.status}).`);
		return { bytes: new Uint8Array(await res.arrayBuffer()), mediaType: img.media_type };
	}
	throw new Error('OpenRouter returned an image with no data.');
}

/** A paid call's model, cost and tokens, as its usage line records them. */
interface Charge {
	model: string;
	costUsd: number | null;
	tokens: number | null;
}

/** The usage line for a paid image: linked to its result, or to none when it wasn't saved. */
function spent(meta: UnsavedResult['meta'], charge: Charge, resultId: string | null, at: string): UsageEntry {
	return {
		format: FORMATS.usage,
		at,
		kind: 'image',
		model: charge.model,
		costUsd: charge.costUsd,
		tokens: charge.tokens,
		workspace: meta.workspace,
		session: meta.session,
		resultId,
		parentId: meta.parentId,
		title: meta.title
	};
}

/** Nothing missed: every send that isn't a marked change, and a marked change whose areas were all pasted. */
const NONE_MISSED: Missed = { areas: [], held: [] };

type Saved = Extract<GenerateResult, { kind: 'done' | 'unsaved' }>;

/**
 * Saves a paid image and logs what it cost, one usage line per paid request (`charges`; the result's own model and
 * cost when there was one request). If it can't be written to the folder, the spend is still logged and the image
 * is handed back to keep in the page.
 */
async function saveResult(held: UnsavedResult, attempts: Attempt[], missed: Missed, charges: Charge[] = [held.meta]): Promise<Saved> {
	let sidecar;
	try {
		sidecar = await saveOutputs(held.images, held.meta, held.raw);
	} catch (e) {
		const at = new Date().toISOString();
		for (const c of charges) await recordUsage(spent(held.meta, c, null, at));
		const cost = held.meta.costUsd;
		const billed = cost === null ? 'and billed' : `and billed $${cost.toFixed(4)}`;
		const message = `The image was made ${billed}, but it could not be saved to the library folder: ${(e as Error).message}`;
		attempts.push({ model: held.meta.model, error: message });
		return { kind: 'unsaved', message, unsaved: held, missed, attempts };
	}
	for (const c of charges) await recordUsage(spent(held.meta, c, sidecar.uid, sidecar.createdAt));
	return { kind: 'done', sidecar, missed, attempts };
}

/** Discards a marked change's held answer (see Missed) without saving it; what it cost is still logged. */
export async function discardHeld(meta: UnsavedResult['meta']): Promise<void> {
	await recordUsage(spent(meta, meta, null, new Date().toISOString()));
}

async function fallbackOptions(input: GenerateInput, exclude: string[], rules: string[]): Promise<FallbackOption[]> {
	const catalog = await getCatalog();
	const candidates = catalog.filter(
		(m) => !exclude.includes(m.id) && (m.architecture?.output_modalities ?? ['image']).includes('image')
	);
	const refs = input.refIds.map((id) => ({ id, url: '' }));
	const built = candidates.map((m) => ({ m, r: build(m, input, refs, rules) }));
	const prices = await getPrices(candidates.map((m) => m.id), input.ui.resolution);
	return built
		.map(({ m, r }) => ({
			id: m.id,
			name: m.name,
			price: prices[m.id],
			adjustments: r.adjustments,
			droppedRefIds: r.droppedRefIds
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** One request sent down the model chain: the images and what made them, or why every model failed. */
type Tried =
	| { ok: true; images: ImageBytes[]; built: BuildResult; charge: Charge }
	/** `terminal` is the error that stopped the chain (no point trying another model), or null when it ran out. */
	| { ok: false; terminal: string | null };

/** Sends the request to each model in the chain from `input.model` until one returns an image. */
async function runChain(input: PreviewInput, refs: { id: string; url: string }[], rules: string[], attempts: Attempt[], tried: string[]): Promise<Tried> {
	for (const id of chainFrom(input.model)) {
		if (!tried.includes(id)) tried.push(id);
		let model: CatalogModel;
		try {
			model = await findModel(id);
		} catch (e) {
			attempts.push({ model: id, error: (e as Error).message });
			continue;
		}
		const r = build(model, input, refs, rules);
		try {
			const res = await openrouter<ImagesResponse>('/images', {
				key: apiKey(),
				body: r.body,
				timeoutMs: 300_000
			});
			if (!res.data?.length) throw new OpenRouterError(200, 'transient', 'No images were returned.');
			const images = await Promise.all(res.data.map(decodeImage));
			const charge = {
				model: id,
				costUsd: typeof res.usage?.cost === 'number' ? res.usage.cost : null,
				tokens: typeof res.usage?.total_tokens === 'number' ? res.usage.total_tokens : null
			};
			return { ok: true, images, built: r, charge };
		} catch (e) {
			const err = e instanceof OpenRouterError ? e : new OpenRouterError(0, 'terminal', (e as Error).message);
			attempts.push({ model: id, error: `${err.message} ${err.detail}`.trim() });
			if (err.kind === 'terminal') return { ok: false, terminal: err.message };
		}
	}
	return { ok: false, terminal: null };
}

/** The total of several costs, or null when any is unknown. */
function total(values: (number | null)[]): number | null {
	return values.every((v) => v !== null) ? values.reduce<number>((a, v) => a + v!, 0) : null;
}

/** Where a new result goes and what it is called, shared by every request of a send. */
interface Target {
	input: GenerateInput;
	workspace: string;
	shot: string;
	parentId: string | null;
	/** The settings of the image worked on, which a marked change keeps (each crop's own are in its MarkedCrop). */
	parentSettings: Record<string, string> | null;
}

/** A result's record before it is saved, for a request built as `built` and charged `charge`. */
function metaFor(t: Target, built: BuildResult, charge: Charge, marked: MarkedUse | null, prompt = built.prompt): UnsavedResult['meta'] {
	const { input } = t;
	return {
		format: FORMATS.record,
		parentId: t.parentId,
		shot: t.shot,
		title: input.draft.title || fallbackTitle(input.idea || prompt),
		idea: input.idea,
		prompt,
		model: charge.model,
		settings: built.settings,
		refIds: built.usedRefIds,
		keep: input.keep ?? [],
		recipes: input.recipes ?? [],
		marked,
		imported: null,
		cleanupModel: input.cleanupModel,
		costUsd: charge.costUsd,
		tokens: charge.tokens,
		workspace: t.workspace,
		session: input.session,
		trashedAt: null,
		trashedWithWorkspace: false,
		trashedWithSession: false
	};
}

/** When nothing could be made: the error that stopped it, or other models to try when the usual chain ran out. */
async function nothingMade(input: GenerateInput, terminal: string | null, attempts: Attempt[], tried: string[], rules: string[]): Promise<GenerateResult> {
	if (terminal) return { kind: 'error', message: terminal, attempts };
	// Only offer other models when the configured chain itself ran out.
	if (!GENERATION_CHAIN.includes(input.model)) return { kind: 'error', message: 'That model failed too.', attempts };
	return { kind: 'fallback', options: await fallbackOptions(input, tried, rules), attempts };
}

export async function generate(input: GenerateInput): Promise<GenerateResult> {
	const attempts: Attempt[] = [];
	// Checked before anything is paid for, so an unknown workspace or session costs nothing.
	const { workspace: ws, parent } = await placement(input);
	// A refined result joins its parent's shot; otherwise it starts a new one.
	const target: Target = { input, workspace: ws.id, shot: parent ? parent.shot : newShot(), parentId: parent ? parent.uid : null, parentSettings: parent?.settings ?? null };
	await getSession(ws.id, input.session);
	const refs = await loadRefs(input.refIds);
	const tried: string[] = [];

	if (input.marked) return generateMarked(target, input.marked, refs, ws.rules, attempts, tried);

	const t = await runChain(input, refs, ws.rules, attempts, tried);
	if (!t.ok) return nothingMade(input, t.terminal, attempts, tried, ws.rules);
	return saveResult({ images: t.images, raw: [], meta: metaFor(target, t.built, t.charge, null) }, attempts, NONE_MISSED);
}

/**
 * Marked changes: every crop sent at once, each with its crop and guide as images 1 and 2 (in place of the image
 * worked on and its whole guide) and the references after them, at the crop's shape and resolution, each down the
 * model chain on its own. The answers that line up are pasted into the image worked on and saved as one result, with
 * one usage line per request; the areas that failed or didn't line up are returned in `missed`, with the paid answers
 * that didn't line up held unsaved. Failed requests aren't billed by OpenRouter, so they log nothing.
 */
async function generateMarked(
	target: Target,
	marked: NonNullable<GenerateInput['marked']>,
	refs: { id: string; url: string }[],
	rules: string[],
	attempts: Attempt[],
	tried: string[]
): Promise<GenerateResult> {
	const { input } = target;
	const { crops, paster } = marked;
	const tries: Tried[] = [];
	/** Crops whose answers were pasted, and whose answers didn't line up (every paid answer, once pasting breaks). */
	const pasted: number[] = [];
	const misfit: number[] = [];
	/** Why crops weren't sent: their crop couldn't be cut, or pasting broke before their turn. */
	const unsent = new Map<number, string>();
	/** Set when cutting or pasting throws; nothing more is sent after it, and nothing is pasted. */
	let broken: string | null = null;
	const send = async (i: number) => {
		if (broken !== null) {
			unsent.set(i, `it wasn't sent: ${broken}`);
			return;
		}
		const c = crops[i];
		let cut: { image: string; guide: string };
		try {
			cut = await paster.cut(i);
		} catch (e) {
			broken = `its crop couldn't be cut: ${(e as Error).message}`;
			attempts.push({ model: input.model, error: broken });
			unsent.set(i, broken);
			return;
		}
		const cropInput: PreviewInput = {
			...input,
			draft: { ...input.draft, prompt: c.prompt, suggested: {} },
			ui: { ...(c.aspect ? { aspect_ratio: c.aspect } : {}), ...(c.resolution ? { resolution: c.resolution } : {}) }
		};
		const cropRefs = refs.map((r, k) => (k === 0 ? { id: r.id, url: cut.image } : k === 1 ? { id: r.id, url: cut.guide } : r));
		const t = await runChain(cropInput, cropRefs, rules, attempts, tried);
		tries[i] = t;
		if (!t.ok) return;
		if (broken === null) {
			try {
				if (await paster.paste(i, t.images[0].bytes)) {
					pasted.push(i);
					return;
				}
			} catch (e) {
				broken = `the answers couldn't be pasted: ${(e as Error).message}`;
				attempts.push({ model: input.model, error: broken });
			}
		}
		misfit.push(i);
	};
	await Promise.all(
		marked.chains.map(async (chain) => {
			for (const i of chain) await send(i);
		})
	);
	// Once pasting broke, the image built so far isn't trusted: every paid answer is held instead.
	const bytes = broken === null ? await paster.result() : null;
	if (broken !== null) misfit.push(...pasted.splice(0));

	const missed: Missed = { areas: [], held: [] };
	crops.forEach((c, i) => {
		const t = tries[i];
		const notSent = unsent.get(i);
		if (notSent) missed.areas.push({ areas: c.areas, reason: notSent });
		else if (!t.ok) missed.areas.push({ areas: c.areas, reason: t.terminal ?? 'every model tried failed' });
		else if (misfit.includes(i)) {
			missed.areas.push({ areas: c.areas, reason: "the model's image didn't line up with it" });
			missed.held.push({ images: [t.images[0]], raw: [], meta: metaFor(target, t.built, t.charge, null, c.prompt) });
		}
	});

	const used = [...pasted].sort((a, b) => a - b).flatMap((i) => {
		const t = tries[i];
		return t.ok ? [{ crop: crops[i], t }] : [];
	});
	if (!bytes || used.length === 0) {
		if (missed.held.length) {
			const message = "None of the marked areas could be pasted, so nothing was saved: the model's images didn't line up with them.";
			return { kind: 'notPasted', message, missed, attempts };
		}
		const terminal = tries.find((t): t is Extract<Tried, { ok: false }> => t !== undefined && !t.ok && t.terminal !== null)?.terminal ?? broken;
		return nothingMade(input, terminal, attempts, tried, rules);
	}

	const first = used[0].t;
	const charges = used.map((u) => u.t.charge);
	const use: MarkedUse = {
		areas: marked.areas,
		notes: marked.notes,
		note: marked.note,
		kept: 'areas',
		crops: used.map(({ crop, t }) => ({ areas: crop.areas, box: crop.share, model: t.charge.model, settings: t.built.settings, costUsd: t.charge.costUsd }))
	};
	const charge: Charge = { model: first.charge.model, costUsd: total(charges.map((c) => c.costUsd)), tokens: total(charges.map((c) => c.tokens)) };
	const prompt = used.map((u) => u.t.built.prompt).join('\n\n');
	// The result is the image worked on with the areas pasted in, so it keeps that image's shape and size settings.
	const meta = { ...metaFor(target, first.built, charge, use, prompt), settings: target.parentSettings ?? first.built.settings };
	return saveResult({ images: [{ bytes, mediaType: 'image/png' }], raw: used.map((u) => u.t.images[0]), meta }, attempts, missed, charges);
}
