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

/** Where the model's image is drawn over the image worked on, in its pixels: its top left corner and size. */
export interface Placement {
	x: number;
	y: number;
	w: number;
	h: number;
}

/**
 * How far the fit looks: the model's image from FIT_SCALE[0] to FIT_SCALE[1] times the size of the image worked on,
 * moved by up to FIT_SHIFT of its width or height. Measured on crops: Nano Banana 2.1 at 4:3 2K drew its picture
 * about 12 px higher in a 1182 px crop, at a shape 0.45% wider than 4:3; GPT image 2.6 has drawn pictures up to
 * 2.8% larger.
 */
export const FIT_SCALE = [0.95, 1.05] as const;
export const FIT_SHIFT = 0.05;
/** Below this share of the unmarked pixels covered by the model's image, a placement isn't counted. */
const FIT_COVER = 0.8;
/** How many times one level of the fit may move its search grid to follow a best placement at the grid's edge. */
const FIT_ROUNDS = 4;

/** Greyscale at one level of the fit, with the pixels to compare (unmarked, and away from the marks). */
interface Level {
	scale: number;
	b: { w: number; h: number; v: Float32Array };
	e: { w: number; h: number; v: Float32Array };
	keep: Uint8Array;
	/** Scratch space for one comparison. */
	diffs: Float32Array;
}

/** `v` (w × h) sampled at (x, y) with bilinear interpolation, or NaN outside it. */
function sample(v: Float32Array, w: number, h: number, x: number, y: number): number {
	if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return NaN;
	const x0 = Math.min(Math.floor(x), w - 2);
	const y0 = Math.min(Math.floor(y), h - 2);
	const fx = x - x0;
	const fy = y - y0;
	const i = y0 * w + x0;
	return (v[i] * (1 - fx) + v[i + 1] * fx) * (1 - fy) + (v[i + w] * (1 - fx) + v[i + w + 1] * fx) * fy;
}

/**
 * The average difference outside the marks between the image worked on and the model's image drawn at `p` (in
 * full-size pixels), after evening out the overall brightness; Infinity when too little of it is covered. Compares
 * every `step`-th pixel each way.
 */
function placementDiff(l: Level, p: Placement, step: number): number {
	const { b, e, keep, scale, diffs } = l;
	// From a pixel centre at this level to the model's image's pixels at this level.
	const kx = (e.w * scale) / p.w;
	const ky = (e.h * scale) / p.h;
	let n = 0;
	let sum = 0;
	let total = 0;
	for (let y = 0; y < b.h; y += step) {
		const ey = (((y + 0.5) * scale - p.y) * ky) / scale - 0.5;
		for (let x = 0; x < b.w; x += step) {
			const i = y * b.w + x;
			if (!keep[i]) continue;
			total++;
			const ex = (((x + 0.5) * scale - p.x) * kx) / scale - 0.5;
			const v = sample(e.v, e.w, e.h, ex, ey);
			if (Number.isNaN(v)) continue;
			const d = b.v[i] - v;
			diffs[n++] = d;
			sum += d;
		}
	}
	if (!total || n < FIT_COVER * total) return Infinity;
	const lift = sum / n;
	let abs = 0;
	for (let k = 0; k < n; k++) abs += Math.abs(diffs[k] - lift);
	return abs / n;
}

function level(base: Pixels, edit: Pixels, marked: Uint8Array, scale: number): Level {
	const b = grey(base, scale);
	const e = grey(edit, scale);
	const m = new Uint8Array(b.w * b.h);
	for (let y = 0; y < b.h * scale; y++) for (let x = 0; x < b.w * scale; x++) if (marked[y * base.width + x]) m[Math.floor(y / scale) * b.w + Math.floor(x / scale)] = 1;
	// Kept clear of the marks, which the model was asked to change, and of the edge, where a placement runs out.
	const near = dilate(m, b.w, b.h, 2);
	const keep = new Uint8Array(b.w * b.h);
	const edge = 2;
	for (let y = edge; y < b.h - edge; y++) for (let x = edge; x < b.w - edge; x++) keep[y * b.w + x] = near[y * b.w + x] ? 0 : 1;
	return { scale, b, e, keep, diffs: new Float32Array(b.w * b.h) };
}

/** The placement for scales `sx`, `sy` (of the image worked on's size) and an offset from centred of `dx`, `dy`. */
function placed(W: number, H: number, sx: number, sy: number, dx: number, dy: number): Placement {
	const w = W * sx;
	const h = H * sy;
	return { x: (W - w) / 2 + dx, y: (H - h) / 2 + dy, w, h };
}

/**
 * Where to draw the model's image over the image worked on so that, outside the marked areas, they match best: for
 * a model that drew the same picture a little larger, smaller or moved, within FIT_SCALE and FIT_SHIFT. Searched
 * coarse to fine: at 1/8 of the size with one scale both ways, then at 1/4, 1/2 and full size with the two scales apart.
 */
export function fit(base: Pixels, edit: Pixels, mask: Uint8Array): Placement {
	const W = base.width;
	const H = base.height;
	const marked = Uint8Array.from(mask, (v) => (v > 0 ? 1 : 0));
	// Whole 16 px steps either side of centred, so the coarse search always includes no move at all.
	const reachX = Math.ceil((FIT_SHIFT * W) / 16) * 16;
	const reachY = Math.ceil((FIT_SHIFT * H) / 16) * 16;
	const inRange = (s: number) => s >= FIT_SCALE[0] - 1e-9 && s <= FIT_SCALE[1] + 1e-9;
	let best = { sx: 1, sy: 1, dx: 0, dy: 0, d: Infinity };
	const tryAt = (l: Level, step: number, sx: number, sy: number, dx: number, dy: number) => {
		if (!inRange(sx) || !inRange(sy) || Math.abs(dx) > reachX || Math.abs(dy) > reachY) return;
		const d = placementDiff(l, placed(W, H, sx, sy, dx, dy), step);
		if (d < best.d) best = { sx, sy, dx, dy, d };
	};

	const l8 = level(base, edit, marked, 8);
	const scales = Math.round((FIT_SCALE[1] - FIT_SCALE[0]) / 0.025);
	for (let k = 0; k <= scales; k++) {
		const s = FIT_SCALE[0] + k * 0.025;
		for (let dy = -reachY; dy <= reachY; dy += 16) for (let dx = -reachX; dx <= reachX; dx += 16) tryAt(l8, 2, s, s, dx, dy);
	}

	// Each finer level searches a grid centred on the best so far. Scores differ between levels, so each level starts
	// afresh; when its best lands on the grid's edge, the grid is moved there and searched again (up to FIT_ROUNDS
	// times), since the coarser level can be a step or two off in scale.
	const refine = (l: Level, step: number, scaleStep: number, scaleSteps: number, moveStep: number, moveSteps: number) => {
		best = { ...best, d: Infinity };
		for (let round = 0; round < FIT_ROUNDS; round++) {
			const c = best;
			for (let j = -scaleSteps; j <= scaleSteps; j++) {
				for (let i = -scaleSteps; i <= scaleSteps; i++) {
					for (let v = -moveSteps; v <= moveSteps; v++) {
						for (let u = -moveSteps; u <= moveSteps; u++) tryAt(l, step, c.sx + i * scaleStep, c.sy + j * scaleStep, c.dx + u * moveStep, c.dy + v * moveStep);
					}
				}
			}
			const atEdge =
				Math.abs(best.sx - c.sx) > (scaleSteps - 0.5) * scaleStep ||
				Math.abs(best.sy - c.sy) > (scaleSteps - 0.5) * scaleStep ||
				Math.abs(best.dx - c.dx) > (moveSteps - 0.5) * moveStep ||
				Math.abs(best.dy - c.dy) > (moveSteps - 0.5) * moveStep;
			if (!atEdge) return;
		}
	};
	refine(level(base, edit, marked, 4), 3, 0.01, 2, 4, 4);
	// A scale 1% off moves the edges only half a block at a quarter of the size, so it is narrowed at half the size.
	refine(level(base, edit, marked, 2), 4, 0.004, 3, 2, 2);
	refine(level(base, edit, marked, 1), 6, 0.002, 1, 1, 2);
	return placed(W, H, best.sx, best.sy, best.dx, best.dy);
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
