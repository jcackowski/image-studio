import { json } from '@sveltejs/kit';
import { computeSeries } from '#lib/series.ts';
import { listLibrary, refInfo, trashResult } from '#lib/server/library.ts';
import type { LibraryItem } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/** Past results, newest first, with references resolved for Reuse and series numbers for history. */
export const GET: RequestHandler = async () => {
	const items = await listLibrary();
	const series = computeSeries(items);
	const out: LibraryItem[] = await Promise.all(
		items.map(async (item) => ({
			...item,
			...series.get(item.id)!,
			refs: (await Promise.all(item.refIds.map((id) => refInfo(id)))).filter((r) => r !== null)
		}))
	);
	return json({ items: out });
};

/** Moves one result to library/trash/. Body: { id } */
export const DELETE: RequestHandler = async ({ request }) => {
	try {
		const { id } = (await request.json()) as { id?: string };
		if (!id) return json({ error: 'Missing result id.' }, { status: 400 });
		await trashResult(id);
		return json({ trashed: id });
	} catch (e) {
		return json({ error: (e as Error).message }, { status: 400 });
	}
};
