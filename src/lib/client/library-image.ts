import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { readImage, readThumb, writeThumb } from '#lib/data/api.ts';
import { DamagedImageError } from '#lib/data/library.ts';
import { makeThumb } from '#lib/client/images.ts';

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

/** Object URLs of thumbnails, by image path; the full image's URL when no thumbnail could be made. */
const thumbs = new SvelteMap<string, string>();
const thumbLoading = new Set<string>();

/** At most this many thumbnails are read or made at once, so scrolling stays smooth. */
const THUMB_JOBS = 4;
let running = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(fn: () => Promise<T>): Promise<T> {
	if (running >= THUMB_JOBS) await new Promise<void>((r) => waiting.push(r));
	running += 1;
	try {
		return await fn();
	} finally {
		running -= 1;
		waiting.shift()?.();
	}
}

/** The stored thumbnail, or one made now from the full image and stored for next time. */
function loadThumb(path: string, sha256: string): Promise<string> {
	return inTurn(async () => {
		const stored = await readThumb(path, sha256).catch(() => null);
		if (stored) return URL.createObjectURL(stored);
		const full = await readImage(path, sha256);
		let small: Blob;
		try {
			small = await makeThumb(full);
		} catch {
			return URL.createObjectURL(full);
		}
		// Storing it is only a speed-up; a failed write just means it's made again next time.
		small
			.arrayBuffer()
			.then((buf) => writeThumb(path, sha256, new Uint8Array(buf)))
			.catch(() => {});
		return URL.createObjectURL(small);
	});
}

/**
 * Like libUrl, but a small thumbnail of a result image (about 320px), for tiles and list rows; `sha256` is its checksum from the record.
 * Reading a thumbnail doesn't check the full image's checksum; that happens when it is opened.
 */
export function thumbUrl(path: string, sha256: string): string | undefined {
	const url = thumbs.get(path);
	if (url === undefined && !thumbLoading.has(path) && !damaged.has(path)) {
		thumbLoading.add(path);
		loadThumb(path, sha256)
			.then(
				(u) => thumbs.set(path, u),
				(e) => {
					if (e instanceof DamagedImageError) damaged.add(path);
				}
			)
			.finally(() => thumbLoading.delete(path));
	}
	return url;
}

/** The full image's URL if it has already been read; never starts a read. */
export function knownUrl(path: string): string | undefined {
	return urls.get(path);
}

/**
 * Opens the full image in a new tab, reading it first if needed. Must be called from a click: the
 * tab is opened straight away (browsers only allow that during a click) and pointed at the image once read.
 */
export async function openImage(path: string, sha256?: string): Promise<void> {
	const known = urls.get(path);
	if (known) {
		window.open(known, '_blank', 'noopener');
		return;
	}
	const tab = window.open('', '_blank');
	if (tab) tab.opener = null;
	try {
		const blob = await readImage(path, sha256);
		const url = URL.createObjectURL(blob);
		urls.set(path, url);
		if (tab) tab.location.href = url;
		else window.open(url, '_blank', 'noopener');
	} catch (e) {
		tab?.close();
		if (e instanceof DamagedImageError) damaged.add(path);
		else throw e;
	}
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
		const thumb = thumbs.get(path);
		if (thumb !== undefined && thumb !== url) URL.revokeObjectURL(thumb);
		thumbs.delete(path);
		damaged.delete(path);
	}
}

/** Forgets every URL, e.g. after switching to another folder. */
export function clearImageUrls(): void {
	for (const url of new Set([...urls.values(), ...thumbs.values()])) URL.revokeObjectURL(url);
	urls.clear();
	thumbs.clear();
	damaged.clear();
	loading.clear();
	thumbLoading.clear();
}
