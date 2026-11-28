import { flushSync } from 'svelte';
import { clampScale, fitSize, imagePoint, MAX_SCALE, MIN_SCALE, scrollFor, type Point, type Size } from '#lib/zoom.ts';

/** Each Zoom in or Zoom out button press multiplies or divides the scale by this. */
const STEP = 1.5;
/** Double-tap zooms to this, or back to fit. */
const DOUBLE_TAP_SCALE = 2;
/** Two taps this close in time (ms) and place (px) are a double-tap; a tap moves less than TAP_SLOP. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
const TAP_SLOP = 10;

interface Options {
	/** Double-tap (or double-click) toggles between fit and 2x. Off where a tap does something else (drawing). */
	doubleTap?: boolean;
	/** Told when a two-finger pinch starts, so a one-finger action under way (an outline) can stop. */
	onpinch?: () => void;
}

/**
 * Zoom for an image in a scrolling viewport: attach `viewport` to the scrolling element and size the image's box
 * `width` by `height`. Two fingers pinch and pan; Ctrl+wheel (a trackpad pinch in Chrome) zooms around the pointer;
 * scrolling pans once zoomed in; zoomIn, zoomOut and fit are for buttons. Set `aspect` once the image has loaded.
 */
export class Zoom {
	scale = $state(MIN_SCALE);
	/** The image's width over its height. */
	aspect = $state(1);
	/** True during a two-finger pinch. */
	pinching = $state(false);
	#view = $state<Size>({ w: 0, h: 0 });
	#el: HTMLElement | null = null;
	#options: Options;

	readonly fit = $derived(fitSize(this.#view, this.aspect));
	readonly width = $derived(this.fit.w * this.scale);
	readonly height = $derived(this.fit.h * this.scale);
	readonly canZoomIn = $derived(this.scale < MAX_SCALE);
	readonly zoomed = $derived(this.scale > MIN_SCALE);

	constructor(options: Options = {}) {
		this.#options = options;
	}

	zoomIn() {
		this.#zoomTo(this.scale * STEP);
	}

	zoomOut() {
		this.#zoomTo(this.scale / STEP);
	}

	fitView() {
		this.#zoomTo(MIN_SCALE);
	}

	/** Changes the scale keeping the image point under `focal` (default: the viewport's centre) where it is. */
	#zoomTo(to: number, focal?: Point) {
		const el = this.#el;
		const next = clampScale(to);
		if (!el) {
			this.scale = next;
			return;
		}
		const f = focal ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
		const point = imagePoint({ x: el.scrollLeft, y: el.scrollTop }, f, this.#view, this.fit, this.scale);
		this.#show(point, f, next);
	}

	/** Sets the scale and scrolls so `point` in the image is under `focal`. */
	#show(point: Point, focal: Point, scale: number) {
		const el = this.#el;
		if (!el) return;
		// The image's box must have its new size before the scroll can be set.
		flushSync(() => (this.scale = scale));
		const s = scrollFor(point, focal, this.#view, this.fit, scale);
		el.scrollLeft = s.x;
		el.scrollTop = s.y;
	}

	#local(el: HTMLElement, x: number, y: number): Point {
		const r = el.getBoundingClientRect();
		return { x: x - r.left - el.clientLeft, y: y - r.top - el.clientTop };
	}

	/** The attachment for the scrolling element. */
	viewport = (el: HTMLElement) => {
		this.#el = el;
		const size = new ResizeObserver(() => (this.#view = { w: el.clientWidth, h: el.clientHeight }));
		size.observe(el);

		let pinch: { distance: number; scale: number; point: Point } | null = null;
		const pair = (t: TouchList) => {
			const [a, b] = [t[0], t[1]];
			return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), mid: this.#local(el, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) };
		};
		const touchStart = (e: TouchEvent) => {
			if (e.touches.length !== 2) return;
			const { distance, mid } = pair(e.touches);
			pinch = { distance, scale: this.scale, point: imagePoint({ x: el.scrollLeft, y: el.scrollTop }, mid, this.#view, this.fit, this.scale) };
			this.pinching = true;
			this.#options.onpinch?.();
		};
		const touchMove = (e: TouchEvent) => {
			if (!pinch || e.touches.length !== 2) return;
			// Two fingers belong to the image: the page neither zooms nor scrolls.
			e.preventDefault();
			const { distance, mid } = pair(e.touches);
			this.#show(pinch.point, mid, clampScale(pinch.scale * (distance / Math.max(1, pinch.distance))));
		};
		const touchEnd = (e: TouchEvent) => {
			if (e.touches.length < 2) {
				pinch = null;
				this.pinching = false;
			}
		};
		const wheel = (e: WheelEvent) => {
			if (!e.ctrlKey) return;
			e.preventDefault();
			// A trackpad pinch sends small steps, a mouse wheel ~100 a notch: each is capped so a notch zooms by about 1.6x.
			const delta = Math.max(-50, Math.min(50, e.deltaY));
			this.#zoomTo(this.scale * Math.exp(-delta * 0.01), this.#local(el, e.clientX, e.clientY));
		};

		let down: Point | null = null;
		let lastTap: { t: number; x: number; y: number } | null = null;
		const pointerDown = (e: PointerEvent) => {
			down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
		};
		const pointerUp = (e: PointerEvent) => {
			if (!down || !e.isPrimary || this.pinching || Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP) {
				down = null;
				return;
			}
			down = null;
			const now = performance.now();
			if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_PX) {
				lastTap = null;
				this.#zoomTo(this.zoomed ? MIN_SCALE : DOUBLE_TAP_SCALE, this.#local(el, e.clientX, e.clientY));
				return;
			}
			lastTap = { t: now, x: e.clientX, y: e.clientY };
		};

		el.addEventListener('touchstart', touchStart, { passive: true });
		el.addEventListener('touchmove', touchMove, { passive: false });
		el.addEventListener('touchend', touchEnd);
		el.addEventListener('touchcancel', touchEnd);
		el.addEventListener('wheel', wheel, { passive: false });
		if (this.#options.doubleTap) {
			el.addEventListener('pointerdown', pointerDown);
			el.addEventListener('pointerup', pointerUp);
		}
		return () => {
			size.disconnect();
			el.removeEventListener('touchstart', touchStart);
			el.removeEventListener('touchmove', touchMove);
			el.removeEventListener('touchend', touchEnd);
			el.removeEventListener('touchcancel', touchEnd);
			el.removeEventListener('wheel', wheel);
			el.removeEventListener('pointerdown', pointerDown);
			el.removeEventListener('pointerup', pointerUp);
			if (this.#el === el) this.#el = null;
		};
	};
}
