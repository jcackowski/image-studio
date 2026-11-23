import { json } from '@sveltejs/kit';
import { listLibrary, refInfo } from '#lib/server/library.ts';
import type { RequestHandler } from './$types';

/** Past results, newest first, with each one's references resolved for Reuse. */
export const GET: RequestHandler = async () => {
	const items = await listLibrary();
	const withRefs = await Promise.all(
		items.map(async (item) => ({
			...item,
			refs: (await Promise.all(item.refIds.map((id) => refInfo(id)))).filter((r) => r !== null)
		}))
	);
	return json({ items: withRefs });
};
