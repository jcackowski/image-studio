import { error, json } from '@sveltejs/kit';
import { dev } from '$app/env';
import { isAuthorizedShutdown } from '#lib/server/shutdown-check.ts';
import { SERVE_PORT, SHUTDOWN_TOKEN } from '#lib/server/runtime.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request }) => {
	const ok = isAuthorizedShutdown(
		{ token: request.headers.get('x-shutdown-token'), origin: request.headers.get('origin') },
		SHUTDOWN_TOKEN,
		SERVE_PORT
	);
	if (!ok) error(403, 'Forbidden');
	setTimeout(() => {
		if (dev) {
			// The dev server has no graceful shutdown of its own; this ends it the same way Ctrl+C does.
			process.exit(0);
		} else {
			// A real signal would kill the process outright on Windows; emitting runs adapter-node's graceful shutdown.
			process.emit('SIGTERM', 'SIGTERM');
		}
	}, 100);
	return json({ stopping: true }, { status: 202 });
};
