import type { RefRole } from './types';

/** Dev server port. `npm run start` previews the static build on 5200. */
export const DEV_PORT = 5198;

/** Paid image models tried in order when a generation fails transiently. */
export const GENERATION_CHAIN = [
	'google/gemini-nano-banana-2.1',
	'google/gemini-3.1-flash-image',
	'google/gemini-3-pro-image',
	'google/gemini-2.5-flash-image'
];

/** Free vision models used to clean up the idea into a prompt, tried in order. */
export const CLEANUP_CHAIN = [
	'nvidia/nemotron-3.5-super-vl:free',
	'inclusionai/ling-3.2-flash:free',
	'particle-ai/particle-1:free'
];

export const CLEANUP_SEED = 7;

/** What a 1K Nano Banana 2.1 image costs in practice, for the "about N images" estimates on setup. */
export const USD_PER_IMAGE_ESTIMATE = 0.041;

/** Spending limits offered for a key made with Connect OpenRouter, in US dollars. */
export const LIMIT_CHOICES = [5, 10, 20] as const;
export const DEFAULT_LIMIT = 10;

/** How long a key made with Connect OpenRouter lasts; one of the values OpenRouter's auth page accepts. */
export const KEY_EXPIRATION = '90-days';

/** Bump when the cleanup system prompt changes, so cached drafts are not reused. */
export const CLEANUP_PROMPT_VERSION = 4;

/** Used when neither you nor the cleanup model chose a value. */
export const DEFAULTS = { aspect_ratio: '1:1', resolution: '1K' };

/** When references must be trimmed, they are kept in this order. */
export const ROLE_ORDER: readonly RefRole[] = [
	'edit-target',
	'subject',
	'style',
	'composition',
	'other'
];
