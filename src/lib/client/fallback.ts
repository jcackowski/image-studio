/**
 * The paid backup for free text models (Clean up and Plan): when a free model is slow or every free model
 * fails, offer the paid model, or switch to it on its own, as Settings' "Paid fallback" section says.
 */
import { DEFAULT_PAID_FALLBACK, SLOW_AFTER_MS } from '#lib/config.ts';
import type { Composer, SlowNotice } from '#lib/client/composer.svelte.ts';
import { readPref, writePref } from '#lib/client/prefs.ts';
import type { CleanupModelInfo } from '#lib/types.ts';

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

const MODEL_KEY = 'paid-fallback-model';

/** The backup model saved in this browser, or null for the default. */
export function readFallbackModel(): string | null {
	return readPref(MODEL_KEY);
}

export function writeFallbackModel(id: string): void {
	writePref(MODEL_KEY, id === DEFAULT_PAID_FALLBACK ? null : id);
}

/** Whether a model can be the backup: paid, and reads images (Clean up sends them). */
export function canBeBackup(m: CleanupModelInfo): boolean {
	return m.vision && !m.free;
}

/**
 * The backup model to use: the saved one while OpenRouter still lists it as a paid model that reads images, otherwise
 * the default, with `gone` set so Settings can say so. Without a loaded list the saved model is used as it is.
 */
export function resolveFallbackModel(saved: string | null, models: CleanupModelInfo[]): { id: string; gone: boolean } {
	if (!saved || saved === DEFAULT_PAID_FALLBACK) return { id: DEFAULT_PAID_FALLBACK, gone: false };
	if (models.length === 0 || models.some((m) => m.id === saved && canBeBackup(m))) return { id: saved, gone: false };
	return { id: DEFAULT_PAID_FALLBACK, gone: true };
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

/**
 * Runs one free-model task, offering or switching to the paid model `paid` as the setting says. Aborting `signal`
 * stops the task at any stage: the call in progress is aborted, an open notice closes, and the paid model is not
 * called. The result is then whatever the aborted call returned (normally `stopped`).
 */
export async function withPaidFallback<R extends { ok: boolean; stopped?: boolean }>(
	c: Composer,
	task: SlowNotice['task'],
	free: boolean,
	paid: string,
	run: (o: { only?: string; signal?: AbortSignal }) => Promise<R>,
	onswitch: (why: 'slow' | 'failed', auto: boolean) => void,
	signal?: AbortSignal
): Promise<R> {
	if (!free) return run({ signal });
	const onstop = () => {
		if (c.slow) closeNotice(c, 'cancel');
	};
	signal?.addEventListener('abort', onstop);
	try {
		const pref = readFallbackPref();
		const ctrl = new AbortController();
		let switched: boolean | null = null;
		const timer = setTimeout(async () => {
			if (pref === 'paid') {
				switched = true;
				ctrl.abort();
			} else if (pref === 'ask' && (await ask(c, { task, failed: false })) === 'paid' && !signal?.aborted) {
				switched = false;
				ctrl.abort();
			}
		}, SLOW_AFTER_MS);
		let res: R;
		try {
			res = await run({ signal: signal ? AbortSignal.any([signal, ctrl.signal]) : ctrl.signal });
		} finally {
			clearTimeout(timer);
			if (c.slow && !c.slow.failed) closeNotice(c);
		}
		if (signal?.aborted) return res;
		if (switched !== null) {
			onswitch('slow', switched);
			return run({ only: paid, signal });
		}
		if (res.ok || res.stopped) return res;
		if (pref === 'paid') {
			onswitch('failed', true);
			return run({ only: paid, signal });
		}
		if ((await ask(c, { task, failed: true })) === 'paid' && !signal?.aborted) {
			onswitch('failed', false);
			return run({ only: paid, signal });
		}
		return res;
	} finally {
		signal?.removeEventListener('abort', onstop);
	}
}
