// Cloudflare runs this only for a request that matches no built file and isn't a page visit: a script, style,
// icon or service-worker fetch for a file that doesn't exist. It gets a real 404, never the app, so the service
// worker never keeps the app under a missing file's name. Page visits to any path get index.html without running
// this (single-page-application in wrangler.jsonc).
export default {
	fetch() {
		return new Response('Not found', {
			status: 404,
			headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
		});
	}
};
