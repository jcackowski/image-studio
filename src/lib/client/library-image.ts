import { SvelteMap } from 'svelte/reactivity';
import { readImage } from '#lib/data/api.ts';

/** Object URLs for images in the library folder, made once per path. */
const urls = new SvelteMap<string, string>();
const loading = new Set<string>();

/**
 * The URL to show a library image (`src={libUrl(path)}`, `href={libUrl(path)}`). Undefined until the
 * file has been read, then the page updates. Paths are library-relative, e.g. outputs/2026-11/fox.png.
 */
export function libUrl(path: string): string | undefined {
	const url = urls.get(path);
	if (url === undefined && !loading.has(path)) {
		loading.add(path);
		readImage(path).then(
			(blob) => urls.set(path, URL.createObjectURL(blob)),
			() => {}
		).finally(() => loading.delete(path));
	}
	return url;
}

/** Frees the URLs of images that moved or were deleted, so they aren't kept in memory or shown stale. */
export function forgetImages(paths: string[]): void {
	for (const path of paths) {
		const url = urls.get(path);
		if (url !== undefined) URL.revokeObjectURL(url);
		urls.delete(path);
	}
}

/** Forgets every URL, e.g. after switching to another folder. */
export function clearImageUrls(): void {
	for (const url of urls.values()) URL.revokeObjectURL(url);
	urls.clear();
	loading.clear();
}
