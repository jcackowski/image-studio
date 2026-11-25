import { ASPECT_INFO } from '#lib/config.ts';
import { ASPECTS } from '#lib/types.ts';
import type { Aspect, KeepItem } from '#lib/types.ts';
import { sha256Hex } from '#lib/data/hash.ts';
import { extractJson, jsonRequest } from '#lib/data/chat-body.ts';

/** Bump when the drafting prompt changes, so cached lines are not reused. */
export const RECIPE_LINES_PROMPT_VERSION = 1;

/** The requested aspects, once each, in aspect order. */
function inOrder(aspects: readonly Aspect[]): Aspect[] {
	return ASPECTS.filter((a) => aspects.includes(a));
}

const SYSTEM = [
	'You write the Always lines of a recipe for an image-generation app. A recipe is reused to make many new images, and its Always lines say what must hold in every one of them.',
	'Look closely at the image and write one line for each aspect asked for, describing exactly how that aspect looks here, so another image can match it.',
	'Each line is plain description of at most 45 words, specific and concrete: no "the image shows", no opinions, no instructions to the model.',
	'For subject, describe who or what it is so it can be recognised in any scene: for a person, apparent age, face, hair, build, clothes and any distinguishing marks; for a thing, its shape, materials and details.',
	'Describe only the aspect each line is for. Leave out anything that belongs to an aspect not asked for: the subject line has no pose, setting, action, lighting or style unless that aspect is asked for too.',
	'Reply with JSON only, matching the schema: one string per aspect asked for.'
].join('\n');

/** The request that asks a vision model for one line per aspect about one image; `url` is a small image data URL. */
export function buildRecipeLinesBody(url: string, aspects: Aspect[], model: string, params: readonly string[] = []) {
	const wanted = inOrder(aspects);
	const schema = {
		type: 'object',
		properties: Object.fromEntries(wanted.map((a) => [a, { type: 'string' }])),
		required: wanted,
		additionalProperties: false
	};
	const list = wanted.map((a) => `- ${a}: ${ASPECT_INFO[a].label.toLowerCase()}, ${ASPECT_INFO[a].hint}`).join('\n');
	return jsonRequest(model, params, {
		temperature: 0,
		maxTokens: 1500,
		schemaName: 'recipe_lines',
		schema,
		messages: [
			{ role: 'system', content: SYSTEM },
			{
				role: 'user',
				content: [
					{ type: 'text', text: `Write the Always lines for these aspects of this image:\n${list}` },
					{ type: 'image_url', image_url: { url } }
				]
			}
		]
	});
}

/** The reply's lines for the requested aspects, in aspect order; throws when none is usable, so the next model is tried. */
export function parseRecipeLines(content: string, aspects: Aspect[]): KeepItem[] {
	const data = extractJson(content) as Record<string, unknown> | null;
	const lines: KeepItem[] = [];
	if (data && typeof data === 'object') {
		for (const aspect of inOrder(aspects)) {
			const detail = data[aspect];
			if (typeof detail === 'string' && detail.trim()) lines.push({ aspect, detail: detail.trim() });
		}
	}
	if (!lines.length) throw new Error('The reply had no usable lines.');
	return lines;
}

export function recipeLinesCacheKey(refId: string, aspects: Aspect[], model: string): Promise<string> {
	return sha256Hex(JSON.stringify([RECIPE_LINES_PROMPT_VERSION, model, refId, inOrder(aspects)]));
}
