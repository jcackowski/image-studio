import { describe, expect, it } from 'vitest';
import { buildRequest } from '#lib/data/build-request.ts';
import { fromCleanup, messageDraft, tickedRefs, uiChoices } from '#lib/session-request.ts';
import type { CatalogModel } from '#lib/types.ts';

const model: CatalogModel = {
	id: 'google/gemini-nano-banana-2.1',
	name: 'Nano Banana 2.1',
	supported_parameters: { input_references: { type: 'range', min: 0, max: 14 } }
};
const build = (input: Parameters<typeof messageDraft>[0]) => {
	const { draft, refIds } = messageDraft(input);
	return buildRequest({ model, draft, refs: refIds.map((id) => ({ id, url: `data:${id}` })), ui: {}, defaults: {} });
};

describe('messageDraft', () => {
	it('sends a first message as text alone when there are no references', () => {
		const r = build({ text: '  A red fox asleep in snow ', current: null, refIds: [], pins: ['subject'] });
		expect(r.prompt).toBe('A red fox asleep in snow');
		expect(r.body.input_references).toBeUndefined();
	});

	it('sends a first message with the ticked references', () => {
		const r = build({ text: 'A fox in this style', current: null, refIds: ['style.png'], pins: [] });
		expect(r.usedRefIds).toEqual(['style.png']);
		expect(r.prompt).toBe('A fox in this style\n\nImage 1 is a reference.');
	});

	it('names board references by their labels in kebab case, but not the current image', () => {
		const r = build({
			text: 'Make it night',
			current: { ref: 'cur', seq: 3 },
			refIds: ['fox', 'res', 'plain', 'cur'],
			labels: { fox: 'Red Fox.png', res: 'Image #2', plain: '', cur: 'Image #3' },
			pins: []
		});
		expect(r.prompt.split('\n\n').pop()).toBe(
			['Image 1 is the subject: result #3, for reference.', 'Image 2 (red-fox) is a reference.', 'Image 3 (result-2) is a reference.', 'Image 4 is a reference.'].join('\n')
		);
	});

	it('puts the current image first, as a subject with a Keep block for the pins', () => {
		const r = build({ text: 'Make it night', current: { ref: 'cur.png', seq: 3 }, refIds: ['style.png'], pins: ['subject', 'pose'] });
		expect(r.usedRefIds).toEqual(['cur.png', 'style.png']);
		expect(r.prompt).toBe(
			[
				'Make it night',
				'From image 1, keep these exactly as they are:\n- Subject: as in image 1\n- Pose: as in image 1\nEnsure these remain completely unchanged; everything else follows the description above.',
				'Image 1 is the subject: result #3; keep only what the Keep lines list.\nImage 2 is a reference.'
			].join('\n\n')
		);
	});

	it('sends the current image as the image to edit when composition, camera and setting are pinned', () => {
		const r = build({ text: 'Add a moon', current: { ref: 'cur.png', seq: 1 }, refIds: [], pins: ['composition', 'camera', 'setting'] });
		expect(r.prompt).toContain('Image 1 is the image to edit: result #1, to be changed.');
	});

	it('includes no earlier prompt text, and no Keep block with nothing pinned', () => {
		const r = build({ text: 'Warmer light', current: { ref: 'cur.png', seq: 2 }, refIds: [], pins: [] });
		expect(r.prompt).toBe('Warmer light\n\nImage 1 is the subject: result #2, for reference.');
	});

	it('leaves out unticked references and does not repeat the current image', () => {
		const { refIds } = messageDraft({ text: 'x', current: { ref: 'cur.png', seq: 1 }, refIds: ['a.png', 'cur.png', 'a.png'], pins: [] });
		expect(refIds).toEqual(['cur.png', 'a.png']);
	});

	it("uses a cleanup's descriptions of pinned aspects, and only for aspects still pinned", () => {
		const r = build({
			text: 'Make it night',
			current: { ref: 'cur.png', seq: 2 },
			refIds: [],
			pins: ['subject'],
			keep: [
				{ aspect: 'subject', detail: 'a red fox curled up asleep.' },
				{ aspect: 'pose', detail: 'curled up' }
			]
		});
		expect(r.prompt).toContain('- Subject: a red fox curled up asleep\n');
		expect(r.prompt).not.toContain('Pose');
	});

	it("uses a cleanup's suggested aspect ratio unless you chose one", () => {
		const { draft, refIds } = messageDraft({ text: 'Wide shot', current: null, refIds: [], pins: [], suggested: { aspect_ratio: '16:9' } });
		const wide = { ...model, supported_parameters: { ...model.supported_parameters, aspect_ratio: { type: 'enum' as const, values: ['1:1', '16:9'] } } };
		const refs = refIds.map((id) => ({ id, url: id }));
		expect(buildRequest({ model: wide, draft, refs, ui: {}, defaults: {} }).settings.aspect_ratio).toBe('16:9');
		expect(buildRequest({ model: wide, draft, refs, ui: { aspect_ratio: '1:1' }, defaults: {} }).settings.aspect_ratio).toBe('1:1');
	});

	it('gives a byte-identical body for the same input', () => {
		const input = { text: 'Make it night', current: { ref: 'cur.png', seq: 3 }, refIds: ['style.png'], pins: ['subject' as const] };
		expect(JSON.stringify(build(input).body)).toBe(JSON.stringify(build(input).body));
	});
});

describe('message helpers', () => {
	it('leaves unchosen settings out of the request', () => {
		expect(uiChoices({ aspect: '', resolution: '' })).toEqual({});
		expect(uiChoices({ aspect: '16:9', resolution: '2K' })).toEqual({ aspect_ratio: '16:9', resolution: '2K' });
	});

	it('lists ticked references in board order', () => {
		expect(tickedRefs([{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['b'])).toEqual(['a', 'c']);
	});

	const current = { key: 'r_1', settings: { aspect_ratio: '1:1', resolution: '1K' } };
	const cleaned = { model: 'm', keep: [{ aspect: 'subject' as const, detail: 'a fox' }], suggested: { resolution: '2K' }, forCurrent: 'r_1' };

	it('keeps the current image settings without a cleanup', () => {
		expect(fromCleanup(current, null)).toEqual({ keep: [], suggested: { aspect_ratio: '1:1', resolution: '1K' } });
		expect(fromCleanup(null, null)).toEqual({ keep: [], suggested: {} });
	});

	it("uses a cleanup's suggestions and Keep descriptions for the image it was written for", () => {
		expect(fromCleanup(current, cleaned)).toEqual({ keep: cleaned.keep, suggested: { aspect_ratio: '1:1', resolution: '2K' }, cleanedBy: 'm' });
	});

	it('ignores a cleanup written for another image', () => {
		expect(fromCleanup(current, { ...cleaned, forCurrent: 'r_0' })).toEqual({ keep: [], suggested: { aspect_ratio: '1:1', resolution: '1K' } });
	});
});
