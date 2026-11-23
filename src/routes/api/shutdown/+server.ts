import { error, json } from '@sveltejs/kit';
import { dev } from '$app/env';
import { isAuthorizedShutdown } from '#lib/server/shutdown-check.ts';
import { SERVE_PORT, SHUTDOWN_TOKEN } from '#lib/server/runtime.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request }) => {
	if (dev) error(404, 'Not available in dev; stop the dev server with Ctrl+C.');
	const ok = isAuthorizedShutdown(
		{ token: request.headers.get('x-shutdown-token'), origin: request.headers.get('origin') },
		SHUTDOWN_TOKEN,
		SERVE_PORT
	);
	if (!ok) error(403, 'Forbidden');
	// A real signal would kill the process outright on Windows; emitting runs adapter-node's graceful shutdown.
	setTimeout(() => process.emit('SIGTERM', 'SIGTERM'), 50);
	return json({ stopping: true }, { status: 202 });
};
