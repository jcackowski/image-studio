import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isControlName, RETIRED_CONTROLS, startTracking, track, trackView } from '#lib/client/analytics.ts';
import { EVENTS_PATH, LIVE_HOST, MAX_BATCH, VISIT_ID, type EventBatch } from '#lib/usage-events.ts';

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
});

describe('sending', () => {
	const sent = vi.fn();
	const prefs = new Map<string, string>();
	let stop = () => {};

	/** A page load at an address, with a page and window that only take listeners. */
	function open(href: string) {
		const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
		vi.stubGlobal('location', new URL(href));
		vi.stubGlobal('document', page);
		vi.stubGlobal('window', new EventTarget());
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		vi.stubGlobal('navigator', { sendBeacon: sent });
		vi.stubGlobal('localStorage', {
			getItem: (k: string) => prefs.get(k) ?? null,
			setItem: (k: string, v: string) => prefs.set(k, v),
			removeItem: (k: string) => prefs.delete(k)
		});
		stop = startTracking();
		return page;
	}
	const batches = (): EventBatch[] => sent.mock.calls.map(([, body]) => JSON.parse(body));

	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		stop();
		prefs.clear();
		sent.mockReset();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('sends events together a few seconds after the last one, each with its view and only the slots it uses', () => {
		open(`https://${LIVE_HOST}/session/abc`);
		trackView('session');
		track('ui_click', { target: 'send' });
		expect(sent).not.toHaveBeenCalled();
		vi.advanceTimersByTime(5000);
		expect(sent).toHaveBeenCalledTimes(1);
		expect(sent.mock.calls[0][0]).toBe(EVENTS_PATH);
		const at = expect.any(Number);
		expect(batches()[0]).toEqual({
			visit: expect.stringMatching(VISIT_ID),
			device: 'phone',
			events: [
				{ event: 'page_view', view: 'session', at },
				{ event: 'ui_click', view: 'session', at, target: 'send' }
			]
		});
	});

	it('sends a full batch at once, and what is left when the page is hidden', () => {
		const page = open(`https://${LIVE_HOST}/`);
		for (let i = 0; i <= MAX_BATCH; i++) track('ui_click', { target: 'send' });
		expect(batches().map((b) => b.events.length)).toEqual([MAX_BATCH]);
		page.visibilityState = 'hidden';
		page.dispatchEvent(new Event('visibilitychange'));
		expect(batches().map((b) => b.events.length)).toEqual([MAX_BATCH, 1]);
	});

	it('sends nothing off the live site', () => {
		for (const href of ['http://127.0.0.1:5198/', 'https://image-studio.jaycackowski.workers.dev/']) {
			open(href);
			track('backup_library', {});
			stop();
		}
		expect(sent).not.toHaveBeenCalled();
	});

	it('stops counting a browser opened with ?stats=off until ?stats=on', () => {
		const visitTo = (path: string) => {
			open(`https://${LIVE_HOST}${path}`);
			track('backup_library', {});
			stop();
			return sent.mock.calls.length;
		};
		expect(visitTo('/?stats=off')).toBe(0);
		expect(visitTo('/')).toBe(0);
		expect(visitTo('/?stats=on')).toBe(1);
		expect(visitTo('/')).toBe(2);
	});
});
