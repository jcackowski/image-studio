import { describe, expect, it } from 'vitest';
import { eventFor, isControlName, pathOf, RETIRED_CONTROLS, track, trackView } from '#lib/client/analytics.ts';

/** Every component's source, to read the control names it reports. */
const components = import.meta.glob<string>('/src/**/*.svelte', { query: '?raw', import: 'default', eager: true });

/** Literal names given as `data-track="…"` or `track="…"`; for a name built from a value (`layout_{o.value}`), the part before it. */
function controlNames(): { file: string; name: string; partial: boolean }[] {
	return Object.entries(components).flatMap(([file, src]) =>
		[...src.matchAll(/(?:data-track|\btrack)="([^"]+)"/g)].map((m) => {
			const brace = m[1].indexOf('{');
			return { file, name: brace < 0 ? m[1] : m[1].slice(0, brace), partial: brace >= 0 };
		})
	);
}

describe('analytics', () => {
	it('builds an event with its view and the slots it does not use cleared', () => {
		expect(eventFor('ui_click', { target: 'send' }, 'session')).toEqual({
			event: 'ui_click',
			view: 'session',
			page_path: '/session',
			target: 'send',
			variant: undefined,
			result: undefined,
			source: undefined
		});
	});

	it('reports the Library as / and other views by name', () => {
		expect(pathOf('library')).toBe('/');
		expect(pathOf('setup')).toBe('/setup');
		expect(pathOf('alltrash')).toBe('/alltrash');
	});

	it('accepts only lower-case control names joined by underscores', () => {
		expect(isControlName('apply_recipe')).toBe(true);
		expect(isControlName('send2')).toBe(true);
		expect(isControlName('Send')).toBe(false);
		expect(isControlName('my prompt')).toBe(false);
		expect(isControlName('')).toBe(false);
		expect(isControlName('a'.repeat(41))).toBe(false);
	});

	it('finds the control names in components', () => {
		expect(controlNames().some((c) => c.name === 'send' && !c.partial)).toBe(true);
	});

	it('names every tracked control by the naming rule', () => {
		const bad = controlNames().filter((c) => !isControlName(c.partial ? `${c.name}x` : c.name));
		expect(bad).toEqual([]);
	});

	it('never reuses a retired control name', () => {
		const reused = controlNames().filter((c) =>
			RETIRED_CONTROLS.some((r) => (c.partial ? r.startsWith(c.name) : r === c.name))
		);
		expect(reused).toEqual([]);
	});

	it('does nothing outside a browser', () => {
		expect(() => track('backup_library', {})).not.toThrow();
		expect(() => trackView('library')).not.toThrow();
	});
});
