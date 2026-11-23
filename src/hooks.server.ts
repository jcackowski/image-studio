import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import { isAllowedHost } from '#lib/server/host-check.ts';
import { SERVE_PORT, removeRunFiles, writeRunFiles } from '#lib/server/runtime.ts';

export const init: ServerInit = async () => {
	if (dev) return;
	await writeRunFiles();
	// adapter-node closes the server on shutdown but leaves the process running.
	process.on('sveltekit:shutdown' as NodeJS.Signals, async () => {
		await removeRunFiles();
		process.exit(0);
	});
};

export const handle: Handle = async ({ event, resolve }) => {
	if (!isAllowedHost(event.request.headers.get('host'), SERVE_PORT)) {
		return new Response('Forbidden', { status: 403 });
	}
	return resolve(event);
};
