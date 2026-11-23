import type { CatalogModel, PriceLine, PriceSummary } from '../types';
import { openrouter } from './openrouter';

const TTL_MS = 60 * 60 * 1000;

let catalogCache: { at: number; models: CatalogModel[] } | null = null;
const priceCache = new Map<string, { at: number; lines: PriceLine[] }>();

export async function getCatalog(): Promise<CatalogModel[]> {
	if (catalogCache && Date.now() - catalogCache.at < TTL_MS) return catalogCache.models;
	const res = await openrouter<{ data: CatalogModel[] }>('/images/models', { timeoutMs: 30_000 });
	catalogCache = { at: Date.now(), models: res.data ?? [] };
	return catalogCache.models;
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
