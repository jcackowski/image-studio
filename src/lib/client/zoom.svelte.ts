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
	/**
	 * How a mouse drags a zoomed image around: 'drag' with the left button; 'space' with Space held, for where a plain
	 * drag does something else (drawing). The middle button drags it either way.
	 */
	pan?: 'drag' | 'space';
	/** The image's width over its height before it has loaded, when known, so its box has the right shape from the start. */
	aspect?: number;
}

/** Space typed into a text field is text, not a pan. */
function typing(target: EventTarget | null): boolean {
	return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'));
}

/**
 * Zoom for an image in a scrolling viewport: attach `viewport` to the scrolling element and size the image's box
 * `width` by `height`. Two fingers pinch and pan; Ctrl+wheel (a trackpad pinch in Chrome) zooms around the pointer;
 * scrolling pans once zoomed in, and so does a mouse drag (see `pan`); zoomIn and zoomOut are for buttons. Set
 * `aspect` once the image has loaded.
 */
export class Zoom {
	scale = $state(MIN_SCALE);
	/** The image's width over its height. */
	aspect = $state(1);
	/** True during a two-finger pinch. */
	pinching = $state(false);
	/** True while Space is held (with `pan: 'space'`), so a drag pans: for the cursor, and to keep it from drawing. */
	spaceHeld = $state(false);
	/** True while a mouse drag is moving the image. */
	grabbing = $state(false);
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
		if (options.aspect && Number.isFinite(options.aspect) && options.aspect > 0) this.aspect = options.aspect;
	}

	zoomIn() {
		this.#zoomTo(this.scale * STEP);
	}

	zoomOut() {
		this.#zoomTo(this.scale / STEP);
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

		let pan: { id: number; x: number; y: number; left: number; top: number } | null = null;
		/** Space was used to pan while held, so letting it go mustn't also press the focused button. */
		let spaceUsed = false;
		const panStart = (e: PointerEvent) => {
			if (e.pointerType !== 'mouse' || !this.zoomed) return;
			const left = e.button === 0 && (this.#options.pan === 'drag' || this.spaceHeld);
			if (!left && e.button !== 1) return;
			if (e.button === 1 || this.spaceHeld) {
				// Keeps the press from the drawing surface underneath, and the middle button from autoscrolling.
				e.stopPropagation();
				e.preventDefault();
				spaceUsed = this.spaceHeld;
			}
			el.setPointerCapture(e.pointerId);
			pan = { id: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
			this.grabbing = true;
		};
		const panMove = (e: PointerEvent) => {
			if (!pan || e.pointerId !== pan.id) return;
			el.scrollLeft = pan.left - (e.clientX - pan.x);
			el.scrollTop = pan.top - (e.clientY - pan.y);
		};
		const panEnd = (e: PointerEvent) => {
			if (!pan || e.pointerId !== pan.id) return;
			pan = null;
			this.grabbing = false;
		};
		const keyDown = (e: KeyboardEvent) => {
			if (e.code !== 'Space' || typing(e.target)) return;
			if (!this.spaceHeld) spaceUsed = false;
			this.spaceHeld = true;
		};
		const keyUp = (e: KeyboardEvent) => {
			if (e.code !== 'Space') return;
			if (this.spaceHeld && spaceUsed) e.preventDefault();
			this.spaceHeld = false;
		};
		const blur = () => (this.spaceHeld = false);

		el.addEventListener('pointerdown', panStart, { capture: true });
		el.addEventListener('pointermove', panMove);
		el.addEventListener('pointerup', panEnd);
		el.addEventListener('pointercancel', panEnd);
		if (this.#options.pan === 'space') {
			window.addEventListener('keydown', keyDown);
			window.addEventListener('keyup', keyUp);
			window.addEventListener('blur', blur);
		}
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
			el.removeEventListener('pointerdown', panStart, { capture: true });
			el.removeEventListener('pointermove', panMove);
			el.removeEventListener('pointerup', panEnd);
			el.removeEventListener('pointercancel', panEnd);
			window.removeEventListener('keydown', keyDown);
			window.removeEventListener('keyup', keyUp);
			window.removeEventListener('blur', blur);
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
