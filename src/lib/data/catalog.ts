import type { CatalogModel, CleanupModelInfo, PriceLine, PriceSummary } from '#lib/types.ts';
import { openrouter } from '#lib/data/openrouter.ts';

const TTL_MS = 60 * 60 * 1000;

let catalogCache: { at: number; models: CatalogModel[] } | null = null;
const priceCache = new Map<string, { at: number; lines: PriceLine[] }>();

export async function getCatalog(): Promise<CatalogModel[]> {
	if (catalogCache && Date.now() - catalogCache.at < TTL_MS) return catalogCache.models;
	const res = await openrouter<{ data: CatalogModel[] }>('/images/models', { timeoutMs: 30_000 });
	catalogCache = { at: Date.now(), models: res.data ?? [] };
	return catalogCache.models;
}

interface ChatModel {
	id?: unknown;
	name?: unknown;
	pricing?: { prompt?: unknown; completion?: unknown };
	architecture?: { input_modalities?: unknown };
	supported_parameters?: unknown;
}

let chatCache: { at: number; models: CleanupModelInfo[] } | null = null;

/**
 * Keeps models that return schema-checked JSON, which Clean up and Plan both need.
 * The listing is filtered on OpenRouter's side too; this check guards against a filter being ignored.
 * Router entries (negative prices) are left out.
 */
export function toChatModels(data: ChatModel[]): CleanupModelInfo[] {
	return data.flatMap((m) => {
		if (typeof m.id !== 'string') return [];
		const inputs = Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities : [];
		const params = Array.isArray(m.supported_parameters) ? m.supported_parameters.filter((p): p is string => typeof p === 'string') : [];
		if (!params.includes('structured_outputs')) return [];
		const prompt = Number(m.pricing?.prompt);
		const completion = Number(m.pricing?.completion);
		if (!Number.isFinite(prompt) || !Number.isFinite(completion) || prompt < 0 || completion < 0) return [];
		return [
			{
				id: m.id,
				name: typeof m.name === 'string' ? m.name : m.id,
				free: m.id.endsWith(':free') || (prompt === 0 && completion === 0),
				pricing: { prompt, completion },
				vision: inputs.includes('image'),
				params
			}
		];
	});
}

/** Every chat model that returns schema-checked JSON: the models Plan can use. */
export async function getChatCatalog(): Promise<CleanupModelInfo[]> {
	if (chatCache && Date.now() - chatCache.at < TTL_MS) return chatCache.models;
	const res = await openrouter<{ data: ChatModel[] }>('/models?supported_parameters=structured_outputs', { timeoutMs: 30_000 });
	const models = toChatModels(res.data ?? []).sort((a, b) => a.name.localeCompare(b.name));
	chatCache = { at: Date.now(), models };
	return models;
}

/** The request parameters a chat model accepts, or none when the listing can't be read. */
export async function chatParams(id: string): Promise<string[]> {
	try {
		return (await getChatCatalog()).find((m) => m.id === id)?.params ?? [];
	} catch {
		return [];
	}
}

export async function getModel(id: string): Promise<CatalogModel | undefined> {
	return (await getCatalog()).find((m) => m.id === id);
}

/** Pricing from the first listed provider endpoint. */
export async function getPriceLines(id: string): Promise<PriceLine[]> {
	const cached = priceCache.get(id);
	if (cached && Date.now() - cached.at < TTL_MS) return cached.lines;
	const res = await openrouter<{ endpoints?: { pricing?: PriceLine[] }[] }>(
		`/images/models/${id}/endpoints`,
		{ timeoutMs: 30_000 }
	);
	const lines = res.endpoints?.[0]?.pricing ?? [];
	priceCache.set(id, { at: Date.now(), lines });
	return lines;
}

export function summarizePrice(lines: PriceLine[], resolution?: string): PriceSummary {
	const out = lines.filter((l) => l.billable === 'output_image');
	const perImage = out.filter((l) => l.unit === 'image');
	if (perImage.length > 0) {
		const want = resolution?.toLowerCase();
		const exact = want ? perImage.find((l) => l.variant?.toLowerCase() === want) : undefined;
		const plain = perImage.find((l) => !l.variant);
		const pick = exact ?? plain ?? perImage.reduce((a, b) => (a.cost_usd <= b.cost_usd ? a : b));
		return { kind: 'per-image', usd: pick.cost_usd, variant: pick.variant };
	}
	const perToken = out.find((l) => l.unit === 'token');
	if (perToken) return { kind: 'per-token', usdPerToken: perToken.cost_usd };
	return { kind: 'unknown' };
}

/** Prices for many models, a few requests at a time. */
export async function getPrices(ids: string[], resolution?: string): Promise<Record<string, PriceSummary>> {
	const out: Record<string, PriceSummary> = {};
	const queue = [...ids];
	const worker = async () => {
		for (let id = queue.shift(); id; id = queue.shift()) {
			try {
				out[id] = summarizePrice(await getPriceLines(id), resolution);
			} catch {
				out[id] = { kind: 'unknown' };
			}
		}
	};
	await Promise.all(Array.from({ length: 6 }, worker));
	return out;
}
