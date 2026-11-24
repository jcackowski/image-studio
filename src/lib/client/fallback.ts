/**
 * The paid fallback for free text models (Clean up and Plan): when a free model is slow or every free model
 * fails, offer the paid model, or switch to it on its own, as the "When free models are slow" setting says.
 */
import { PAID_FALLBACK, SLOW_AFTER_MS } from '#lib/config.ts';
import type { Composer, SlowNotice } from '#lib/client/composer.svelte.ts';
import { readPref, writePref } from '#lib/client/prefs.ts';

/** Ask each time, always switch to the paid model, or keep waiting for the free ones. */
export type FallbackPref = 'ask' | 'paid' | 'wait';

const KEY = 'paid-fallback';

export function readFallbackPref(): FallbackPref {
	const v = readPref(KEY);
	return v === 'paid' || v === 'wait' ? v : 'ask';
}

export function writeFallbackPref(v: FallbackPref): void {
	writePref(KEY, v === 'ask' ? null : v);
}

type Decision = 'paid' | 'wait' | 'cancel';

/** The answer the notice is waiting for, per session. */
const waiting = new WeakMap<Composer, (d: Decision) => void>();

function ask(c: Composer, notice: SlowNotice): Promise<Decision> {
	waiting.get(c)?.('wait');
	c.slow = notice;
	return new Promise((resolve) => waiting.set(c, resolve));
}

function closeNotice(c: Composer, d: Decision = 'wait') {
	c.slow = null;
	const resolve = waiting.get(c);
	waiting.delete(c);
	resolve?.(d);
}

/** The notice's buttons. `remember` saves the choice as the setting ("Don't ask again"). */
export function decide(c: Composer, d: Decision, remember = false) {
	if (remember && d !== 'cancel') writeFallbackPref(d);
	closeNotice(c, d);
}

/** Runs one free-model task, offering or switching to the paid model as the setting says. */
export async function withPaidFallback<R extends { ok: boolean; stopped?: boolean }>(
	c: Composer,
	task: SlowNotice['task'],
	free: boolean,
	run: (o: { only?: string; signal?: AbortSignal }) => Promise<R>,
	onswitch: (why: 'slow' | 'failed', auto: boolean) => void
): Promise<R> {
	if (!free) return run({});
	const pref = readFallbackPref();
	const ctrl = new AbortController();
	let switched: boolean | null = null;
	const timer = setTimeout(async () => {
		if (pref === 'paid') {
			switched = true;
			ctrl.abort();
		} else if (pref === 'ask' && (await ask(c, { task, failed: false })) === 'paid') {
			switched = false;
			ctrl.abort();
		}
	}, SLOW_AFTER_MS);
	let res: R;
	try {
		res = await run({ signal: ctrl.signal });
	} finally {
		clearTimeout(timer);
		if (c.slow && !c.slow.failed) closeNotice(c);
	}
	if (switched !== null) {
		onswitch('slow', switched);
		return run({ only: PAID_FALLBACK });
	}
	if (res.ok || res.stopped) return res;
	if (pref === 'paid') {
		onswitch('failed', true);
		return run({ only: PAID_FALLBACK });
	}
	if ((await ask(c, { task, failed: true })) === 'paid') {
		onswitch('failed', false);
		return run({ only: PAID_FALLBACK });
	}
	return res;
}
