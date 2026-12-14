import { describe, expect, it } from 'vitest';
import { eventFor, isControlName, track, trackView } from '#lib/client/analytics.ts';

describe('analytics', () => {
	it('builds an event with its view and every other parameter cleared', () => {
		expect(eventFor('ui_click', { control: 'send' }, 'session')).toEqual({
			event: 'ui_click',
			view: 'session',
			control: 'send',
			page_path: undefined,
			model: undefined,
			kind: undefined,
			outcome: undefined,
			method: undefined,
			storage: undefined,
			from: undefined
		});
	});

	it('accepts only lower-case control names joined by underscores', () => {
		expect(isControlName('apply_recipe')).toBe(true);
		expect(isControlName('send2')).toBe(true);
		expect(isControlName('Send')).toBe(false);
		expect(isControlName('my prompt')).toBe(false);
		expect(isControlName('')).toBe(false);
		expect(isControlName('a'.repeat(41))).toBe(false);
	});

	it('does nothing outside a browser', () => {
		expect(() => track('backup_library', {})).not.toThrow();
		expect(() => trackView('library')).not.toThrow();
	});
});
