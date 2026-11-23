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

/** Short names you can type instead of a full model id. */
export const IMAGE_ALIASES: Record<string, string> = {
	'nano-banana': 'google/gemini-nano-banana-2.1',
	'nano-banana-2': 'google/gemini-3.1-flash-image',
	'nano-banana-lite': 'google/gemini-3.1-flash-lite-image',
	'nano-banana-pro': 'google/gemini-3-pro-image',
	'nano-banana-1': 'google/gemini-2.5-flash-image',
	seedream: 'bytedance-seed/seedream-5-5',
	'seedream-flash': 'bytedance-seed/seedream-5-0-flash',
	'gpt-image': 'openai/gpt-image-2.6-sunburst',
	'gpt-image-flare': 'openai/gpt-image-2.6-flare',
	flux: 'black-forest-labs/flux-3-image',
	'flux-klein': 'black-forest-labs/flux-3-image-klein',
	recraft: 'recraft/recraft-v4.1',
	'recraft-vector': 'recraft/recraft-v4.1-vector',
	grok: 'x-ai/grok-imagine-image-2.0',
	krea: 'krea/krea-2-large',
	riverflow: 'sourceful/riverflow-v2.6-pro',
	qwen: 'qwen/qwen-image-3-pro',
	mai: 'microsoft/mai-image-2.6',
	muse: 'meta/muse-image'
};
