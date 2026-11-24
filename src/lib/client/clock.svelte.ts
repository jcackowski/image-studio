import { createSubscriber } from 'svelte/reactivity';

/**
 * The time, updated every second while something on the page reads it. Nothing ticks when nobody reads it,
 * so a progress display costs nothing once its task ends.
 */
export class Clock {
	#subscribe = createSubscriber((update) => {
		const timer = setInterval(update, 1000);
		return () => clearInterval(timer);
	});

	/** Milliseconds since the epoch, like Date.now(). */
	get now(): number {
		this.#subscribe();
		return Date.now();
	}
}
