import { json } from '@sveltejs/kit';
import { GENERATION_CHAIN } from '#lib/config.ts';
import { getCatalog } from '#lib/server/catalog.ts';
import { OpenRouterError } from '#lib/server/openrouter.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	try {
		const models = (await getCatalog()).map((m) => ({
			id: m.id,
			name: m.name,
			supported_parameters: m.supported_parameters
		}));
		return json({ models, chain: GENERATION_CHAIN });
	} catch (e) {
		const message = e instanceof OpenRouterError ? e.message : (e as Error).message;
		return json({ error: `Could not load the model catalog: ${message}` }, { status: 502 });
	}
};
