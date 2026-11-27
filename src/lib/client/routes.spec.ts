import { describe, expect, it } from 'vitest';
import { viewOf } from '#lib/client/routes.ts';

describe('routes', () => {
	it('maps route ids to views', () => {
		expect(viewOf('/')).toBe('library');
		expect(viewOf('/session/[[id=session]]')).toBe('session');
		expect(viewOf('/trash')).toBe('trash');
		expect(viewOf('/all-trash')).toBe('alltrash');
		expect(viewOf('/usage')).toBe('usage');
		expect(viewOf('/settings')).toBe('settings');
		expect(viewOf('/help')).toBe('help');
		expect(viewOf('/recipes/[[id=recipe]]')).toBe('recipes');
		expect(viewOf(null)).toBe('library');
	});
});
