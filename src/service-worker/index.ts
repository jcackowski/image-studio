import { self } from '$app/service-worker';
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

/**
 * Keeps the app itself (code, styles, fonts, icons and the page shell) in a cache per build, so the
 * installed app starts without a network. Library images never pass through here: they are read
 * from the user's folder. Requests to other sites, such as openrouter.ai, are left to the browser.
 */
const CACHE = `app-${version}`;
const url = (path: string) => new URL(path.replace(/^\//, ''), self.registration.scope).href;
// The page shell, fetched as the site root: every host serves the app there, but not every host
// (vite preview, for one) serves 200.html under its own name.
const SHELL = url('');
const PRECACHE = new Set([...immutable, ...assets].map((f) => url(f.path)).concat(SHELL));

/** A file came back as itself: a page only where a page was asked for, so a host's error page or app page
 * sent under a script's or stylesheet's name is never kept. */
const usable = (href: string, response: Response) =>
	response.ok &&
	(href === SHELL || href.endsWith('.html')) === (response.headers.get('content-type') ?? '').startsWith('text/html');

async function precache(cache: Cache, href: string) {
	let response = await fetch(href);
	// The browser's HTTP cache may hold a bad copy from an earlier visit; ask the network once more.
	if (!usable(href, response)) response = await fetch(href, { cache: 'reload' });
	if (!usable(href, response)) {
		throw new Error(`${href} came back as ${response.status} ${response.headers.get('content-type')}`);
	}
	await cache.put(href, response);
}

self.addEventListener('install', (event) => {
	// No skipWaiting: a new version takes over once every tab of the old one has closed,
	// so a running page never loses the files it was built with.
	// A file that can't be fetched as itself fails the install: the current version keeps running and
	// the browser tries the new one again at its next update check.
	event.waitUntil(caches.open(CACHE).then((cache) => Promise.all([...PRECACHE].map((href) => precache(cache, href)))));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
			await self.clients.claim();
		})()
	);
});

self.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

	if (request.mode === 'navigate') {
		// The network first, so a new version shows up; the cached shell when offline.
		event.respondWith(fetch(request).catch(async () => (await caches.match(SHELL)) ?? Response.error()));
		return;
	}

	if (PRECACHE.has(request.url)) {
		// Hosts may send Vary: Origin, and module scripts are requested with an Origin header while the
		// precache was not, so Vary is ignored: these files are the same whoever asks.
		event.respondWith((async () => (await caches.match(request, { ignoreVary: true })) ?? fetch(request))());
	}
});
