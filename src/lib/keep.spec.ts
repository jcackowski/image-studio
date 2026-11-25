import { describe, expect, it } from 'vitest';
import { checkKeep, fromImage, newShot, recipeOff, recipeOn, removeSource, restyle, setSource } from '#lib/keep.ts';
import type { Aspect, KeepEntry, KeepSource } from '#lib/types.ts';

const image: KeepSource = { kind: 'image' };
const mara: KeepSource = { kind: 'recipe', id: 'rc_mara' };
const theo: KeepSource = { kind: 'recipe', id: 'rc_theo' };
const ink: KeepSource = { kind: 'recipe', id: 'rc_ink' };
const e = (aspect: Aspect, from: KeepSource): KeepEntry => ({ aspect, from });
const ctx = { hasImage: true, recipeIds: ['rc_mara', 'rc_theo', 'rc_ink'] };

describe('checkKeep', () => {
	it('accepts an empty list and a valid mixed list', () => {
		expect(checkKeep([], { hasImage: false, recipeIds: [] })).toBeNull();
		expect(checkKeep([e('subject', mara), e('subject', theo), e('lighting', image), e('style', ink)], ctx)).toBeNull();
	});

	it('rejects an image entry with no image to work on', () => {
		expect(checkKeep([e('lighting', image)], { ...ctx, hasImage: false })).toBe('Lighting is kept from the image, but there is no image to work on.');
	});

	it('rejects a recipe that is not in the session', () => {
		expect(checkKeep([e('style', { kind: 'recipe', id: 'rc_gone' })], ctx)).toBe('Style is kept from recipe rc_gone, which is not in the session.');
	});

	it('rejects two sources for an aspect other than subject', () => {
		expect(checkKeep([e('style', ink), e('style', image)], ctx)).toBe('Style has more than one source.');
		expect(checkKeep([e('style', ink), e('style', mara)], ctx)).toBe('Style has more than one source.');
	});

	it('rejects subject from the image and a recipe together, in either order', () => {
		const msg = 'Subject is kept from the image and from a recipe at the same time.';
		expect(checkKeep([e('subject', image), e('subject', mara)], ctx)).toBe(msg);
		expect(checkKeep([e('subject', mara), e('subject', image)], ctx)).toBe(msg);
	});

	it('rejects the same source twice', () => {
		expect(checkKeep([e('subject', mara), e('subject', mara)], ctx)).toBe('Subject is kept from recipe rc_mara more than once.');
		expect(checkKeep([e('pose', image), e('pose', image)], ctx)).toBe('Pose is kept from the image more than once.');
	});

	it('rejects unknown aspects and sources', () => {
		expect(checkKeep([{ aspect: 'mood' as Aspect, from: image }], ctx)).toBe('Unknown aspect "mood".');
		expect(checkKeep([{ aspect: 'pose', from: { kind: 'board' } as unknown as KeepSource }], ctx)).toBe('Pose has an unknown source.');
	});
});

describe('setSource', () => {
	it('adds an aspect and returns the list in aspect order', () => {
		const keep = setSource([e('style', ink)], 'subject', image);
		expect(keep).toEqual([e('subject', image), e('style', ink)]);
	});

	it('turns an aspect off with null, removing every source it had', () => {
		expect(setSource([e('subject', mara), e('subject', theo), e('style', ink)], 'subject', null)).toEqual([e('style', ink)]);
	});

	it('replaces the source of an aspect other than subject', () => {
		expect(setSource([e('style', ink)], 'style', image)).toEqual([e('style', image)]);
		expect(setSource([e('style', image)], 'style', mara)).toEqual([e('style', mara)]);
	});

	it('adds a subject recipe beside other recipes and replaces the image', () => {
		expect(setSource([e('subject', mara)], 'subject', theo)).toEqual([e('subject', mara), e('subject', theo)]);
		expect(setSource([e('subject', image), e('pose', image)], 'subject', mara)).toEqual([e('subject', mara), e('pose', image)]);
	});

	it('does not add a subject recipe twice', () => {
		expect(setSource([e('subject', mara), e('subject', theo)], 'subject', mara)).toEqual([e('subject', mara), e('subject', theo)]);
	});

	it('replaces every subject recipe when subject is set to the image', () => {
		expect(setSource([e('subject', mara), e('subject', theo)], 'subject', image)).toEqual([e('subject', image)]);
	});

	it('does not change the list it was given', () => {
		const keep = [e('style', ink)];
		setSource(keep, 'style', null);
		expect(keep).toEqual([e('style', ink)]);
	});

	it('always returns a valid list', () => {
		let keep: KeepEntry[] = [];
		for (const [aspect, source] of [
			['subject', image],
			['subject', mara],
			['subject', theo],
			['style', ink],
			['style', image],
			['subject', image],
			['subject', mara]
		] as [Aspect, KeepSource][]) {
			keep = setSource(keep, aspect, source);
			expect(checkKeep(keep, ctx)).toBeNull();
		}
		expect(keep).toEqual([e('subject', mara), e('style', image)]);
	});
});

describe('removeSource', () => {
	it('removes one of several subject recipes', () => {
		expect(removeSource([e('subject', mara), e('subject', theo)], 'subject', mara)).toEqual([e('subject', theo)]);
	});

	it('leaves the list as it was when that source is not there', () => {
		expect(removeSource([e('style', ink)], 'style', image)).toEqual([e('style', ink)]);
	});
});

describe('recipeOn and recipeOff', () => {
	it('switches the recipe\'s aspects to it, leaving others as they are', () => {
		const keep = recipeOn([e('subject', image), e('lighting', image), e('style', image)], 'rc_ink', ['style', 'colour']);
		expect(keep).toEqual([e('subject', image), e('lighting', image), e('colour', ink), e('style', ink)]);
	});

	it('adds a character beside another one, and replaces a subject kept from the image', () => {
		expect(recipeOn([e('subject', mara)], 'rc_theo', ['subject'])).toEqual([e('subject', mara), e('subject', theo)]);
		expect(recipeOn([e('subject', image)], 'rc_mara', ['subject'])).toEqual([e('subject', mara)]);
	});

	it('takes an aspect from another recipe', () => {
		expect(recipeOn([e('style', ink)], 'rc_mara', ['style'])).toEqual([e('style', mara)]);
	});

	it('turns the recipe\'s aspects off without restoring what was there before', () => {
		const on = recipeOn([e('subject', image), e('style', image)], 'rc_mara', ['subject', 'style']);
		expect(recipeOff(on, 'rc_mara')).toEqual([]);
	});

	it('leaves other recipes and image entries when turning one off', () => {
		expect(recipeOff([e('subject', mara), e('subject', theo), e('lighting', image), e('style', mara)], 'rc_mara')).toEqual([
			e('subject', theo),
			e('lighting', image)
		]);
	});
});

describe('restyle', () => {
	it('switches the ticked aspects to the recipe even when kept from the image', () => {
		const keep = [e('subject', mara), e('lighting', image), e('style', image), e('colour', image)];
		expect(restyle(keep, 'rc_ink', ['style'])).toEqual([e('subject', mara), e('lighting', image), e('colour', image), e('style', ink)]);
	});
});

describe('newShot', () => {
	it('removes entries kept from the image and keeps recipe entries', () => {
		const keep = newShot([e('subject', mara), e('pose', image), e('style', ink), e('text', image)]);
		expect(keep).toEqual([e('subject', mara), e('style', ink)]);
		expect(checkKeep(keep, { ...ctx, hasImage: false })).toBeNull();
	});
});

describe('fromImage', () => {
	it('lists the aspects kept from the image in aspect order', () => {
		expect(fromImage([e('setting', image), e('subject', mara), e('composition', image), e('camera', image)])).toEqual(['composition', 'camera', 'setting']);
		expect(fromImage([e('subject', mara)])).toEqual([]);
	});
});
