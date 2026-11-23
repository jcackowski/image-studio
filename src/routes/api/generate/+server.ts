import { json } from '@sveltejs/kit';
import { generate, preview, type GenerateInput } from '#lib/server/generate.ts';
import type { RequestHandler } from './$types';

/** `{ dryRun: true }` returns the exact request summary and price without spending anything. */
export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json()) as GenerateInput & { dryRun?: boolean };
	if (!body.draft?.prompt && !body.promptOverride) return json({ error: 'There is no prompt to send.' }, { status: 400 });
	if (!body.model) return json({ error: 'No model chosen.' }, { status: 400 });
	try {
		if (body.dryRun) return json(await preview(body));
		return json(await generate(body));
	} catch (e) {
		return json({ kind: 'error', message: (e as Error).message, attempts: [] }, { status: 500 });
	}
};
