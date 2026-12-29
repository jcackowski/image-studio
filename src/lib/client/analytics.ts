/**
 * Usage analytics: which views and controls get used, so the app can be improved where it matters.
 *
 * Events go to the site's own Worker (`worker/events.js`), which keeps them in Cloudflare's Workers Analytics Engine.
 * Only the live site sends any. A parameter never carries anything the user typed or named: no prompts, names, file
 * names, ids or keys. A visit is a random id made on each page load and never stored, so visits can't be linked.
 *
 * Every event shares the same four slots. What each slot means is per event, documented here and in the tracking plan
 * (`internal/docs/analytics.md`).
 */
import { readPref, writePref } from '#lib/client/prefs.ts';
import type { View } from '#lib/client/routes.ts';
import { EVENTS_PATH, LIVE_HOST, MAX_BATCH, type EVENT_NAMES, type EventBatch, type SentEvent, type SLOTS, type TRACKED_VIEWS } from '#lib/usage-events.ts';

/** What a page view or event is reported from: an app view, or setup before the library opens. */
export type TrackedView = View | 'setup';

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
export const RETIRED_CONTROLS: readonly string[] = [
	// 2026-12-28, with Plan image; Clean up does its job.
	'plan_prompt',
	'undo_plan',
	'prompt_options'
];

export type EventName = keyof Events;

/**
 * Fails type-checking when an event has a parameter that isn't a slot or isn't text, a retired name comes back, or the
 * events or views differ from the lists the Worker accepts (`usage-events.ts`).
 */
type TextSlots<T extends Record<EventName, Partial<Record<Slot, string>>>> = T;
type Nothing<T extends never> = T;
type ExtraParams = { [E in EventName]: Exclude<keyof Events[E], Slot> }[EventName];
export type EventsCheck = [
	TextSlots<Events>,
	Nothing<ExtraParams>,
	Nothing<Extract<EventName, (typeof RETIRED_EVENTS)[number]>>,
	Nothing<Exclude<EventName, (typeof EVENT_NAMES)[number]>>,
	Nothing<Exclude<(typeof EVENT_NAMES)[number], EventName>>,
	Nothing<Exclude<TrackedView, (typeof TRACKED_VIEWS)[number]>>,
	Nothing<Exclude<(typeof TRACKED_VIEWS)[number], TrackedView>>
];

/** A `data-track` name: lower-case words joined by underscores. */
const CONTROL = /^[a-z][a-z0-9_]{0,39}$/;

/** `?stats=off` in the address stops this browser being counted, for the people who work on the app; `?stats=on` undoes it. */
const STATS_KEY = 'stats';

/** How long to wait after an event for more to send with it. */
const SEND_AFTER_MS = 5000;

let current: TrackedView = 'setup';
/** This page load's visit; null while nothing is sent (before `startTracking`, off the live site, or turned off). */
let visit: Pick<EventBatch, 'visit' | 'device'> | null = null;
let queue: SentEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

export function isControlName(name: string): boolean {
	return CONTROL.test(name);
}

/** Sends what's waiting. A beacon still goes out while the page closes; one that fails is lost, which is fine. */
function send() {
	clearTimeout(timer);
	if (!visit || !queue.length) return;
	const batch: EventBatch = { ...visit, events: queue };
	queue = [];
	navigator.sendBeacon(EVENTS_PATH, JSON.stringify(batch));
}

/** Reports an event from the current view. Does nothing unless this page load is counted. */
export function track<E extends EventName>(event: E, params: Events[E]): void {
	if (!visit) return;
	queue.push({ event, view: current, at: Math.round(performance.now() / 1000), ...params });
	clearTimeout(timer);
	if (queue.length >= MAX_BATCH) send();
	else timer = setTimeout(send, SEND_AFTER_MS);
}

/** Reports a page view for a view; later events are reported from it. */
export function trackView(view: TrackedView): void {
	current = view;
	track('page_view', {});
}

/** Whether this page load is counted: on the live site, unless this browser was turned off. */
function counted(): boolean {
	const choice = new URL(location.href).searchParams.get('stats');
	if (choice === 'off') writePref(STATS_KEY, 'off');
	else if (choice === 'on') writePref(STATS_KEY, null);
	return location.hostname === LIVE_HOST && choice !== 'off' && readPref(STATS_KEY) !== 'off';
}

/**
 * Starts reporting: events from `track`, clicks on controls marked `data-track="name"`, and app installs. Returns a
 * function that stops. One click listener for the page, in the capture phase, so a control that stops its click from
 * bubbling still counts.
 */
export function startTracking(): () => void {
	if (!counted()) return () => {};
	// The same width at which the sidebar and session switch to the phone layout.
	visit = { visit: crypto.randomUUID(), device: matchMedia('(max-width: 50rem)').matches ? 'phone' : 'desktop' };
	const onClick = (e: MouseEvent) => {
		const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-track]') : null;
		const control = el?.dataset.track;
		if (control && isControlName(control)) track('ui_click', { target: control });
	};
	const onInstall = () => track('app_install', {});
	const onHidden = () => {
		if (document.visibilityState === 'hidden') send();
	};
	document.addEventListener('click', onClick, true);
	document.addEventListener('visibilitychange', onHidden);
	window.addEventListener('pagehide', send);
	window.addEventListener('appinstalled', onInstall);
	return () => {
		document.removeEventListener('click', onClick, true);
		document.removeEventListener('visibilitychange', onHidden);
		window.removeEventListener('pagehide', send);
		window.removeEventListener('appinstalled', onInstall);
		send();
		visit = null;
	};
}
