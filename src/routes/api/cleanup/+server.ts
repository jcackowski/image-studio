import { json } from '@sveltejs/kit';
import { getModel } from '#lib/server/catalog.ts';
import { cleanup } from '#lib/server/cleanup.ts';
import type { Draft } from '#lib/types.ts';
import type { RequestHandler } from './$types';

interface Body {
	idea: string;
	refs: { id: string; preview: string }[];
	targetModel: string;
	instructions?: string;
	previous?: Draft;
}

export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json()) as Body;
	if (!body.idea?.trim() && !body.refs?.length) {
		return json({ error: 'Type an idea or add at least one reference.' }, { status: 400 });
	}
	if ((body.refs ?? []).some((r) => !/^data:image\/(jpeg|png|webp);base64,/.test(r.preview))) {
		return json({ error: 'Reference previews must be image data URLs.' }, { status: 400 });
	}
	let target;
	try {
		target = await getModel(body.targetModel);
	} catch (e) {
		return json({ error: `Could not load the model catalog: ${(e as Error).message}` }, { status: 502 });
	}
	if (!target) return json({ error: `Unknown image model ${body.targetModel}.` }, { status: 400 });

	const result = await cleanup({
		idea: body.idea ?? '',
		refs: (body.refs ?? []).map((r) => ({ id: r.id, url: r.preview })),
		target,
		instructions: body.instructions,
		previous: body.previous
	});
	return json(result, { status: result.ok ? 200 : 502 });
};
