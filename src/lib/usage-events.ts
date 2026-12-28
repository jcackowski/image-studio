/**
 * What the app's usage events may hold, shared by the app that sends them (`client/analytics.ts`) and the Worker that
 * stores them (`worker/events.js`). Wrangler bundles this file into the Worker, so it imports nothing.
 */

/** The live site: the only address that sends events, and the only one the Worker accepts them from. */
export const LIVE_HOST = 'imagestudio.jaycackowski.com';

/** Where events are sent, on the site itself. */
export const EVENTS_PATH = '/api/events';

/** Every event. `client/analytics.ts` says what each one's slots mean, and fails type-checking if the two differ. */
export const EVENT_NAMES = [
	'page_view',
	'ui_click',
	'generate_image',
	'connect_openrouter',
	'open_library',
	'create_recipe',
	'backup_library',
	'restore_library',
	'app_install'
] as const;

/** The four slots: what was acted on, which way, how it ended, where it started. */
export const SLOTS = ['target', 'variant', 'result', 'source'] as const;

/** What an event is reported from: an app view, or setup before the library opens. */
export const TRACKED_VIEWS = [
	'setup',
	'library',
	'session',
	'trash',
	'alltrash',
	'usage',
	'recipes',
	'settings',
	'help'
] as const;

/** phone: the app's phone layout. */
export const DEVICES = ['phone', 'desktop'] as const;

/** A slot's value: a short name or model id (`google/model-1:free`). No spaces, so typed text can't pass. */
export const SLOT_VALUE = /^[a-z0-9][a-z0-9._:/~-]{0,79}$/i;

/** A visit's random id. */
export const VISIT_ID = /^[0-9a-f-]{36}$/;

/** The most events in one request, and the longest its text may be. */
export const MAX_BATCH = 50;
export const MAX_BODY = 16_384;

/** One event as sent. A slot the event doesn't use is left out. */
export type SentEvent = {
	event: (typeof EVENT_NAMES)[number];
	view: (typeof TRACKED_VIEWS)[number];
	/** Whole seconds since the page loaded: a batch is stored under the time it arrives. */
	at: number;
} & Partial<Record<(typeof SLOTS)[number], string>>;

/** One request's body. */
export interface EventBatch {
	visit: string;
	device: (typeof DEVICES)[number];
	events: SentEvent[];
}
