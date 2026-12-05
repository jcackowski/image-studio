/*
 * Paste-back for marked changes: the image model re-paints the whole picture, so only its pixels inside the marked
 * areas are kept and blended into the image worked on. Pure maths on RGBA pixels; client/paste-back.ts decodes,
 * draws the areas and encodes.
 */

/** RGBA pixels, four bytes each, row by row. */
export interface Pixels {
	width: number;
	height: number;
	data: Uint8ClampedArray;
}

/** How far each marked area is grown before pasting, in pixels, so the edge of the old object is replaced too. */
export const GROW = 6;
/** The blur that softens the pasted edge, as a standard deviation in pixels. */
export const FEATHER = 8;
/** How wide the strip outside the areas is that the model's colours are matched on, in pixels. */
export const RING = 20;
/**
 * Following what the model drew past the outline (a cord, a handle, a muzzle), so it isn't faded out at the edge:
 * pixels that differ from the image worked on by more than STRONG grey levels (after colour matching; the model's
 * drift elsewhere is about 4) and connect to a marked area, at most REACH pixels beyond it, are pasted too, with a
 * near-sharp edge since their edge is the object's own outline. Parts smaller than MIN_PART pixels are dropped, and
 * if more than MAX_FOLLOW times the marked area would be added, nothing is (the model changed something big next
 * to it, which isn't what was asked for). Tuned on a painted scene where the model drew past three outlines.
 */
export const STRONG = 28;
export const REACH = 80;
const MIN_PART = 24;
const MAX_FOLLOW = 0.5;
const EDGE_GROW = 2;
const EDGE_SOFT = 1.5;
/**
 * When checking that the model's image lines up: how far a shifted copy is looked for at full size and at a quarter
 * of the size (pixels at that size), and the largest average difference allowed where nothing was marked (grey
 * levels, after evening out the overall brightness). Measured on real marked edits: about 3 where it lines up,
 * 7 shifted by one pixel, 19 by eight.
 */
const SHIFT_FULL = 2;
const SHIFT_QUARTER = 3;
const MAX_DIFF = 16;

/** A box blur of `src` (one value per pixel) along rows or columns, with the window clamped at the edges. */
function boxPass(src: Float32Array, w: number, h: number, r: number, alongRows: boolean): Float32Array {
	const out = new Float32Array(src.length);
	const [lines, len, step, stride] = alongRows ? [h, w, 1, w] : [w, h, w, 1];
	for (let line = 0; line < lines; line++) {
		const start = line * stride;
		let sum = 0;
		let n = 0;
		for (let i = 0; i <= Math.min(r, len - 1); i++) {
			sum += src[start + i * step];
			n++;
		}
		for (let i = 0; i < len; i++) {
			out[start + i * step] = sum / n;
			const add = i + r + 1;
			const drop = i - r;
			if (add < len) {
				sum += src[start + add * step];
				n++;
			}
			if (drop >= 0) {
				sum -= src[start + drop * step];
				n--;
			}
		}
	}
	return out;
}

/** A blur close to a Gaussian with standard deviation `sigma`: three box blurs each way. */
export function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
	// Three box passes of width 2r+1 give a variance of 3((2r+1)^2 - 1)/12.
	const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
	let out = src;
	for (let pass = 0; pass < 3; pass++) out = boxPass(boxPass(out, w, h, r, true), w, h, r, false);
	return out;
}

/** 1 where `mask` is 0, and 0 where it is set. */
function invert(mask: Uint8Array): Uint8Array {
	const out = new Uint8Array(mask.length);
	for (let i = 0; i < mask.length; i++) out[i] = mask[i] ? 0 : 1;
	return out;
}

/** True where `mask` and every pixel within `r` of it (a square neighbourhood) are set. */
function erode(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
	return invert(dilate(invert(mask), w, h, r));
}

/**
 * The pixels of `allowed` that connect to `from` through `allowed` (side by side, not corner to corner), without
 * `from` itself, each connected part only if it has at least `minPart` pixels.
 */
function reached(from: Uint8Array, allowed: Uint8Array, w: number, h: number, minPart: number): Uint8Array {
	const out = new Uint8Array(w * h);
	const queue = new Int32Array(w * h);
	let head = 0;
	let tail = 0;
	for (let i = 0; i < w * h; i++) if (from[i]) queue[tail++] = i;
	const visit = (j: number) => {
		if (!from[j] && allowed[j] && !out[j]) {
			out[j] = 1;
			queue[tail++] = j;
		}
	};
	while (head < tail) {
		const i = queue[head++];
		const x = i % w;
		if (x > 0) visit(i - 1);
		if (x < w - 1) visit(i + 1);
		if (i >= w) visit(i - w);
		if (i < w * (h - 1)) visit(i + w);
	}
	// Drop the small parts: stray pixels along the outline rather than anything the model drew.
	const part = new Int32Array(w * h);
	const seen = new Uint8Array(w * h);
	for (let start = 0; start < w * h; start++) {
		if (!out[start] || seen[start]) continue;
		let n = 0;
		part[n++] = start;
		seen[start] = 1;
		for (let k = 0; k < n; k++) {
			const i = part[k];
			const x = i % w;
			if (x > 0 && out[i - 1] && !seen[i - 1]) seen[(part[n++] = i - 1)] = 1;
			if (x < w - 1 && out[i + 1] && !seen[i + 1]) seen[(part[n++] = i + 1)] = 1;
			if (i >= w && out[i - w] && !seen[i - w]) seen[(part[n++] = i - w)] = 1;
			if (i < w * (h - 1) && out[i + w] && !seen[i + w]) seen[(part[n++] = i + w)] = 1;
		}
		if (n < minPart) for (let k = 0; k < n; k++) out[part[k]] = 0;
	}
	return out;
}

/** `mask` grown by `r` along rows or columns: set where any pixel within `r` along that line is set. */
function growPass(mask: Uint8Array, w: number, h: number, r: number, alongRows: boolean): Uint8Array {
	const out = new Uint8Array(mask.length);
	const lines = alongRows ? h : w;
	const len = alongRows ? w : h;
	const step = alongRows ? 1 : w;
	const stride = alongRows ? w : 1;
	for (let line = 0; line < lines; line++) {
		const start = line * stride;
		// How many set pixels are in the window round position i, counted as the window slides.
		let count = 0;
		for (let i = 0; i <= Math.min(r, len - 1); i++) count += mask[start + i * step] ? 1 : 0;
		for (let i = 0; i < len; i++) {
			out[start + i * step] = count > 0 ? 1 : 0;
			const add = i + r + 1;
			const drop = i - r;
			if (add < len && mask[start + add * step]) count++;
			if (drop >= 0 && mask[start + drop * step]) count--;
		}
	}
	return out;
}

/** True where `mask` is set or lies within `r` pixels of a set pixel (a square neighbourhood). */
export function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
	return growPass(growPass(mask, w, h, r, true), w, h, r, false);
}

/** Greyscale at 1/`scale` of the size, each value the average of a scale×scale block. */
function grey(img: Pixels, scale: number): { w: number; h: number; v: Float32Array } {
	const w = Math.floor(img.width / scale);
	const h = Math.floor(img.height / scale);
	const v = new Float32Array(w * h);
	const share = 1 / (3 * scale * scale);
	for (let y = 0; y < h * scale; y++) {
		for (let x = 0; x < w * scale; x++) {
			const i = (y * img.width + x) * 4;
			v[Math.floor(y / scale) * w + Math.floor(x / scale)] += (img.data[i] + img.data[i + 1] + img.data[i + 2]) * share;
		}
	}
	return { w, h, v };
}

/**
 * The average difference between `a` and `b` shifted by each offset up to `shift`, where nothing is marked (with
 * `step` to compare every step-th pixel each way), after evening out the overall brightness. Indexed [dy][dx].
 */
function shiftedDiffs(a: Float32Array, b: Float32Array, w: number, h: number, marked: Uint8Array, shift: number, step: number): number[][] {
	const skip = dilate(marked, w, h, shift);
	let sa = 0;
	let sb = 0;
	let n = 0;
	for (let i = 0; i < w * h; i++) {
		if (skip[i]) continue;
		sa += a[i];
		sb += b[i];
		n++;
	}
	const lift = n ? (sa - sb) / n : 0;
	const diffs: number[][] = [];
	for (let dy = -shift; dy <= shift; dy++) {
		const row: number[] = [];
		for (let dx = -shift; dx <= shift; dx++) {
			let sum = 0;
			let count = 0;
			for (let y = shift; y < h - shift; y += step) {
				for (let x = shift; x < w - shift; x += step) {
					const i = y * w + x;
					if (skip[i]) continue;
					sum += Math.abs(a[i] - b[(y + dy) * w + x + dx] - lift);
					count++;
				}
			}
			row.push(count ? sum / count : Infinity);
		}
		diffs.push(row);
	}
	return diffs;
}

/** True when no shifted comparison beats the unshifted one, which is the middle of `diffs`. */
function bestUnshifted(diffs: number[][]): boolean {
	const mid = (diffs.length - 1) / 2;
	const here = diffs[mid][mid];
	return Number.isFinite(here) && diffs.every((row) => row.every((d) => d >= here));
}

/**
 * How far apart two images' shapes (width over height) may be and still count as the same shape. A model draws each
 * ratio at its own pixel sizes (Nano Banana 2.1's 21:9 at 1K is 1584 by 672, 1% wider than 21:9) and maps the whole
 * image it was given onto them, so its answer still lines up once scaled; aligned is the real check.
 */
export const SHAPE_TOLERANCE = 0.03;

/** True when two sizes have the same shape, within SHAPE_TOLERANCE: a model's answer scaled to its crop lines up with it. */
export function sameShape(a: { width: number; height: number }, b: { width: number; height: number }): boolean {
	return Math.abs((a.width / a.height) / (b.width / b.height) - 1) <= SHAPE_TOLERANCE;
}

/**
 * True when the model's image lines up with the image worked on: the same size, close where nothing was marked,
 * and a better match where it is than shifted by up to a few pixels (checked at full size, and at a quarter of the
 * size for larger shifts). A model that crops, pads, moves or redraws the picture fails this.
 */
export function aligned(base: Pixels, edit: Pixels, mask: Uint8Array): boolean {
	const { width: w, height: h } = base;
	if (edit.width !== w || edit.height !== h) return false;
	if (w <= 8 * 4 * SHIFT_QUARTER || h <= 8 * 4 * SHIFT_QUARTER) return false;
	const marked = Uint8Array.from(mask, (v) => (v > 0 ? 1 : 0));
	const a = grey(base, 1);
	const b = grey(edit, 1);
	const full = shiftedDiffs(a.v, b.v, w, h, marked, SHIFT_FULL, 2);
	if (!bestUnshifted(full) || full[SHIFT_FULL][SHIFT_FULL] > MAX_DIFF) return false;
	const qa = grey(base, 4);
	const qb = grey(edit, 4);
	const quarterMarked = new Uint8Array(qa.w * qa.h);
	for (let y = 0; y < qa.h * 4; y++) for (let x = 0; x < qa.w * 4; x++) if (marked[y * w + x]) quarterMarked[(y >> 2) * qa.w + (x >> 2)] = 1;
	return bestUnshifted(shiftedDiffs(qa.v, qb.v, qa.w, qa.h, quarterMarked, SHIFT_QUARTER, 1));
}

/**
 * Per colour channel, the gain and offset that give the model's pixels in `ring` the same mean and spread as the
 * image worked on there, so a model that drifted darker or flatter doesn't leave a visible patch.
 */
export function colourMatch(base: Pixels, edit: Pixels, ring: Uint8Array): { gain: number; offset: number }[] {
	return [0, 1, 2].map((c) => {
		let n = 0;
		let sa = 0;
		let sb = 0;
		let qa = 0;
		let qb = 0;
		for (let i = 0; i < ring.length; i++) {
			if (!ring[i]) continue;
			const va = base.data[i * 4 + c];
			const vb = edit.data[i * 4 + c];
			n++;
			sa += va;
			sb += vb;
			qa += va * va;
			qb += vb * vb;
		}
		if (!n) return { gain: 1, offset: 0 };
		const ma = sa / n;
		const mb = sb / n;
		const da = Math.sqrt(Math.max(0, qa / n - ma * ma));
		const db = Math.sqrt(Math.max(0, qb / n - mb * mb));
		// A flat strip says nothing about contrast, so only the brightness is matched.
		const gain = db < 1 ? 1 : da / db;
		return { gain, offset: ma - mb * gain };
	});
}

/**
 * What the model drew past the marked areas: strongly changed pixels (after colour matching) connected to them,
 * within REACH, pinholes closed and small parts dropped; none at all when it would be more than MAX_FOLLOW times
 * the areas.
 */
export function followed(base: Pixels, edit: Pixels, inside: Uint8Array, match: { gain: number; offset: number }[]): Uint8Array {
	const { width: w, height: h } = base;
	const diff = new Float32Array(w * h);
	for (let i = 0; i < w * h; i++) {
		let most = 0;
		for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(base.data[i * 4 + c] - (edit.data[i * 4 + c] * match[c].gain + match[c].offset)));
		diff[i] = most;
	}
	const smooth = blur(diff, w, h, EDGE_SOFT);
	const within = dilate(inside, w, h, REACH);
	const strong = new Uint8Array(w * h);
	for (let i = 0; i < w * h; i++) strong[i] = smooth[i] > STRONG && within[i] ? 1 : 0;
	const linked = reached(inside, strong, w, h, 1);
	for (let i = 0; i < w * h; i++) linked[i] = linked[i] || inside[i] ? 1 : 0;
	// Close pinholes, so the added parts paste as solid shapes, then keep only the parts big enough to be objects.
	const closed = erode(dilate(linked, w, h, 3), w, h, 3);
	for (let i = 0; i < w * h; i++) closed[i] = closed[i] && within[i] ? 1 : 0;
	const added = reached(inside, closed, w, h, MIN_PART);
	let n = 0;
	let m = 0;
	for (let i = 0; i < w * h; i++) {
		n += added[i];
		m += inside[i];
	}
	return n > MAX_FOLLOW * m ? new Uint8Array(w * h) : added;
}

/**
 * The image worked on with the model's pixels blended in where `mask` (coverage of the grown areas, 0 to 255) is
 * set, and where the model drew past it (see followed): colour-matched on the strip outside the areas, with a soft
 * edge round the areas and a near-sharp one round what was followed. Pixels neither reaches are the image worked
 * on's, unchanged.
 */
export function composite(base: Pixels, edit: Pixels, mask: Uint8Array): Pixels {
	// Nothing can change further from the areas than the reach of following plus the soft edges, so the work is done
	// on a box round them that includes that margin; the result is the same as working on the whole image.
	const box = areaBox(mask, base.width, base.height, COMPOSITE_MARGIN);
	const out = { ...base, data: new Uint8ClampedArray(base.data) };
	if (!box) return out;
	putPart(out, blend(crop(base, box), crop(edit, box), cropMask(mask, base.width, box)), box);
	return out;
}

/** How far past the marked areas composite can change anything; a box this much larger than them holds all of it. */
export const COMPOSITE_MARGIN = REACH + EDGE_GROW + 4 * FEATHER + RING;

/** Writes `part` into `img` at `box` (the same size as it). */
export function putPart(img: Pixels, part: Pixels, box: Box): void {
	for (let y = 0; y < box.h; y++) img.data.set(part.data.subarray(y * box.w * 4, (y + 1) * box.w * 4), ((box.y + y) * img.width + box.x) * 4);
}

export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** The smallest box holding every set pixel of `mask`, grown by `margin` and kept inside the image; null when none is set. */
export function areaBox(mask: Uint8Array, w: number, h: number, margin: number): Box | null {
	let x0 = w;
	let y0 = h;
	let x1 = -1;
	let y1 = -1;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (!mask[y * w + x]) continue;
			if (x < x0) x0 = x;
			if (x > x1) x1 = x;
			if (y < y0) y0 = y;
			if (y > y1) y1 = y;
		}
	}
	if (x1 < 0) return null;
	const x = Math.max(0, x0 - margin);
	const y = Math.max(0, y0 - margin);
	return { x, y, w: Math.min(w, x1 + margin + 1) - x, h: Math.min(h, y1 + margin + 1) - y };
}

/** The part of `img` inside `box`. */
export function crop(img: Pixels, box: Box): Pixels {
	const data = new Uint8ClampedArray(box.w * box.h * 4);
	for (let y = 0; y < box.h; y++) {
		const from = ((box.y + y) * img.width + box.x) * 4;
		data.set(img.data.subarray(from, from + box.w * 4), y * box.w * 4);
	}
	return { width: box.w, height: box.h, data };
}

/** The part of `mask` (of an image `width` wide) inside `box`. */
export function cropMask(mask: Uint8Array, width: number, box: Box): Uint8Array {
	const out = new Uint8Array(box.w * box.h);
	for (let y = 0; y < box.h; y++) {
		const from = (box.y + y) * width + box.x;
		out.set(mask.subarray(from, from + box.w), y * box.w);
	}
	return out;
}

/** The composite on images and a mask of the same size: see composite. */
function blend(base: Pixels, edit: Pixels, mask: Uint8Array): Pixels {
	const { width: w, height: h } = base;
	const inside = new Uint8Array(w * h);
	for (let i = 0; i < w * h; i++) inside[i] = mask[i] > 0 ? 1 : 0;
	const near = dilate(inside, w, h, RING);
	const ring = new Uint8Array(w * h);
	for (let i = 0; i < w * h; i++) ring[i] = near[i] && !inside[i] ? 1 : 0;
	const match = colourMatch(base, edit, ring);
	const coverage = new Float32Array(w * h);
	for (let i = 0; i < w * h; i++) coverage[i] = mask[i] / 255;
	const alpha = blur(coverage, w, h, FEATHER);
	const sharp = blur(Float32Array.from(dilate(followed(base, edit, inside, match), w, h, EDGE_GROW)), w, h, EDGE_SOFT);
	for (let i = 0; i < w * h; i++) if (sharp[i] > alpha[i]) alpha[i] = sharp[i];
	const out = new Uint8ClampedArray(base.data);
	for (let i = 0; i < w * h; i++) {
		const a = alpha[i];
		// Below this the blend can't move a pixel by even one level; it also skips rounding left by the blur's sums.
		if (a < 1 / 512) continue;
		for (let c = 0; c < 3; c++) {
			const j = i * 4 + c;
			const patch = edit.data[j] * match[c].gain + match[c].offset;
			out[j] = base.data[j] * (1 - a) + patch * a;
		}
	}
	return { width: w, height: h, data: out };
}
