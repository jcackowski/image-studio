import { describe, expect, it } from 'vitest';
import { buildCleanupBody, cacheKey, parseDraft, type CleanupInput } from './cleanup-core';
import type { CatalogModel } from '../types';

const target: CatalogModel = {
	id: 'google/gemini-nano-banana-2.1',
	name: 'Nano Banana 2.1',
	supported_parameters: {
		resolution: { type: 'enum', values: ['1K', '2K', '4K'] },
		aspect_ratio: { type: 'enum', values: ['1:1', '16:9'] },
		input_references: { type: 'range', min: 0, max: 14 }
	}
};

const input: CleanupInput = {
	idea: 'fox in snow',
	refs: [
		{ id: 'aaa', url: 'data:image/jpeg;base64,AA' },
		{ id: 'bbb', url: 'data:image/jpeg;base64,BB' }
	],
	target
};

describe('parseDraft', () => {
	it('maps image numbers back to ids, fills missing refs, and drops illegal suggestions', () => {
		const content = JSON.stringify({
			prompt: ' A fox. ',
			references: [{ image: 2, role: 'style', note: 'colors' }, { image: 9, role: 'subject', note: 'x' }],
			suggested: { aspect_ratio: '4:3', resolution: '2K' },
			questions: ['', 'Day or night?']
		});
		expect(parseDraft(content, input)).toEqual({
			prompt: 'A fox.',
			references: [
				{ id: 'bbb', role: 'style', note: 'colors' },
				{ id: 'aaa', role: 'other', note: '' }
			],
			suggested: { resolution: '2K' },
			questions: ['Day or night?']
		});
	});

	it('keeps one Keep detail per pinned aspect and ignores the rest', () => {
		const content = JSON.stringify({
			prompt: 'p',
			references: [],
			suggested: {},
			questions: [],
			keep: [
				{ aspect: 'lighting', detail: ' hard neon from the left ' },
				{ aspect: 'pose', detail: 'not pinned' },
				{ aspect: 'lighting', detail: 'second answer' }
			]
		});
		const d = parseDraft(content, { ...input, refine: { ref: 'bbb', pins: ['subject', 'lighting'] } });
		expect(d.keep).toEqual({
			ref: 'bbb',
			items: [
				{ aspect: 'subject', detail: '' },
				{ aspect: 'lighting', detail: 'hard neon from the left' }
			]
		});
		expect(parseDraft(content, input).keep).toBeUndefined();
	});

	it('keeps a tidied title and omits an empty one', () => {
		const withTitle = JSON.stringify({ title: ' "Red fox asleep in snow." ', prompt: 'p', references: [], suggested: {}, questions: [] });
		expect(parseDraft(withTitle, { ...input, refs: [] }).title).toBe('Red fox asleep in snow');
		const noTitle = JSON.stringify({ title: '', prompt: 'p', references: [], suggested: {}, questions: [] });
		expect('title' in parseDraft(noTitle, { ...input, refs: [] })).toBe(false);
	});

	it('accepts a fenced JSON reply', () => {
		const content = '```json\n{"prompt":"p","references":[],"suggested":{},"questions":[]}\n```';
		expect(parseDraft(content, { ...input, refs: [] }).prompt).toBe('p');
	});

	it('throws when there is no prompt', () => {
		expect(() => parseDraft('{"prompt":""}', input)).toThrow();
		expect(() => parseDraft('not json', input)).toThrow();
	});
});

describe('buildCleanupBody', () => {
	it('sends text first, then images, with deterministic settings', () => {
		const body = buildCleanupBody(input, 'm');
		expect(body.temperature).toBe(0);
		expect(body.provider).toEqual({ require_parameters: true });
		const content = body.messages[1].content as { type: string }[];
		expect(content.map((c) => c.type)).toEqual(['text', 'image_url', 'image_url']);
	});

	it('tells the model to replace conflicting sentences when revising', () => {
		const system = buildCleanupBody(input, 'm').messages[0].content as string;
		expect(system).toContain('rewrite or remove the earlier sentences that conflict with it');
	});

	it('asks for a Keep entry per pinned aspect only when refining with pins', () => {
		const plain = buildCleanupBody(input, 'm').response_format.json_schema.schema;
		expect(plain.required).not.toContain('keep');
		expect('keep' in plain.properties).toBe(false);

		const refining = buildCleanupBody({ ...input, refine: { ref: 'bbb', pins: ['subject', 'lighting'] } }, 'm');
		const schema = refining.response_format.json_schema.schema as { required: string[]; properties: { keep: { items: { properties: { aspect: { enum: string[] } } } } } };
		expect(schema.required).toContain('keep');
		expect(schema.properties.keep.items.properties.aspect.enum).toEqual(['subject', 'lighting']);
		const text = (refining.messages[1].content as { type: string; text?: string }[])[0].text!;
		expect(text).toContain('Refining image 2. The person pinned these aspects of image 2 to keep: subject (');
		expect(text).toContain('These aspects are not pinned and may change: pose, composition, camera, setting, colour, style, text.');

		const unpinned = buildCleanupBody({ ...input, refine: { ref: 'bbb', pins: [] } }, 'm');
		expect(unpinned.response_format.json_schema.schema.required).not.toContain('keep');
	});

	it('includes the previous draft and its questions when revising', () => {
		const previous = {
			prompt: 'A fox.',
			references: [{ id: 'bbb', role: 'style' as const, note: 'colors' }],
			suggested: {},
			questions: ['Day or night?']
		};
		const body = buildCleanupBody({ ...input, previous, instructions: 'Night.' }, 'm');
		const text = (body.messages[1].content as { type: string; text?: string }[])[0].text!;
		expect(text).toContain('Previous draft:\n{"prompt":"A fox.","references":[{"image":2,"role":"style","note":"colors"}],"suggested":{},"questions":["Day or night?"]}');
		expect(text).toContain('Revision instructions:\nNight.');

		const noQuestions = buildCleanupBody({ ...input, previous: { ...previous, questions: [] } }, 'm');
		expect((noQuestions.messages[1].content as { text?: string }[])[0].text).not.toContain('questions');
	});

	it('asks for an instruction about image 1 when the message is about the current image', () => {
		const body = buildCleanupBody({ ...input, edit: true, refine: { ref: 'aaa', pins: ['subject'] } }, 'm');
		const system = body.messages[0].content as string;
		expect(system).toContain('Image 1 is the current image, the one to change.');
		expect(system).toContain('what to change in image 1');
		expect(system).not.toContain('rewrite or remove the earlier sentences');
		const text = (body.messages[1].content as { type: string; text?: string }[])[0].text!;
		expect(text.startsWith('Requested change to image 1:\nfox in snow')).toBe(true);
		expect(body.response_format.json_schema.schema.required).toContain('keep');

		const plain = buildCleanupBody(input, 'm');
		expect(plain.messages[0].content as string).not.toContain('the one to change');
		expect((plain.messages[1].content as { text?: string }[])[0].text!.startsWith('Idea:\nfox in snow')).toBe(true);
	});

	it('limits suggestions to the target model values', () => {
		const schema = buildCleanupBody(input, 'm').response_format.json_schema.schema;
		expect(schema.properties.suggested.properties.aspect_ratio).toEqual({
			type: ['string', 'null'],
			enum: ['1:1', '16:9', null]
		});
	});
});

describe('cacheKey', () => {
	it('is stable and changes with the inputs that matter', async () => {
		expect(await cacheKey(input, 'm')).toBe(await cacheKey(input, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey(input, 'other'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, instructions: 'brighter' }, 'm'));
		expect(await cacheKey({ ...input, refine: { ref: 'bbb', pins: ['subject'] } }, 'm')).not.toBe(
			await cacheKey({ ...input, refine: { ref: 'bbb', pins: ['subject', 'lighting'] } }, 'm')
		);
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, edit: true }, 'm'));
		expect(await cacheKey(input, 'm')).toMatch(/^[a-f0-9]{64}$/);
	});
});
