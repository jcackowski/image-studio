import type { Aspect, RefRole } from '#lib/types.ts';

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
	'particle-ai/particle-1:free'
];

/** What Clean up starts with unless a session or the browser chose otherwise. Paid, so the first use asks. */
export const DEFAULT_CLEANUP_MODEL = 'anthropic/claude-opus-5.6';
/** What a cleanup with it costs, as the app says it (3 to 6 cents in tests, questions included). */
export const DEFAULT_CLEANUP_COST = 'about 3–6¢';
/** The cheaper paid model offered beside it: about a seventh of the cost, and about twice as slow. */
export const CHEAP_CLEANUP_MODEL = 'moonshotai/kimi-k3.2-flash';
export const CHEAP_CLEANUP_COST = 'under 1¢';

export const CLEANUP_SEED = 7;

/** Labels and hints for the aspects a recipe's Always lines can set. */
export const ASPECT_INFO: Record<Aspect, { label: string; hint: string }> = {
	subject: { label: 'Subject', hint: 'who or what it is: face, product, building' },
	pose: { label: 'Pose', hint: 'how the subject is posed or arranged' },
	composition: { label: 'Composition', hint: 'crop and where things sit' },
	camera: { label: 'Camera', hint: 'angle, distance and lens' },
	setting: { label: 'Setting', hint: 'where it is and what is behind it' },
	lighting: { label: 'Lighting', hint: 'direction, mood and time of day' },
	colour: { label: 'Colour', hint: 'palette and grading' },
	style: { label: 'Style', hint: 'medium and finish: photo, illustration, grain' },
	text: { label: 'Text', hint: 'any lettering in the image' }
};



/** What a 1K Nano Banana 2.1 image costs in practice, for the "about N images" estimates on setup. */
export const USD_PER_IMAGE_ESTIMATE = 0.041;

/** Spending limits offered for a key made with Connect OpenRouter, in US dollars. */
export const LIMIT_CHOICES = [5, 10, 20] as const;
export const DEFAULT_LIMIT = 10;

/** How long a key made with Connect OpenRouter lasts; one of the values OpenRouter's auth page accepts. */
export const KEY_EXPIRATION = '90-days';

/** Bump when the cleanup system prompt or reply changes, so cached replies are not reused. */
export const CLEANUP_PROMPT_VERSION = 14;

/** How many times Clean up may ask before it has to settle the rest itself. */
export const CLEANUP_MAX_ROUNDS = 4;

/** Free text models tried in order to plan an image from a long story. They read text only, which is all Plan sends. */
export const PLAN_CHAIN = [
	'baidu/ernie-5.5-flash-preview:free',
	'particle-ai/particle-1:free',
	'nvidia/nemotron-3.5-super-vl:free'
];

/** The paid backup for Plan and Clean up when nothing else is chosen in Settings. It reads images, which Clean up needs. */
export const DEFAULT_PAID_FALLBACK = 'openai/gpt-6-luna';

/** How long a free model may take before the paid model is offered. */
export const SLOW_AFTER_MS = 20_000;

/** Typed text this long or longer, before the first image, has to be planned rather than sent as it is. */
export const PLAN_THRESHOLD = 1500;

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
