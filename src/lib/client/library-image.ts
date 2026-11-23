import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { readImage } from '#lib/data/api.ts';
import { DamagedImageError } from '#lib/data/library.ts';

/** Object URLs for images in the library folder, made once per path. */
const urls = new SvelteMap<string, string>();
/** Paths whose image is missing, empty, or doesn't match its checksum. */
const damaged = new SvelteSet<string>();
const loading = new Set<string>();

/**
 * The URL to show a library image (`src={libUrl(path)}`, `href={libUrl(path)}`). Undefined until the
 * file has been read, then the page updates. Paths are library-relative, e.g. outputs/2026-11/fox.png.
 * With `sha256`, the image is checked against it as it loads; see isDamaged.
 */
export function libUrl(path: string, sha256?: string): string | undefined {
	const url = urls.get(path);
	if (url === undefined && !loading.has(path) && !damaged.has(path)) {
		loading.add(path);
		readImage(path, sha256)
			.then(
				(blob) => urls.set(path, URL.createObjectURL(blob)),
				(e) => {
					if (e instanceof DamagedImageError) damaged.add(path);
				}
			)
			.finally(() => loading.delete(path));
	}
	return url;
}

/** True once libUrl has found the image at this path missing, empty or altered. */
export function isDamaged(path: string): boolean {
	return damaged.has(path);
}

/** Frees the URLs of images that moved or were deleted, so they aren't kept in memory or shown stale. */
export function forgetImages(paths: string[]): void {
	for (const path of paths) {
		const url = urls.get(path);
		if (url !== undefined) URL.revokeObjectURL(url);
		urls.delete(path);
		damaged.delete(path);
	}
}

/** Forgets every URL, e.g. after switching to another folder. */
export function clearImageUrls(): void {
	for (const url of urls.values()) URL.revokeObjectURL(url);
	urls.clear();
	damaged.clear();
	loading.clear();
}
