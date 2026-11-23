import { json } from '@sveltejs/kit';
import { emptyTrash, listTrash, trashSummary } from '#lib/server/library.ts';
import type { RequestHandler } from './$types';

/** What is in library/trash/: a summary and the deleted results, newest deletion first. */
export const GET: RequestHandler = async () => json({ ...(await trashSummary()), items: await listTrash() });

/** Permanently deletes everything in library/trash/. The page confirms first. */
export const DELETE: RequestHandler = async () => {
	try {
		return json(await emptyTrash());
	} catch (e) {
		return json({ error: (e as Error).message }, { status: 500 });
	}
};
