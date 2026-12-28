import { EVENTS_PATH } from '../src/lib/usage-events.ts';
import { recordEvents } from './events.js';

// Cloudflare runs this only for a request that matches no built file and isn't a page visit: the app's usage events,
// or a script, style, icon or service-worker fetch for a file that doesn't exist. A missing file gets a real 404,
// never the app, so the service worker never keeps the app under a missing file's name. Page visits to any path get
// index.html without running this (single-page-application in wrangler.jsonc).
export default {
	fetch(request, env) {
		// Branch previews have no EVENTS binding, so they record nothing.
		if (request.method === 'POST' && new URL(request.url).pathname === EVENTS_PATH && env.EVENTS) {
			return recordEvents(request, env);
		}
		return new Response('Not found', {
			status: 404,
			headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
		});
	}
};
