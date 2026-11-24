import type { Attachment } from 'svelte/attachments';
import { SvelteSet } from 'svelte/reactivity';

/** The element a tile scrolls in, when that isn't the page; it lets loading start a screen ahead. */
function scroller(node: Element): Element | null {
	for (let el = node.parentElement; el; el = el.parentElement) {
		if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.clientHeight > 0) return el;
	}
	return null;
}

/**
 * Tracks which tiles have come within a screen of view, so nothing is read for the others.
 * `near` holds their ids; attach `whenNear(id)` to each tile.
 */
export function nearTracker() {
	const near = new SvelteSet<string>();
	const observers = new Map<Element | null, IntersectionObserver>();

	function observer(root: Element | null): IntersectionObserver {
		let io = observers.get(root);
		if (!io) {
			io = new IntersectionObserver(
				(entries) => {
					for (const e of entries) {
						if (!e.isIntersecting) continue;
						near.add((e.target as HTMLElement).dataset.nearId!);
						io!.unobserve(e.target);
					}
				},
				{ root, rootMargin: '100% 0px' }
			);
			observers.set(root, io);
		}
		return io;
	}

	/**
	 * Marks the tile as near once it comes within a screen of view. The page itself is always watched
	 * as well, so tiles still load when the layout changes (for example, narrowing to phone width).
	 */
	function whenNear(id: string): Attachment<HTMLElement> {
		return (node) => {
			if (near.has(id)) return;
			node.dataset.nearId = id;
			const watching = [...new Set([observer(null), observer(scroller(node))])];
			for (const io of watching) io.observe(node);
			return () => watching.forEach((io) => io.unobserve(node));
		};
	}

	return { near, whenNear };
}
