import { sha256Hex } from '#lib/data/hash.ts';
import { extractJson, jsonRequest } from '#lib/data/chat-body.ts';
import { refLabel, slugify } from '#lib/slug.ts';

/** Bump when the naming prompt changes, so cached names are not reused. */
export const REF_NAME_PROMPT_VERSION = 1;

/** The longest name kept; a longer reply is cut at a word. */
export const REF_NAME_MAX = 40;

const SYSTEM = [
	'You name a reference image for an image-generation workspace, so the person can tell their references apart.',
	'Reply with a short name of 2 to 5 words saying what the image shows, most specific first, for example "red fox sketch" or "neon alley at night".',
	'No file extensions, no words like "image", "picture" or "photo of", no quotes.',
	'Reply with JSON only, matching the schema.'
].join('\n');

const SCHEMA = {
	type: 'object',
	properties: { name: { type: 'string' } },
	required: ['name'],
	additionalProperties: false
};

/** The request that asks a vision model to name one image; `url` is a small JPEG data URL. */
export function buildRefNameBody(url: string, model: string, params: readonly string[] = []) {
	return jsonRequest(model, params, {
		temperature: 0,
		maxTokens: 200,
		schemaName: 'reference_name',
		schema: SCHEMA,
		messages: [
			{ role: 'system', content: SYSTEM },
			{ role: 'user', content: [{ type: 'text', text: 'Name this image.' }, { type: 'image_url', image_url: { url } }] }
		]
	});
}

/** The reply's name as a kebab-case label; throws when there is no usable name, so the next model is tried. */
export function parseRefName(content: string): string {
	const data = extractJson(content) as { name?: unknown };
	const name = typeof data?.name === 'string' ? slugify(refLabel(data.name), REF_NAME_MAX) : '';
	if (!name) throw new Error('The reply had no usable name.');
	return name;
}

export function refNameCacheKey(refId: string, model: string): Promise<string> {
	return sha256Hex(JSON.stringify([REF_NAME_PROMPT_VERSION, model, refId]));
}
