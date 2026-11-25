/** Messages shown as toasts: what just happened, what's running, and errors. */

export type ToastKind = 'status' | 'error';

export interface Toast {
	id: number;
	/** One toast per key: a new message under the same key replaces the text in place. */
	key: string;
	kind: ToastKind;
	text: string;
	/** A link to what the message is about; a toast with one stays until dismissed, so it can be reached in time. */
	link?: ToastLink;
}

export interface ToastLink {
	href: string;
	label: string;
}

/** How long a status toast stays after its last change. */
export const TOAST_MS = 6000;

interface Timer {
	handle?: ReturnType<typeof setTimeout>;
	/** While true (a task still running), the toast stays. */
	hold: () => boolean;
	paused: boolean;
}

export class Toasts {
	items = $state<Toast[]>([]);
	#timers = new Map<number, Timer>();
	#next = 1;

	/**
	 * Shows text under a key, replacing that key's toast; empty text removes it.
	 * A status toast goes TOAST_MS after its last change, once hold() is false. An error, or a toast with a link,
	 * stays until dismissed.
	 */
	set(key: string, kind: ToastKind, text: string, hold: () => boolean = () => false, link?: ToastLink) {
		const existing = this.items.find((t) => t.key === key);
		if (!text) {
			if (existing) this.dismiss(existing.id);
			return;
		}
		let id: number;
		if (existing) {
			existing.text = text;
			existing.kind = kind;
			existing.link = link;
			id = existing.id;
		} else {
			id = this.#next++;
			this.items.push({ id, key, kind, text, link });
		}
		const timer = this.#timers.get(id) ?? { hold, paused: false };
		timer.hold = hold;
		this.#timers.set(id, timer);
		this.#schedule(id);
	}

	/** Stops the countdown while the pointer is over a toast or it has focus. */
	pause(id: number) {
		const timer = this.#timers.get(id);
		if (!timer) return;
		timer.paused = true;
		clearTimeout(timer.handle);
	}

	/** Starts the full countdown again. */
	resume(id: number) {
		const timer = this.#timers.get(id);
		if (!timer) return;
		timer.paused = false;
		this.#schedule(id);
	}

	dismiss(id: number) {
		clearTimeout(this.#timers.get(id)?.handle);
		this.#timers.delete(id);
		this.items = this.items.filter((t) => t.id !== id);
	}

	#schedule(id: number) {
		const timer = this.#timers.get(id);
		if (!timer) return;
		clearTimeout(timer.handle);
		const toast = this.items.find((t) => t.id === id);
		if (!toast || toast.kind === 'error' || toast.link || timer.paused) return;
		timer.handle = setTimeout(() => {
			if (timer.hold()) this.#schedule(id);
			else this.dismiss(id);
		}, TOAST_MS);
	}
}
