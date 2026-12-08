import type { ClientInit } from '@sveltejs/kit/hooks';
import { repairAppCache } from '#lib/client/repair-cache.ts';

export const init: ClientInit = async () => {
	// Runs before any view loads. A bad copy may already have been used by the scripts that started this page, so
	// after replacing one the page starts again with the good copies instead of going on.
	if ((await repairAppCache().catch(() => 0)) > 0) {
		location.reload();
		await new Promise(() => {});
	}
};
