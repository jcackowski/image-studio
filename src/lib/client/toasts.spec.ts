import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOAST_MS, Toasts } from '#lib/client/toasts.svelte.ts';

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

const texts = (t: Toasts) => t.items.map((i) => i.text);

describe('Toasts', () => {
	it('shows a status toast and removes it after TOAST_MS', () => {
		const t = new Toasts();
		t.set('a:status', 'status', 'Saved.');
		expect(texts(t)).toEqual(['Saved.']);
		vi.advanceTimersByTime(TOAST_MS - 1);
		expect(texts(t)).toEqual(['Saved.']);
		vi.advanceTimersByTime(1);
		expect(texts(t)).toEqual([]);
	});

	it('replaces the text under the same key in place and restarts the countdown', () => {
		const t = new Toasts();
		t.set('a:status', 'status', 'Generating…');
		const id = t.items[0].id;
		vi.advanceTimersByTime(TOAST_MS - 100);
		t.set('a:status', 'status', 'Saved 1 image.');
		expect(t.items).toHaveLength(1);
		expect(t.items[0]).toMatchObject({ id, text: 'Saved 1 image.' });
		vi.advanceTimersByTime(TOAST_MS - 1);
		expect(t.items).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(t.items).toHaveLength(0);
	});

	it('keeps one toast per key', () => {
		const t = new Toasts();
		t.set('a:status', 'status', 'One');
		t.set('b:status', 'status', 'Two');
		t.set('a:error', 'error', 'Broke');
		expect(texts(t)).toEqual(['One', 'Two', 'Broke']);
	});

	it('removes a toast when its text is cleared', () => {
		const t = new Toasts();
		t.set('a:error', 'error', 'Broke');
		t.set('a:error', 'error', '');
		expect(t.items).toHaveLength(0);
	});

	it('keeps an error until it is dismissed', () => {
		const t = new Toasts();
		t.set('a:error', 'error', 'Broke');
		vi.advanceTimersByTime(TOAST_MS * 10);
		expect(texts(t)).toEqual(['Broke']);
		t.dismiss(t.items[0].id);
		expect(t.items).toHaveLength(0);
	});

	it('keeps a status toast while hold() is true', () => {
		const t = new Toasts();
		let running = true;
		t.set('a:status', 'status', 'Generating…', { hold: () => running });
		vi.advanceTimersByTime(TOAST_MS * 3);
		expect(t.items).toHaveLength(1);
		running = false;
		vi.advanceTimersByTime(TOAST_MS);
		expect(t.items).toHaveLength(0);
	});

	it('pauses the countdown and restarts it in full on resume', () => {
		const t = new Toasts();
		t.set('a:status', 'status', 'Saved.');
		const id = t.items[0].id;
		vi.advanceTimersByTime(TOAST_MS - 100);
		t.pause(id);
		vi.advanceTimersByTime(TOAST_MS * 2);
		expect(t.items).toHaveLength(1);
		t.resume(id);
		vi.advanceTimersByTime(TOAST_MS - 1);
		expect(t.items).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(t.items).toHaveLength(0);
	});

	it('keeps a status toast with a link until it is dismissed', () => {
		const t = new Toasts();
		t.set('a:status', 'status', 'Saved Mara as a recipe.', { link: { href: '/recipes/rc_1', label: 'Open Mara' } });
		vi.advanceTimersByTime(TOAST_MS * 3);
		expect(t.items[0].link).toEqual({ href: '/recipes/rc_1', label: 'Open Mara' });
		t.set('a:status', 'status', 'Renamed.');
		expect(t.items[0].link).toBeUndefined();
		vi.advanceTimersByTime(TOAST_MS);
		expect(t.items).toHaveLength(0);
	});

	it('keeps a status toast set to stay until it is dismissed, and lets a later message under its key go as usual', () => {
		const t = new Toasts();
		t.set('a:status', 'status', 'Updated 2 library files.', { stays: true });
		vi.advanceTimersByTime(TOAST_MS * 3);
		expect(t.items.map((i) => i.text)).toEqual(['Updated 2 library files.']);
		t.set('a:status', 'status', 'Switched to Logo.');
		vi.advanceTimersByTime(TOAST_MS);
		expect(t.items).toHaveLength(0);
		t.set('a:status', 'status', 'Updated 1 library file.', { stays: true });
		t.dismiss(t.items[0].id);
		expect(t.items).toHaveLength(0);
	});
});
