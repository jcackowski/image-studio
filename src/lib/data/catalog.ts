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

let cleanupCache: { at: number; models: CleanupModelInfo[] } | null = null;

/**
 * Keeps models that read images and return schema-checked JSON, the two things cleanup needs.
 * The listing is filtered on OpenRouter's side too; this check guards against a filter being ignored.
 * Router entries (negative prices) are left out.
 */
export function toCleanupModels(data: ChatModel[]): CleanupModelInfo[] {
	return data.flatMap((m) => {
		if (typeof m.id !== 'string') return [];
		const inputs = Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities : [];
		const params = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
		if (!inputs.includes('image') || !params.includes('structured_outputs')) return [];
		const prompt = Number(m.pricing?.prompt);
		const completion = Number(m.pricing?.completion);
		if (!Number.isFinite(prompt) || !Number.isFinite(completion) || prompt < 0 || completion < 0) return [];
		return [
			{
				id: m.id,
				name: typeof m.name === 'string' ? m.name : m.id,
				free: m.id.endsWith(':free') || (prompt === 0 && completion === 0),
				pricing: { prompt, completion }
			}
		];
	});
}

export async function getCleanupCatalog(): Promise<CleanupModelInfo[]> {
	if (cleanupCache && Date.now() - cleanupCache.at < TTL_MS) return cleanupCache.models;
	const res = await openrouter<{ data: ChatModel[] }>('/models?input_modalities=image&supported_parameters=structured_outputs', { timeoutMs: 30_000 });
	const models = toCleanupModels(res.data ?? []).sort((a, b) => a.name.localeCompare(b.name));
	cleanupCache = { at: Date.now(), models };
	return models;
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
