/*
 * Zooming an image inside a scrolling viewport. At scale 1 the image fits the viewport (`fitSize`); at scale s its box
 * is s times that size, centred while it is smaller than the viewport and scrolled once it is larger. Points "in the
 * image" are in fit-size pixels, so they stay put as the scale changes.
 */

export const MIN_SCALE = 1;
export const MAX_SCALE = 4;

export interface Size {
	w: number;
	h: number;
}

export interface Point {
	x: number;
	y: number;
}

export function clampScale(scale: number): number {
	return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/** The largest box of the image's shape (`aspect`, width over height) that fits in `view`, in whole pixels. */
export function fitSize(view: Size, aspect: number): Size {
	if (view.w <= 0 || view.h <= 0 || !(aspect > 0)) return { w: 0, h: 0 };
	const w = Math.min(view.w, view.h * aspect);
	return { w: Math.floor(w), h: Math.floor(w / aspect) };
}

/** Where the image's box starts inside the viewport's scrolled area: centred while it is the smaller. */
function offset(view: Size, fit: Size, scale: number): Point {
	return { x: Math.max(0, (view.w - fit.w * scale) / 2), y: Math.max(0, (view.h - fit.h * scale) / 2) };
}

/** The point in the image under `focal` (relative to the viewport's top left) at this scroll and scale. */
export function imagePoint(scroll: Point, focal: Point, view: Size, fit: Size, scale: number): Point {
	const o = offset(view, fit, scale);
	return { x: (scroll.x + focal.x - o.x) / scale, y: (scroll.y + focal.y - o.y) / scale };
}

/** The scroll that puts `point` in the image under `focal` at `scale` (the browser limits it to what can scroll). */
export function scrollFor(point: Point, focal: Point, view: Size, fit: Size, scale: number): Point {
	const o = offset(view, fit, scale);
	return { x: point.x * scale + o.x - focal.x, y: point.y * scale + o.y - focal.y };
}
