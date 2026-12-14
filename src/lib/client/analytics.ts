/**
 * Usage analytics: which views and controls get used, so the app can be improved where it matters.
 *
 * Events go to `window.dataLayer`; Google Tag Manager (loaded by `static/gtm-init.js`, on the live site only)
 * sends them to Google Analytics. A parameter never carries anything the user typed or named: no prompts, names,
 * file names, ids or keys. Page paths are the view only (`/session`, never `/session/<id>`).
 */
import type { View } from '#lib/client/routes.ts';

/** What a page view or event is reported from: an app view, or setup before the library opens. */
export type TrackedView = View | 'setup';

interface Events {
	page_view: Record<string, never>;
	ui_click: { control: string };
	generate_image: { model: string; kind: 'new' | 'edit' | 'marked'; outcome: 'done' | 'fallback' | 'not_pasted' | 'unsaved' | 'failed' };
	connect_openrouter: { method: 'connect' | 'own_key'; outcome: 'ok' | 'failed' };
	open_library: { storage: 'picked' | 'browser'; from: 'setup' | 'saved' | 'settings' };
	create_recipe: { from: 'blank' | 'session' };
	backup_library: Record<string, never>;
	restore_library: { storage: 'picked' | 'browser' };
	app_install: Record<string, never>;
}

export type EventName = keyof Events;

/**
 * Every parameter any event uses. Tag Manager keeps the last value pushed for a key, so each event clears the ones
 * it doesn't set; otherwise a click would be reported with the model of the last image.
 */
const PARAMS = ['control', 'model', 'kind', 'outcome', 'method', 'storage', 'from'] as const;

/** A `data-track` name: lower-case words joined by underscores. */
const CONTROL = /^[a-z][a-z0-9_]{0,39}$/;

let current: TrackedView = 'setup';

/** A view's path as reported: `/` for the Library, `/<view>` otherwise. Tag Manager builds the page address from it. */
export function pathOf(view: TrackedView): string {
	return view === 'library' ? '/' : `/${view}`;
}

/** The object pushed for an event: its parameters, the current view and its path, and every other parameter cleared. */
export function eventFor<E extends EventName>(event: E, params: Events[E], view: TrackedView): Record<string, unknown> {
	const cleared = Object.fromEntries(PARAMS.map((p) => [p, undefined]));
	return { event, ...cleared, view, page_path: pathOf(view), ...params };
}

export function isControlName(name: string): boolean {
	return CONTROL.test(name);
}

/** Reports an event. Does nothing outside a browser; before Tag Manager loads, the push waits in the queue. */
export function track<E extends EventName>(event: E, params: Events[E]): void {
	if (typeof window === 'undefined') return;
	window.dataLayer ??= [];
	window.dataLayer.push(eventFor(event, params, current));
}

/** Reports a page view for a view; later events are reported from it. */
export function trackView(view: TrackedView): void {
	current = view;
	track('page_view', {});
}

/**
 * Starts reporting clicks on controls marked `data-track="name"` and app installs. Returns a function that stops.
 * One listener for the page, in the capture phase, so a control that stops its click from bubbling still counts.
 */
export function startTracking(): () => void {
	const onClick = (e: MouseEvent) => {
		const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-track]') : null;
		const control = el?.dataset.track;
		if (control && isControlName(control)) track('ui_click', { control });
	};
	const onInstall = () => track('app_install', {});
	document.addEventListener('click', onClick, true);
	window.addEventListener('appinstalled', onInstall);
	return () => {
		document.removeEventListener('click', onClick, true);
		window.removeEventListener('appinstalled', onInstall);
	};
}

declare global {
	interface Window {
		dataLayer?: unknown[];
	}
}
