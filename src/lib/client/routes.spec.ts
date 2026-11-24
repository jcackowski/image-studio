import { describe, expect, it } from 'vitest';
import { fromOldHash, routes, viewOf } from '#lib/client/routes.ts';

describe('routes', () => {
	it('maps route ids to views', () => {
		expect(viewOf('/')).toBe('library');
		expect(viewOf('/session/[[id=session]]')).toBe('session');
		expect(viewOf('/trash')).toBe('trash');
		expect(viewOf('/all-trash')).toBe('alltrash');
		expect(viewOf('/usage')).toBe('usage');
		expect(viewOf(null)).toBe('library');
	});

	it('redirects links from the hash-based version', () => {
		expect(fromOldHash('#session/s_0123456789ab')).toBe(routes.session('s_0123456789ab'));
		expect(fromOldHash('#new')).toBe('/session');
		expect(fromOldHash('#all-trash')).toBe('/all-trash');
		expect(fromOldHash('#library')).toBe('/');
		expect(fromOldHash('#something')).toBeNull();
		expect(fromOldHash('')).toBeNull();
	});
});
