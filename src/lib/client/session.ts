/**
 * Only one tab or window uses the library at a time, so two never write to the folder at once.
 * The tab holding the Web Lock is the one in use. Taking over steals the lock and says so on a
 * BroadcastChannel, because the Web Locks docs don't say how the old holder learns it lost the lock.
 * Not on the dev server: see claim.
 */
const NAME = 'image-studio-session';

let channel: BroadcastChannel | null = null;
let releaseHeld: (() => void) | null = null;
let lost: (() => void) | null = null;

function listen() {
	if (channel) return;
	channel = new BroadcastChannel(NAME);
	// BroadcastChannel doesn't deliver a message to the channel that sent it, so this only hears other tabs.
	channel.onmessage = (e) => {
		if (e.data === 'taken' && releaseHeld) dropSession();
	};
}

function dropSession() {
	releaseHeld?.();
	releaseHeld = null;
	const notify = lost;
	lost = null;
	notify?.();
}

/**
 * Tries to become the tab in use. With `takeOver`, takes it from whichever tab has it.
 * Resolves true when this tab now holds it; `onLost` runs if another tab takes over later.
 */
export function claim(onLost: () => void, takeOver = false): Promise<boolean> {
	// The dev server lets several tabs use the library at once, so changes can be watched in more than one window.
	// They can then overwrite each other's writes to the same file. The build (and `npm run start`) always locks.
	if (import.meta.env.DEV) return Promise.resolve(true);
	listen();
	return new Promise((resolve) => {
		const options: LockOptions = takeOver ? { steal: true } : { ifAvailable: true };
		navigator.locks
			.request(NAME, options, (lock) => {
				if (!lock) {
					resolve(false);
					return;
				}
				lost = onLost;
				if (takeOver) channel!.postMessage('taken');
				resolve(true);
				// Held until this page closes or another tab takes over.
				return new Promise<void>((r) => (releaseHeld = r));
			})
			// The holder whose lock was stolen may see its request fail; either way it has lost the session.
			.catch(() => {
				if (releaseHeld) dropSession();
			});
	});
}
