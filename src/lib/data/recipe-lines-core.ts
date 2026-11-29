import { ASPECT_INFO } from '#lib/config.ts';
import type { Aspect } from '#lib/types.ts';
import { sha256Hex } from '#lib/data/hash.ts';
import { extractJson, jsonRequest } from '#lib/data/chat-body.ts';

/** Bump when the prompt changes, so cached lines are not reused. */
export const RECIPE_LINES_PROMPT_VERSION = 2;

const SYSTEM = [
	'You write one Always line of a recipe for an image-generation app. A recipe is reused to make many new images, and each Always line says how one aspect must look in every one of them.',
	'You get the aspect, an image, and usually the line as it is now. Make the line describe how that aspect looks in this image, so another image can match it.',
	'When there is a current line, update it rather than starting over: keep its wording and every detail that still holds, and every detail the image cannot show or contradict (names, ages, backstory, exact wording of lettering). Change what the image contradicts, drop what is plainly no longer true, and add what is clearly visible and missing. If the line already matches the image, return it unchanged.',
	'When there is no current line, describe the aspect from the image alone.',
	'The line is plain description of at most 60 words, specific and concrete: no "the image shows", no opinions, no instructions to the model.',
	'For subject, describe who or what it is so it can be recognised in any scene: for a person, apparent age, face, hair, build, clothes and any distinguishing marks; for a thing, its shape, materials and details. For text, quote the lettering exactly and say where it sits and how it looks.',
	'Describe only the aspect asked for. Leave out anything that belongs to another aspect: a subject line has no pose, setting, action, lighting or style.',
	'Reply with JSON only, matching the schema: {"line": "..."}.'
].join('\n');

/** The request that asks a vision model to write or update one aspect's line from one image; `url` is a small image data URL. */
export function buildRecipeLineBody(url: string, aspect: Aspect, current: string, model: string, params: readonly string[] = []) {
	const info = ASPECT_INFO[aspect];
	const now = current.trim();
	const ask = [
		`Aspect: ${info.label.toLowerCase()}, ${info.hint}.`,
		now ? `Current line: ${now}` : 'There is no current line: write it from the image.'
	].join('\n');
	return jsonRequest(model, params, {
		temperature: 0,
		maxTokens: 4000,
		schemaName: 'recipe_line',
		schema: { type: 'object', properties: { line: { type: 'string' } }, required: ['line'], additionalProperties: false },
		messages: [
			{ role: 'system', content: SYSTEM },
			{
				role: 'user',
				content: [
					{ type: 'text', text: ask },
					{ type: 'image_url', image_url: { url } }
				]
			}
		]
	});
}

/** The reply's line, trimmed; throws when there is none, so the next model is tried. */
export function parseRecipeLine(content: string): string {
	const data = extractJson(content) as Record<string, unknown> | null;
	const line = data && typeof data === 'object' ? data.line : undefined;
	if (typeof line !== 'string' || !line.trim()) throw new Error('The reply had no usable line.');
	return line.trim();
}

export function recipeLineCacheKey(refId: string, aspect: Aspect, current: string, model: string): Promise<string> {
	return sha256Hex(JSON.stringify([RECIPE_LINES_PROMPT_VERSION, model, refId, aspect, current.trim()]));
}
