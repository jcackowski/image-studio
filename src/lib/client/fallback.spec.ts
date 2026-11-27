import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFallbackModel, resolveFallbackModel, writeFallbackModel } from '#lib/client/fallback.ts';
import { DEFAULT_PAID_FALLBACK } from '#lib/config.ts';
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
