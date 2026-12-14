/**
 * Usage analytics: which views and controls get used, so the app can be improved where it matters.
 *
 * Events go to `window.dataLayer`; Google Tag Manager (loaded by `static/gtm-init.js`, on the live site only)
 * sends every one of them to Google Analytics, whatever its name. A parameter never carries anything the user typed
 * or named: no prompts, names, file names, ids or keys. Page paths are the view only (`/session`, never `/session/<id>`).
 *
 * Every event shares the same four slots, so a new event needs no change in Tag Manager or Analytics. What each slot
 * means is per event, documented here and in the tracking plan (`docs/analytics.md`).
 */
import type { View } from '#lib/client/routes.ts';

/** What a page view or event is reported from: an app view, or setup before the library opens. */
export type TrackedView = View | 'setup';

/** The four slots: what was acted on, which way, how it ended, where it started. */
export const SLOTS = ['target', 'variant', 'result', 'source'] as const;
type Slot = (typeof SLOTS)[number];

interface Events {
	page_view: Record<never, never>;
	ui_click: {
		/** The control's `data-track` name. */
		target: string;
	};
	generate_image: {
		/** The model id. */
		target: string;
		/** A new image, an edit of the working image, or marked areas. */
		variant: 'new' | 'edit' | 'marked';
		/** fallback: another model was offered. */
		result: 'done' | 'fallback' | 'not_pasted' | 'unsaved' | 'failed';
	};
	connect_openrouter: {
		/** Connect OpenRouter, or a pasted key. */
		variant: 'connect' | 'own_key';
		result: 'ok' | 'failed';
	};
	open_library: {
		/** Where the library lives. */
		variant: 'picked' | 'browser';
		/** setup: from the setup screen; saved: straight in on a visit; settings: the folder or key changed. */
		source: 'setup' | 'saved' | 'settings';
	};
	create_recipe: {
		/** blank: New recipe; session: Save as recipe. */
		source: 'blank' | 'session';
	};
	backup_library: Record<never, never>;
	restore_library: {
		/** Where the library is restored to. */
		variant: 'picked' | 'browser';
	};
	app_install: Record<never, never>;
}

/**
 * Event names that were sent once and are no longer. Analytics keeps their data under the name, so a name is never
 * reused for something else: `npm run check` fails if one comes back. Add the date it stopped and what replaced it.
 */
const RETIRED_EVENTS = [] as const satisfies readonly string[];

/** `data-track` names that were sent once and are no longer; `analytics.spec.ts` fails if one is used again. */
export const RETIRED_CONTROLS: readonly string[] = [];

export type EventName = keyof Events;

/** Fails type-checking when an event has a parameter that isn't a slot or isn't text, or a retired name comes back. */
type TextSlots<T extends Record<EventName, Partial<Record<Slot, string>>>> = T;
type Nothing<T extends never> = T;
type ExtraParams = { [E in EventName]: Exclude<keyof Events[E], Slot> }[EventName];
export type EventsCheck = [
	TextSlots<Events>,
	Nothing<ExtraParams>,
	Nothing<Extract<EventName, (typeof RETIRED_EVENTS)[number]>>
];

/** A `data-track` name: lower-case words joined by underscores. */
const CONTROL = /^[a-z][a-z0-9_]{0,39}$/;

let current: TrackedView = 'setup';

/** A view's path as reported: `/` for the Library, `/<view>` otherwise. Tag Manager builds the page address from it. */
export function pathOf(view: TrackedView): string {
	return view === 'library' ? '/' : `/${view}`;
}

/**
 * The object pushed for an event: its slots, the current view and its path. Tag Manager keeps the last value pushed
 * for a key, so the slots an event doesn't use are cleared; otherwise a click would carry the last image's model.
 */
export function eventFor<E extends EventName>(event: E, params: Events[E], view: TrackedView): Record<string, unknown> {
	const cleared = Object.fromEntries(SLOTS.map((s) => [s, undefined]));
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
		if (control && isControlName(control)) track('ui_click', { target: control });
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
