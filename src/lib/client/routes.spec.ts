import { describe, expect, it } from 'vitest';
import { routeIdOf, viewOf } from '#lib/client/routes.ts';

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

	it('maps addresses to route ids', () => {
		expect(routeIdOf('/')).toBe('/');
		expect(routeIdOf('/session')).toBe('/session/[[id=session]]');
		expect(routeIdOf('/session/s_0123456789ab')).toBe('/session/[[id=session]]');
		expect(routeIdOf('/recipes')).toBe('/recipes/[[id=recipe]]');
		expect(routeIdOf('/recipes/rc_0123456789ab')).toBe('/recipes/[[id=recipe]]');
		expect(routeIdOf('/all-trash')).toBe('/all-trash');
		expect(routeIdOf('/sessions')).toBe('/sessions');
	});
});
