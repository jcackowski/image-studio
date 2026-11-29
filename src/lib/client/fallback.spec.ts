import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Composer } from '#lib/client/composer.svelte.ts';
import { decide, readFallbackModel, resolveFallbackModel, withPaidFallback, writeFallbackModel } from '#lib/client/fallback.ts';
import { DEFAULT_PAID_FALLBACK, SLOW_AFTER_MS } from '#lib/config.ts';
import type { CleanupModelInfo } from '#lib/types.ts';

function model(id: string, o: Partial<CleanupModelInfo> = {}): CleanupModelInfo {
	return { id, name: id, free: false, pricing: { prompt: 1e-6, completion: 2e-6 }, vision: true, params: [], ...o };
}

describe('backup model pref', () => {
	let store: Map<string, string>;
	beforeEach(() => {
		store = new Map();
		vi.stubGlobal('localStorage', {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => void store.set(k, v),
			removeItem: (k: string) => void store.delete(k)
		});
	});
	afterEach(() => vi.unstubAllGlobals());

	it('reads null when nothing is saved', () => {
		expect(readFallbackModel()).toBeNull();
	});

	it('saves a chosen model and reads it back', () => {
		writeFallbackModel('acme/vision-pro');
		expect(readFallbackModel()).toBe('acme/vision-pro');
	});

	it('choosing the default removes the saved value', () => {
		writeFallbackModel('acme/vision-pro');
		writeFallbackModel(DEFAULT_PAID_FALLBACK);
		expect(readFallbackModel()).toBeNull();
		expect(store.size).toBe(0);
	});
});

describe('withPaidFallback stopping', () => {
	type Res = { ok: boolean; stopped?: boolean };
	interface Call {
		only?: string;
		signal?: AbortSignal;
	}
	let calls: Call[];
	let c: Composer;

	/** Free calls wait until aborted; the paid call answers after 1 s unless aborted first. */
	const run = (o: Call) => {
		calls.push(o);
		return new Promise<Res>((resolve) => {
			o.signal?.addEventListener('abort', () => resolve({ ok: false, stopped: true }));
			if (o.only) setTimeout(() => resolve({ ok: true }), 1_000);
		});
	};
	const start = (signal?: AbortSignal) => withPaidFallback(c, 'cleanup', true, 'paid/model', run, () => {}, signal);

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
		calls = [];
		c = { slow: null } as unknown as Composer;
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('stops the free chain before the slow notice, without a paid call', async () => {
		const ctrl = new AbortController();
		const pending = start(ctrl.signal);
		await vi.advanceTimersByTimeAsync(1_000);
		ctrl.abort();
		expect(await pending).toEqual({ ok: false, stopped: true });
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		expect(calls).toHaveLength(1);
		expect(c.slow).toBeNull();
	});

	it('closes the slow notice when stopped while it waits, without a paid call', async () => {
		const ctrl = new AbortController();
		const pending = start(ctrl.signal);
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		expect(c.slow).toEqual({ task: 'cleanup', failed: false });
		ctrl.abort();
		expect(await pending).toEqual({ ok: false, stopped: true });
		expect(c.slow).toBeNull();
		expect(calls).toHaveLength(1);
	});

	it('aborts the paid call when stopped during it', async () => {
		const ctrl = new AbortController();
		const pending = start(ctrl.signal);
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		decide(c, 'paid');
		await vi.advanceTimersByTimeAsync(0);
		expect(calls).toHaveLength(2);
		expect(calls[1]).toMatchObject({ only: 'paid/model' });
		ctrl.abort();
		expect(await pending).toEqual({ ok: false, stopped: true });
		expect(calls[1].signal?.aborted).toBe(true);
	});

	it('still switches to the paid model when nothing stops it', async () => {
		const pending = start();
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		decide(c, 'paid');
		await vi.advanceTimersByTimeAsync(1_000);
		expect(await pending).toEqual({ ok: true });
		expect(calls.map((x) => x.only)).toEqual([undefined, 'paid/model']);
	});

	it('passes the signal to a paid chosen model', async () => {
		const ctrl = new AbortController();
		const pending = withPaidFallback(c, 'cleanup', false, 'paid/model', (o) => run({ ...o, only: 'chosen/paid' }), () => {}, ctrl.signal);
		ctrl.abort();
		expect(await pending).toEqual({ ok: false, stopped: true });
	});
});

describe('resolveFallbackModel', () => {
	const list = [model(DEFAULT_PAID_FALLBACK), model('acme/vision-pro'), model('acme/text-only'), model('acme/free:free')];
	list[2].vision = false;
	list[3].free = true;

	it('uses the default when nothing is saved', () => {
		expect(resolveFallbackModel(null, list)).toEqual({ id: DEFAULT_PAID_FALLBACK, gone: false });
	});

	it('uses a saved model that is listed as paid and reading images', () => {
		expect(resolveFallbackModel('acme/vision-pro', list)).toEqual({ id: 'acme/vision-pro', gone: false });
	});

	it('falls back to the default, marked gone, for an unknown saved model', () => {
		expect(resolveFallbackModel('acme/retired', list)).toEqual({ id: DEFAULT_PAID_FALLBACK, gone: true });
	});

	it('falls back for a saved model that no longer reads images or is free', () => {
		expect(resolveFallbackModel('acme/text-only', list).gone).toBe(true);
		expect(resolveFallbackModel('acme/free:free', list).gone).toBe(true);
	});

	it('keeps the saved model when the list could not be loaded', () => {
		expect(resolveFallbackModel('acme/vision-pro', [])).toEqual({ id: 'acme/vision-pro', gone: false });
	});
});
