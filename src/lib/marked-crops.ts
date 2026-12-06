/*
 * Where marked changes are cut from the image worked on: each area is sent to the image model as a crop of its own
 * surroundings, at a shape the model draws exactly, so its answer lines up with the crop when scaled to it. Pure
 * geometry in image pixels; client/paste-back.ts cuts the crops and pastes the answers.
 */
import type { Point } from '#lib/marks.ts';
import type { Box } from '#lib/paste-back.ts';

/** How large a crop is round its area: this many times the area's larger side. */
export const CROP_SCALE = 3;
/** The smallest crop side, in image pixels, so a tiny area still has surroundings to match (and can be checked). */
export const MIN_CROP = 256;

/** What a model takes: its aspect ratios ("16:9") and resolutions ("1K"), or null when it takes none. */
export interface CropModel {
	ratios: readonly string[] | null;
	resolutions: readonly string[] | null;
}

/** One request's crop: which areas it carries (by index), its box, and the shape and size it is asked for at. */
export interface Crop {
	areas: number[];
	box: Box;
	aspect: string | null;
	resolution: string | null;
}

/** A ratio such as "21:9" as a number, or null for a value like "auto". */
function ratioValue(r: string): number | null {
	const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(r);
	return m ? Number(m[1]) / Number(m[2]) : null;
}

/** The pixel bounds of an area's outline. */
function bounds(points: readonly Point[], width: number, height: number): Box {
	const xs = points.map(([x]) => x * width);
	const ys = points.map(([, y]) => y * height);
	const x0 = Math.min(...xs);
	const y0 = Math.min(...ys);
	return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

/** A box of w by h (whole pixels, at most the image) centred on (cx, cy) and moved inside the image. */
function centred(cx: number, cy: number, w: number, h: number, width: number, height: number): Box {
	const bw = Math.min(width, Math.round(w));
	const bh = Math.min(height, Math.round(h));
	const x = Math.round(Math.min(Math.max(0, cx - bw / 2), width - bw));
	const y = Math.round(Math.min(Math.max(0, cy - bh / 2), height - bh));
	return { x, y, w: bw, h: bh };
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const contains = (outer: Box, inner: Box) =>
	inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
const union = (a: Box, b: Box): Box => {
	const x = Math.min(a.x, b.x);
	const y = Math.min(a.y, b.y);
	return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/**
 * `box` reshaped to the ratio the model takes that is nearest its own, kept inside the image and still holding
 * `must` (the areas' outlines); the box as it is when the model takes no ratios, or the whole image at its nearest
 * ratio when no ratio fits round the areas.
 */
function shaped(box: Box, must: Box, width: number, height: number, ratios: readonly string[] | null): { box: Box; aspect: string | null } {
	const offered = (ratios ?? []).flatMap((r) => {
		const v = ratioValue(r);
		return v ? [{ r, v }] : [];
	});
	if (!offered.length) return { box, aspect: null };
	const nearest = (target: number) => [...offered].sort((a, b) => Math.abs(Math.log(a.v / target)) - Math.abs(Math.log(b.v / target)));
	const cx = box.x + box.w / 2;
	const cy = box.y + box.h / 2;
	for (const { r, v } of nearest(box.w / box.h)) {
		// Grow the short way to the ratio; when that doesn't fit the image, shrink the long way instead.
		let w = Math.max(box.w, box.h * v);
		let h = w / v;
		if (w > width) [w, h] = [width, width / v];
		if (h > height) [w, h] = [height * v, height];
		const out = centred(cx, cy, w, h, width, height);
		if (contains(out, must)) return { box: out, aspect: r };
	}
	const whole = nearest(width / height)[0];
	return { box: { x: 0, y: 0, w: width, h: height }, aspect: whole.r };
}

/**
 * How far a model's image at a resolution runs past its nominal pixel count: Nano Banana's 1K comes back 1376×768
 * at 16:9 and 1584×672 at 21:9, up to 1.064 megapixels against 1024×1024.
 */
const RESOLUTION_SLACK = 1.1;

/**
 * The smallest resolution the model offers that holds `pixels`, else its largest. "1K" is about 1024×1024 pixels at
 * any shape (so a 16:9 1K image is 1376 wide), "2K" four times that.
 */
function resolutionFor(pixels: number, resolutions: readonly string[] | null): string | null {
	const sizes = (resolutions ?? []).flatMap((r) => {
		const m = /^(\d+)K$/i.exec(r);
		return m ? [{ r, pixels: (Number(m[1]) * 1024) ** 2 * RESOLUTION_SLACK }] : [];
	});
	if (!sizes.length) return null;
	sizes.sort((a, b) => a.pixels - b.pixels);
	return (sizes.find((s) => s.pixels >= pixels) ?? sizes[sizes.length - 1]).r;
}

/**
 * The crops for marked areas on an image `width` by `height`: each area's surroundings, CROP_SCALE times its larger
 * side (at least MIN_CROP) and kept inside the image; areas whose crops overlap share one, so two answers never
 * repaint each other's surroundings. Each is shaped to a ratio the model takes and asked for at the smallest
 * resolution that covers it.
 */
export function cropsFor(areas: readonly (readonly Point[])[], width: number, height: number, model: CropModel): Crop[] {
	let groups = areas.map((points, i) => {
		const b = bounds(points, width, height);
		const side = Math.max(CROP_SCALE * Math.max(b.w, b.h), MIN_CROP);
		return { areas: [i], must: b, box: centred(b.x + b.w / 2, b.y + b.h / 2, side, side, width, height) };
	});
	for (let merged = true; merged; ) {
		merged = false;
		outer: for (let i = 0; i < groups.length; i++) {
			for (let j = i + 1; j < groups.length; j++) {
				if (!overlaps(groups[i].box, groups[j].box)) continue;
				const box = union(groups[i].box, groups[j].box);
				const joined = { areas: [...groups[i].areas, ...groups[j].areas].sort((a, b) => a - b), must: union(groups[i].must, groups[j].must), box };
				groups = [...groups.slice(0, i), joined, ...groups.slice(i + 1, j), ...groups.slice(j + 1)];
				merged = true;
				break outer;
			}
		}
	}
	return groups
		.map((g) => {
			const { box, aspect } = shaped(g.box, g.must, width, height, model.ratios);
			return { areas: g.areas, box, aspect, resolution: resolutionFor(box.w * box.h, model.resolutions) };
		})
		.sort((a, b) => a.areas[0] - b.areas[0]);
}

/** A box as shares of the image (0 to 1), as records keep it so it reads against any size. */
export function boxShare(box: Box, width: number, height: number): Box {
	const r = (n: number) => Math.round(n * 10000) / 10000;
	return { x: r(box.x / width), y: r(box.y / height), w: r(box.w / width), h: r(box.h / height) };
}
