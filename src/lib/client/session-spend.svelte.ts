import { SvelteMap } from 'svelte/reactivity';
import { onLibraryWrite, sessionSpend } from '#lib/data/api.ts';

/** What a session has cost: dollars, and how many of its calls had no reported cost. */
export interface Spend {
	usd: number;
	unpriced: number;
}

const USAGE_FILE = 'usage/usage.jsonl';

/** Each session's spend once read, by session id; read again whenever the usage log is written. */
const spends = new SvelteMap<string, Spend>();
/** Reads under way. Not reactive on purpose: it only keeps a read from starting twice, as library-image.ts's does. */
const loading = new Set<string>();
let watching = false;

async function load(session: string) {
	loading.add(session);
	try {
		const s = await sessionSpend(session);
		spends.set(session, { usd: s.usd, unpriced: s.unpriced });
	} catch {
		// The log couldn't be read; the session shows no total until the next write.
	} finally {
		loading.delete(session);
	}
}

/**
 * A session's spend from the usage log (every call made for it, deleted images included), or undefined until it
 * has been read. Reading it starts the read, as libUrl does for images, and every later write to the log reads it
 * again, so it stays current without anything else asking.
 */
export function spendOf(session: string): Spend | undefined {
	if (!watching) {
		watching = true;
		onLibraryWrite((path) => {
			if (path !== USAGE_FILE) return;
			for (const id of spends.keys()) void load(id);
		});
	}
	if (!spends.has(session) && !loading.has(session)) void load(session);
	return spends.get(session);
}
