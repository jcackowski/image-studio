import { isBuiltFile } from '#lib/built-file.ts';

/**
 * Replaces any copy in the service worker's cache that isn't the built file it is kept under (a host's page or
 * error stored as a script or stylesheet). The worker answers from its cache first and a new worker only takes
 * over once every tab has closed, so without this such a copy would break the app on every refresh until then.
 * Returns how many copies were replaced.
 */
export async function repairAppCache(): Promise<number> {
	if (!('serviceWorker' in navigator) || !('caches' in window)) return 0;
	const registration = await navigator.serviceWorker.getRegistration();
	if (!registration) return 0;
	let replaced = 0;
	for (const key of await caches.keys()) {
		if (!key.startsWith('app-')) continue;
		const cache = await caches.open(key);
		for (const request of await cache.keys()) {
			const kept = await cache.match(request);
			if (kept && isBuiltFile(request.url, registration.scope, kept)) continue;
			// The worker only answers exact file names, so a query sends this to the network; no-store skips the
			// browser's own cache, which may hold the same bad copy.
			const fresh = await fetch(`${request.url}?fresh=${Date.now()}`, { cache: 'no-store' }).catch(() => null);
			if (fresh && isBuiltFile(request.url, registration.scope, fresh)) {
				await cache.put(request, fresh);
				replaced++;
			}
		}
	}
	return replaced;
}
