import { describe, expect, it } from 'vitest';
import { buildRecipeLinesBody, parseRecipeLines, recipeLinesCacheKey } from '#lib/data/recipe-lines-core.ts';

describe('parseRecipeLines', () => {
	it('returns the requested aspects in aspect order, trimmed', () => {
		const reply = JSON.stringify({ style: ' ink wash, loose brush ', subject: 'a red-haired woman in her thirties' });
		expect(parseRecipeLines(reply, ['style', 'subject'])).toEqual([
			{ aspect: 'subject', detail: 'a red-haired woman in her thirties' },
			{ aspect: 'style', detail: 'ink wash, loose brush' }
		]);
	});

	it('leaves out aspects not asked for, empty lines and non-text values', () => {
		const reply = '```json\n{"subject": "a fox", "lighting": "  ", "colour": 3, "pose": "sitting"}\n```';
		expect(parseRecipeLines(reply, ['subject', 'lighting', 'colour'])).toEqual([{ aspect: 'subject', detail: 'a fox' }]);
	});

	it('throws without a usable line, so the next model is tried', () => {
		expect(() => parseRecipeLines('{"subject": ""}', ['subject'])).toThrow();
		expect(() => parseRecipeLines('{"style": "ink"}', ['subject'])).toThrow();
		expect(() => parseRecipeLines('null', ['subject'])).toThrow();
		expect(() => parseRecipeLines('not json', ['subject'])).toThrow();
	});
});

describe('buildRecipeLinesBody', () => {
	it('sends the image and asks for one string per requested aspect', () => {
		const body = buildRecipeLinesBody('data:image/jpeg;base64,AAA', ['style', 'subject'], 'free/model', ['temperature']);
		expect(body).toMatchObject({
			model: 'free/model',
			temperature: 0,
			response_format: {
				type: 'json_schema',
				json_schema: { name: 'recipe_lines', schema: { required: ['subject', 'style'], properties: { subject: { type: 'string' }, style: { type: 'string' } } } }
			}
		});
		const text = JSON.stringify(body.messages);
		expect(text).toContain('data:image/jpeg;base64,AAA');
		expect(text).toContain('- style: style, medium and finish');
		expect(text).not.toContain('- lighting:');
	});
});

describe('recipeLinesCacheKey', () => {
	it('differs by image, aspects and model, not by the order aspects are given in', async () => {
		const a = await recipeLinesCacheKey('sha-a', ['subject', 'style'], 'm1');
		expect(await recipeLinesCacheKey('sha-a', ['style', 'subject'], 'm1')).toBe(a);
		expect(await recipeLinesCacheKey('sha-b', ['subject', 'style'], 'm1')).not.toBe(a);
		expect(await recipeLinesCacheKey('sha-a', ['subject'], 'm1')).not.toBe(a);
		expect(await recipeLinesCacheKey('sha-a', ['subject', 'style'], 'm2')).not.toBe(a);
	});
});
