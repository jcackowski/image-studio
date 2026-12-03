import { MIME, sniffImage } from '#lib/data/library.ts';
import type { Point } from '#lib/marks.ts';
import { aligned, areaBox, composite, COMPOSITE_MARGIN, crop, cropMask, fit, GROW, putPart, sameShapeOtherSize, type Box, type Pixels, type Placement } from '#lib/paste-back.ts';
import type { Pasted } from '#lib/data/generate.ts';

/** A 2D canvas of this size, for reading or writing pixels. */
function canvas2d(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) throw new Error('This browser cannot draw images.');
	return { canvas, ctx };
}

/** An image's pixels as stored (or scaled to `size`), without colour conversion or premultiplied alpha. */
async function pixelsOf(image: Blob, size?: { width: number; height: number }): Promise<Pixels> {
	const resize: ImageBitmapOptions = size ? { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' } : {};
	const bitmap = await createImageBitmap(image, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...resize });
	const { width, height } = bitmap;
	const { ctx } = canvas2d(width, height);
	ctx.drawImage(bitmap, 0, 0);
	bitmap.close();
	return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** How much of each pixel the marked areas cover (0 to 255), each area grown by GROW pixels all round. */
function areaMask(areas: readonly (readonly Point[])[], width: number, height: number): Uint8Array {
	const { ctx } = canvas2d(width, height);
	ctx.fillStyle = '#fff';
	ctx.strokeStyle = '#fff';
	ctx.lineWidth = 2 * GROW;
	ctx.lineJoin = 'round';
	for (const points of areas) {
		if (points.length < 2) continue;
		ctx.beginPath();
		points.forEach(([x, y], i) => (i ? ctx.lineTo(x * width, y * height) : ctx.moveTo(x * width, y * height)));
		ctx.closePath();
		ctx.fill();
		ctx.stroke();
	}
	const rgba = ctx.getImageData(0, 0, width, height).data;
	return Uint8Array.from({ length: width * height }, (_, i) => rgba[i * 4 + 3]);
}

async function encodePng(img: Pixels): Promise<Uint8Array> {
	const { canvas, ctx } = canvas2d(img.width, img.height);
	ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
	const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the pasted image.'))), 'image/png'));
	return new Uint8Array(await blob.arrayBuffer());
}

/** How much of the image round a marked area its view shows, in image pixels. */
const VIEW_MARGIN = 24;

/** An offset in whole image pixels: [right, down]. */
export type Offset = readonly [number, number];

/**
 * A marked change's image that didn't line up, ready to place each marked area by hand: where the model's image is
 * fitted (see fit) plus an offset per area. What it shows is what pasting saves.
 */
export interface Placer {
	/** How many marked areas there are. */
	readonly count: number;
	/** The image worked on's size, in pixels. */
	readonly width: number;
	readonly height: number;
	/** The part of the image shown for area `i`: the area and a little round it, in image pixels. */
	viewBox(i: number): Box;
	/** That part with area `i` pasted from the model's image moved by `offset`. */
	view(i: number, offset: Offset): ImageData;
	/** That part of the image worked on, as it was. */
	original(i: number): ImageData;
	/** The whole image with each area pasted at its own offset, as a PNG. */
	paste(offsets: readonly Offset[]): Promise<Uint8Array>;
	/** Lets go of the decoded model image. */
	close(): void;
}

/** Opens a placer for the model's image `edit` over the image worked on `base`, fitted at `placement`. */
export async function openPlacer(base: Blob, edit: Uint8Array, areas: readonly (readonly Point[])[], placement: Placement): Promise<Placer> {
	const original = await pixelsOf(base);
	const { width, height } = original;
	const model = await createImageBitmap(new Blob([edit as Uint8Array<ArrayBuffer>], { type: MIME[sniffImage(edit) ?? 'png'] }), {
		colorSpaceConversion: 'none',
		premultiplyAlpha: 'none'
	});
	const masks = areas.map((a) => areaMask([a], width, height));
	const work = masks.map((m) => areaBox(m, width, height, COMPOSITE_MARGIN));
	const views = masks.map((m) => areaBox(m, width, height, VIEW_MARGIN) ?? { x: 0, y: 0, w: width, h: height });

	/** Area `i`'s working box of `under` with the area pasted from the model's image moved by `offset`. */
	function part(i: number, offset: Offset, under: Pixels): Pixels | null {
		const box = work[i];
		if (!box) return null;
		const { ctx } = canvas2d(box.w, box.h);
		const below = crop(under, box);
		ctx.putImageData(new ImageData(new Uint8ClampedArray(below.data), box.w, box.h), 0, 0);
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(model, placement.x + offset[0] - box.x, placement.y + offset[1] - box.y, placement.w, placement.h);
		const over = { width: box.w, height: box.h, data: ctx.getImageData(0, 0, box.w, box.h).data };
		return composite(crop(under, box), over, cropMask(masks[i], width, box));
	}

	const asImage = (p: Pixels, box: Box) => new ImageData(new Uint8ClampedArray(p.data), box.w, box.h);
	const originalView = (i: number) => asImage(crop(original, views[i]), views[i]);

	return {
		count: areas.length,
		width,
		height,
		viewBox: (i) => views[i],
		view(i, offset) {
			const box = work[i];
			const p = part(i, offset, original);
			if (!box || !p) return originalView(i);
			const v = views[i];
			return asImage(crop(p, { x: v.x - box.x, y: v.y - box.y, w: v.w, h: v.h }), v);
		},
		original: originalView,
		async paste(offsets) {
			const out = { width, height, data: new Uint8ClampedArray(original.data) };
			masks.forEach((_, i) => {
				const p = part(i, offsets[i] ?? [0, 0], out);
				if (p) putPart(out, p, work[i]!);
			});
			return encodePng(out);
		},
		close: () => model.close()
	};
}

/**
 * The image worked on (`base`) with only the marked areas taken from the model's image (`edit`), as a PNG so the
 * rest stays exactly as it was. When the model's image is the same shape at another size, the image worked on is
 * scaled to its size first, so the result is at the model's size. When the model's image doesn't line up with it,
 * the model's image is fitted over the image worked on (see fit) and the areas pasted from that, at the image
 * worked on's size, with where it was fitted, for each area to be lined up by hand (see openPlacer).
 */
export async function pasteMarked(base: Blob, edit: Uint8Array, areas: readonly (readonly Point[])[]): Promise<Pasted> {
	const editBlob = new Blob([edit as Uint8Array<ArrayBuffer>], { type: MIME[sniffImage(edit) ?? 'png'] });
	const after = await pixelsOf(editBlob);
	const original = await pixelsOf(base);
	const before = sameShapeOtherSize(original, after) ? await pixelsOf(base, after) : original;
	const mask = areaMask(areas, before.width, before.height);
	if (aligned(before, after, mask)) return { kind: 'areas', bytes: await encodePng(composite(before, after, mask)) };
	const own = before === original ? mask : areaMask(areas, original.width, original.height);
	const placement = fit(original, after, own);
	const placer = await openPlacer(base, edit, areas, placement);
	try {
		return { kind: 'misaligned', pasted: await placer.paste([]), placement };
	} finally {
		placer.close();
	}
}
