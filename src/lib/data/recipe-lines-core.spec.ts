import { describe, expect, it } from 'vitest';
import { buildRecipeLineBody, parseRecipeLine, recipeLineCacheKey } from '#lib/data/recipe-lines-core.ts';

describe('parseRecipeLine', () => {
	it('returns the line, trimmed', () => {
		expect(parseRecipeLine('{"line": " ink wash, loose brush "}')).toBe('ink wash, loose brush');
		expect(parseRecipeLine('```json\n{"line": "a fox"}\n```')).toBe('a fox');
	});

	it('throws without a usable line, so the next model is tried', () => {
		expect(() => parseRecipeLine('{"line": "  "}')).toThrow();
		expect(() => parseRecipeLine('{"line": 3}')).toThrow();
		expect(() => parseRecipeLine('{"subject": "a fox"}')).toThrow();
		expect(() => parseRecipeLine('null')).toThrow();
		expect(() => parseRecipeLine('not json')).toThrow();
	});
});

describe('buildRecipeLineBody', () => {
	it('sends the image, the aspect and the current line, and asks for one string', () => {
		const body = buildRecipeLineBody('data:image/jpeg;base64,AAA', 'setting', ' a ruined kitchen ', 'free/model', ['temperature']);
		expect(body).toMatchObject({
			model: 'free/model',
			temperature: 0,
			response_format: { type: 'json_schema', json_schema: { name: 'recipe_line', schema: { required: ['line'], properties: { line: { type: 'string' } } } } }
		});
		const text = JSON.stringify(body.messages);
		expect(text).toContain('data:image/jpeg;base64,AAA');
		expect(text).toContain('Aspect: setting, where it is and what is behind it.');
		expect(text).toContain('Current line: a ruined kitchen');
	});

	it('says there is no current line when it is empty', () => {
		const text = JSON.stringify(buildRecipeLineBody('data:image/png;base64,AAA', 'subject', '  ', 'free/model').messages);
		expect(text).toContain('There is no current line');
		expect(text).not.toContain('Current line:');
	});
});

describe('recipeLineCacheKey', () => {
	it('differs by image, aspect, current text and model, not by surrounding spaces', async () => {
		const a = await recipeLineCacheKey('sha-a', 'subject', 'a fox', 'm1');
		expect(await recipeLineCacheKey('sha-a', 'subject', ' a fox ', 'm1')).toBe(a);
		expect(await recipeLineCacheKey('sha-b', 'subject', 'a fox', 'm1')).not.toBe(a);
		expect(await recipeLineCacheKey('sha-a', 'style', 'a fox', 'm1')).not.toBe(a);
		expect(await recipeLineCacheKey('sha-a', 'subject', 'a wolf', 'm1')).not.toBe(a);
		expect(await recipeLineCacheKey('sha-a', 'subject', 'a fox', 'm2')).not.toBe(a);
	});
});
