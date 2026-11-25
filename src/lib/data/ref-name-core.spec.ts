import { describe, expect, it } from 'vitest';
import { buildRefNameBody, parseRefName, refNameCacheKey } from '#lib/data/ref-name-core.ts';

describe('parseRefName', () => {
	it('turns the reply into a kebab-case label', () => {
		expect(parseRefName('{"name": "Red Fox Sketch"}')).toBe('red-fox-sketch');
		expect(parseRefName('```json\n{"name":"neon alley at night.png"}\n```')).toBe('neon-alley-at-night');
	});

	it('cuts a long name at a word', () => {
		const name = parseRefName(JSON.stringify({ name: 'a very long name that goes on and on about the picture' }));
		expect(name.length).toBeLessThanOrEqual(40);
		expect(name.endsWith('-')).toBe(false);
	});

	it('throws without a usable name, so the next model is tried', () => {
		expect(() => parseRefName('{"name": "!!"}')).toThrow();
		expect(() => parseRefName('{"title": "fox"}')).toThrow();
		expect(() => parseRefName('not json')).toThrow();
	});
});

describe('buildRefNameBody', () => {
	it('sends the image and asks for JSON', () => {
		const body = buildRefNameBody('data:image/jpeg;base64,AAA', 'free/model', ['temperature']);
		expect(body).toMatchObject({ model: 'free/model', temperature: 0, response_format: { type: 'json_schema' } });
		expect(JSON.stringify(body.messages)).toContain('data:image/jpeg;base64,AAA');
	});
});

describe('refNameCacheKey', () => {
	it('differs by image and by model', async () => {
		const a = await refNameCacheKey('sha-a', 'm1');
		expect(await refNameCacheKey('sha-a', 'm1')).toBe(a);
		expect(await refNameCacheKey('sha-b', 'm1')).not.toBe(a);
		expect(await refNameCacheKey('sha-a', 'm2')).not.toBe(a);
	});
});
