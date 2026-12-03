import { DEFAULTS, GENERATION_CHAIN } from '#lib/config.ts';
import { FORMATS } from '#lib/types.ts';
import type { Point } from '#lib/marks.ts';
import type {
	Attempt,
	CatalogModel,
	Draft,
	FallbackOption,
	GenerateResult,
	ImageBytes,
	KeepEntry,
	MarkedUse,
	OutputSidecar,
	Preview,
	RecipeUse,
	UiChoices,
	UnsavedResult,
	ChooseViews,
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
	/** For marked changes: the areas, and how to take only them from an image the model returns (client/paste-back.ts). */
	marked?: { areas: Point[][]; notes: string[]; note: string; paste: PasteMarked };
}

/**
 * The model's image with only the marked areas taken into the image worked on ('areas'), or, when it doesn't line
 * up, those areas pasted from it after fitting it over the image worked on ('misaligned'), for you to choose.
 */
export type Pasted =
	| { kind: 'areas'; bytes: Uint8Array }
	/** `fitted` and `differences` are only for comparing: the model's image lined up with the image worked on, and where it differs. */
	| { kind: 'misaligned'; pasted: Uint8Array; fitted: Uint8Array; differences: Uint8Array };

/** Takes only the marked areas from the model's image (client/paste-back.ts). */
export type PasteMarked = (image: Uint8Array) => Promise<Pasted>;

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

export async function preview(input: PreviewInput): Promise<Preview> {
	const model = await findModel(input.model);
	const { workspace } = await placement(input);
	// Placeholder URLs: the preview only needs the ordering, not the image bytes.
	const refs = input.refIds.map((id) => ({ id, url: '' }));
	const r = build(model, input, refs, workspace.rules);
	const price = (await getPrices([model.id], r.settings.resolution))[model.id];
	return {
		model: model.id,
		modelName: model.name,
		prompt: r.prompt,
		settings: r.settings,
		adjustments: r.adjustments,
		usedRefIds: r.usedRefIds,
		droppedRefIds: r.droppedRefIds,
		price,
		estimate: price.kind === 'per-image' ? { usd: price.usd, basis: 'listed per-image price' } : await pastAverage(model.id, r.settings.resolution)
	};
}

/** Per-token models: the average actual cost of past images from the same model and resolution. */
async function pastAverage(model: string, resolution?: string): Promise<Preview['estimate']> {
	const costs = (await listAllResults())
		.filter((s) => s.model === model && s.settings.resolution === resolution && typeof s.costUsd === 'number')
		.map((s) => s.costUsd! / Math.max(1, s.files.length));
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

/**
 * For marked changes, the model's images with only the marked areas taken into the image worked on, and the model's
 * own images to keep beside them; or, when any of them doesn't line up, both ways of using them, to choose between.
 */
type PastedBack =
	| { kind: 'saved'; images: ImageBytes[]; raw: ImageBytes[]; use: MarkedUse | null }
	| { kind: 'choose'; pasted: ImageBytes[]; whole: ImageBytes[]; views: ChooseViews; sent: Omit<MarkedUse, 'kept'> };

async function pasteBack(images: ImageBytes[], marked: GenerateInput['marked']): Promise<PastedBack> {
	if (!marked) return { kind: 'saved', images, raw: [], use: null };
	const sent = { areas: marked.areas, notes: marked.notes, note: marked.note };
	let pasted: Pasted[];
	try {
		pasted = await Promise.all(images.map((img) => marked.paste(img.bytes)));
	} catch {
		// The image is paid for by now, so a paste that fails for any reason keeps the model's image rather than losing it.
		return { kind: 'saved', images, raw: [], use: { ...sent, kept: 'whole' } };
	}
	const png = (p: Pasted): ImageBytes => ({ bytes: p.kind === 'areas' ? p.bytes : p.pasted, mediaType: 'image/png' });
	const off = pasted.find((p) => p.kind === 'misaligned');
	if (off) {
		const views = { fitted: { bytes: off.fitted, mediaType: 'image/png' }, differences: { bytes: off.differences, mediaType: 'image/png' } };
		return { kind: 'choose', pasted: pasted.map(png), whole: images, views, sent };
	}
	return { kind: 'saved', images: pasted.map(png), raw: images, use: { ...sent, kept: 'areas' } };
}

/** The usage line for a paid image: linked to its result, or to none when it wasn't saved. */
function spent(meta: UnsavedResult['meta'], resultId: string | null, at: string): UsageEntry {
	return {
		format: FORMATS.usage,
		at,
		kind: 'image',
		model: meta.model,
		costUsd: meta.costUsd,
		tokens: meta.tokens,
		workspace: meta.workspace,
		session: meta.session,
		resultId,
		parentId: meta.parentId,
		title: meta.title
	};
}

type Saved = Extract<GenerateResult, { kind: 'done' | 'unsaved' }>;

/**
 * Saves a paid image and logs what it cost. If it can't be written to the folder, the spend is still logged and
 * the image is handed back to keep in the page.
 */
async function saveResult(held: UnsavedResult, attempts: Attempt[]): Promise<Saved> {
	let sidecar;
	try {
		sidecar = await saveOutputs(held.images, held.meta, held.raw);
	} catch (e) {
		await recordUsage(spent(held.meta, null, new Date().toISOString()));
		const cost = held.meta.costUsd;
		const billed = cost === null ? 'and billed' : `and billed $${cost.toFixed(4)}`;
		const message = `The image was made ${billed}, but it could not be saved to the library folder: ${(e as Error).message}`;
		attempts.push({ model: held.meta.model, error: message });
		return { kind: 'unsaved', message, unsaved: held, attempts };
	}
	await recordUsage(spent(held.meta, sidecar.uid, sidecar.createdAt));
	return { kind: 'done', sidecar, attempts };
}

/** Saves the way of using a marked change's image that you chose (see generate's 'choose' result). */
export function saveChosen(held: UnsavedResult): Promise<Saved> {
	return saveResult(held, []);
}

/** Discards a marked change's image without saving it; what it cost is still logged. */
export async function discardChosen(meta: UnsavedResult['meta']): Promise<void> {
	await recordUsage(spent(meta, null, new Date().toISOString()));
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

export async function generate(input: GenerateInput): Promise<GenerateResult> {
	const attempts: Attempt[] = [];
	// Checked before anything is paid for, so an unknown workspace or session costs nothing.
	const { workspace: ws, parent } = await placement(input);
	const workspace = ws.id;
	// A refined result joins its parent's shot; otherwise it starts a new one.
	const shot = parent ? parent.shot : newShot();
	const parentId = parent ? parent.uid : null;
	await getSession(workspace, input.session);
	const refs = await loadRefs(input.refIds);
	const tried: string[] = [];

	for (const id of chainFrom(input.model)) {
		tried.push(id);
		let model: CatalogModel;
		try {
			model = await findModel(id);
		} catch (e) {
			attempts.push({ model: id, error: (e as Error).message });
			continue;
		}
		const r = build(model, input, refs, ws.rules);
		try {
			const res = await openrouter<ImagesResponse>('/images', {
				key: apiKey(),
				body: r.body,
				timeoutMs: 300_000
			});
			if (!res.data?.length) throw new OpenRouterError(200, 'transient', 'No images were returned.');
			const back = await pasteBack(await Promise.all(res.data.map(decodeImage)), input.marked);
			const meta: UnsavedResult['meta'] = {
				format: FORMATS.record,
				parentId,
				shot,
				title: input.draft.title || fallbackTitle(input.idea || r.prompt),
				idea: input.idea,
				prompt: r.prompt,
				model: id,
				settings: r.settings,
				refIds: r.usedRefIds,
				keep: input.keep ?? [],
				recipes: input.recipes ?? [],
				marked: back.kind === 'saved' ? back.use : null,
				imported: null,
				cleanupModel: input.cleanupModel,
				costUsd: typeof res.usage?.cost === 'number' ? res.usage.cost : null,
				tokens: typeof res.usage?.total_tokens === 'number' ? res.usage.total_tokens : null,
				workspace,
				session: input.session,
				trashedAt: null,
				trashedWithWorkspace: false,
				trashedWithSession: false
			};
			if (back.kind === 'choose') {
				// Nothing is saved or logged yet: that waits for your choice (saveChosen or discardChosen).
				return {
					kind: 'choose',
					pasted: { images: back.pasted, raw: back.whole, meta: { ...meta, marked: { ...back.sent, kept: 'areas' } } },
					whole: { images: back.whole, raw: [], meta: { ...meta, marked: { ...back.sent, kept: 'whole' } } },
					views: back.views,
					attempts
				};
			}
			return await saveResult({ images: back.images, raw: back.raw, meta }, attempts);
		} catch (e) {
			const err = e instanceof OpenRouterError ? e : new OpenRouterError(0, 'terminal', (e as Error).message);
			attempts.push({ model: id, error: `${err.message} ${err.detail}`.trim() });
			if (err.kind === 'terminal') return { kind: 'error', message: err.message, attempts };
		}
	}

	// Only offer other models when the configured chain itself ran out.
	if (!GENERATION_CHAIN.includes(input.model)) {
		return { kind: 'error', message: 'That model failed too.', attempts };
	}
	return { kind: 'fallback', options: await fallbackOptions(input, tried, ws.rules), attempts };
}
