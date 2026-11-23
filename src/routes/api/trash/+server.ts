import { json } from '@sveltejs/kit';
import { emptyTrash, trashSummary } from '#lib/server/library.ts';
import type { RequestHandler } from './$types';

/** What is in library/trash/. */
export const GET: RequestHandler = async () => json(await trashSummary());

/** Permanently deletes everything in library/trash/. The page confirms first. */
export const DELETE: RequestHandler = async () => {
	try {
		return json(await emptyTrash());
	} catch (e) {
		return json({ error: (e as Error).message }, { status: 500 });
	}
};
