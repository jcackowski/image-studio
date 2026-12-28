import type { ClientInit } from '@sveltejs/kit/hooks';
import { preloadCode } from '$app/navigation';
import { repairAppCache } from '#lib/client/repair-cache.ts';
import { routeIdOf } from '#lib/client/routes.ts';

export const init: ClientInit = async () => {
	// Runs before any view loads. A bad copy may already have been used by the scripts that started this page, so
	// after replacing one the page starts again with the good copies instead of going on.
	if ((await repairAppCache().catch(() => 0)) > 0) {
		location.reload();
		await new Promise(() => {});
	}
	// SvelteKit asks for the view's code only once the shell's has arrived and run; this downloads the two together.
	// After a task, so the shell's stylesheets are added first, as they would be without it.
	setTimeout(() => preloadCode(routeIdOf(location.pathname)).catch(() => {}));
};
