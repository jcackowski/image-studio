import { describe, expect, it } from 'vitest';
import { buildRequest, type BuildInput } from './build-request';
import type { CatalogModel, Draft } from '../types';

const nanoBanana: CatalogModel = {
	id: 'google/gemini-nano-banana-2.1',
	name: 'Nano Banana 2.1',
	supported_parameters: {
		resolution: { type: 'enum', values: ['1K', '2K', '4K'] },
		aspect_ratio: { type: 'enum', values: ['1:1', '3:2', '16:9'] },
		n: { type: 'range', min: 1, max: 1 },
		input_references: { type: 'range', min: 0, max: 14 }
	}
};

const flash25: CatalogModel = {
	id: 'google/gemini-2.5-flash-image',
	name: 'Nano Banana 1',
	supported_parameters: {
		aspect_ratio: { type: 'enum', values: ['1:1', '16:9'] },
		input_references: { type: 'range', min: 0, max: 3 }
	}
};

const draft: Draft = {
	prompt: 'A red fox in snow',
	references: [],
	suggested: {},
	questions: []
};

function input(over: Partial<BuildInput> = {}): BuildInput {
	return {
		model: nanoBanana,
		draft,
		refs: [],
		ui: {},
		defaults: { aspect_ratio: '1:1', resolution: '1K' },
		...over
	};
}

describe('buildRequest', () => {
	it('drops parameters the model does not support and reports them', () => {
		const r = buildRequest(input({ model: flash25, ui: { resolution: '2K' } }));
		expect(r.body.resolution).toBeUndefined();
		expect(r.adjustments).toContainEqual({
			param: 'resolution',
			requested: '2K',
			used: null,
			reason: 'not supported by this model'
		});
	});

	it('does not report an unsupported parameter that only came from the defaults', () => {
		const r = buildRequest(input({ model: flash25 }));
		expect(r.adjustments).toEqual([]);
	});

	it('replaces an illegal value with the next legal one in precedence order', () => {
		const r = buildRequest(
			input({ ui: { aspect_ratio: '21:9' }, draft: { ...draft, suggested: { aspect_ratio: '16:9' } } })
		);
		expect(r.body.aspect_ratio).toBe('16:9');
		expect(r.adjustments[0]).toMatchObject({ param: 'aspect_ratio', requested: '21:9', used: '16:9' });
	});

	it('applies precedence: your choice, then suggestion, then default', () => {
		const d = { ...draft, suggested: { aspect_ratio: '3:2', resolution: '2K' } };
		expect(buildRequest(input({ draft: d, ui: { aspect_ratio: '16:9' } })).settings).toEqual({
			aspect_ratio: '16:9',
			resolution: '2K'
		});
		expect(buildRequest(input()).settings).toEqual({ aspect_ratio: '1:1', resolution: '1K' });
	});

	it('orders references by role and trims to the model maximum', () => {
		const refs = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, url: `data:${id}` }));
		const d: Draft = {
			...draft,
			references: [
				{ id: 'a', role: 'other', note: '' },
				{ id: 'b', role: 'style', note: 'brush texture' },
				{ id: 'c', role: 'subject', note: 'the fox' },
				{ id: 'd', role: 'edit-target', note: 'this photo' },
				{ id: 'e', role: 'composition', note: '' }
			]
		};
		const r = buildRequest(input({ model: flash25, refs, draft: d }));
		expect(r.usedRefIds).toEqual(['d', 'c', 'b']);
		expect(r.droppedRefIds).toEqual(['e', 'a']);
		expect(r.body.input_references?.map((x) => x.image_url.url)).toEqual(['data:d', 'data:c', 'data:b']);
		expect(r.prompt).toBe(
			'A red fox in snow\n\nImage 1 is the image to edit: this photo.\nImage 2 is the subject: the fox.\nImage 3 is the style reference: brush texture.'
		);
	});

	it('keeps your order among references with the same role', () => {
		const refs = ['x', 'y'].map((id) => ({ id, url: id }));
		const r = buildRequest(input({ refs }));
		expect(r.usedRefIds).toEqual(['x', 'y']);
	});

	it('uses an edited prompt word for word', () => {
		const refs = [{ id: 'a', url: 'u' }];
		const d: Draft = { ...draft, references: [{ id: 'a', role: 'subject', note: 'n' }] };
		const r = buildRequest(input({ refs, draft: d, promptOverride: '  exactly this  ' }));
		expect(r.body.prompt).toBe('  exactly this  ');
	});

	it('gives a byte-identical body for identical input', () => {
		const refs = [{ id: 'a', url: 'data:a' }];
		const a = JSON.stringify(buildRequest(input({ refs })).body);
		const b = JSON.stringify(buildRequest(input({ refs })).body);
		expect(a).toBe(b);
		expect(Object.keys(JSON.parse(a))).toEqual(['model', 'prompt', 'response_format', 'aspect_ratio', 'resolution', 'input_references']);
	});

	it('adds the Keep block, numbered by where the refined image lands after sorting', () => {
		const refs = ['style', 'out'].map((id) => ({ id, url: id }));
		const d: Draft = {
			...draft,
			references: [
				{ id: 'style', role: 'style', note: 'grain' },
				{ id: 'out', role: 'subject', note: 'result #2' }
			],
			keep: { ref: 'out', items: [{ aspect: 'subject', detail: 'pale woman with a black cybernetic jaw.' }, { aspect: 'lighting', detail: '' }] }
		};
		expect(buildRequest(input({ refs, draft: d })).prompt).toBe(
			[
				'A red fox in snow',
				'',
				'From image 1, keep these exactly as they are:',
				'- Subject: pale woman with a black cybernetic jaw',
				'- Lighting: as in image 1',
				'Ensure these remain completely unchanged; everything else follows the description above.',
				'',
				'Image 1 is the subject: result #2.',
				'Image 2 is the style reference: grain.'
			].join('\n')
		);
	});

	it('leaves out the Keep block when the refined image was dropped', () => {
		const refs = ['a', 'b', 'c', 'out'].map((id) => ({ id, url: id }));
		const d: Draft = {
			...draft,
			references: [
				{ id: 'a', role: 'subject', note: '' },
				{ id: 'b', role: 'subject', note: '' },
				{ id: 'c', role: 'subject', note: '' },
				{ id: 'out', role: 'other', note: '' }
			],
			keep: { ref: 'out', items: [{ aspect: 'subject', detail: '' }] }
		};
		expect(buildRequest(input({ model: flash25, refs, draft: d })).prompt).not.toContain('keep these');
	});
});
