import { json } from '@sveltejs/kit';
import { deleteForever, restoreResult } from '#lib/server/library.ts';
import type { RequestHandler } from './$types';

/** POST /api/trash/restore or /api/trash/delete with { id }: one trashed result at a time. */
export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const { id } = (await request.json()) as { id?: string };
		if (!id) return json({ error: 'Missing result id.' }, { status: 400 });
		if (params.action === 'restore') await restoreResult(id);
		else if (params.action === 'delete') await deleteForever(id);
		else return json({ error: 'Unknown action.' }, { status: 404 });
		return json({ ok: true, id });
	} catch (e) {
		return json({ error: (e as Error).message }, { status: 400 });
	}
};
