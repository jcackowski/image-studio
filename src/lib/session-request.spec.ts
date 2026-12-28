import { describe, expect, it } from 'vitest';
import { buildRequest, SUBJECT_FIRST } from '#lib/data/build-request.ts';
import {
	cleanupInput,
	askedShape,
	shapeSettled,
	fromCleanup,
	GUIDE_PLACEHOLDER,
	messageRequest,
	messageSetup,
	nextMessage,
	markedMessage,
	markedSendable,
	markedText,
	uiChoices,
	type CleanupNotes,
	type NextMessageInput
} from '#lib/session-request.ts';
import { resultMeta } from '#lib/data/test-library.ts';
import type { CatalogModel, Ref, RefRole, SessionItem, SessionRecipe } from '#lib/types.ts';

const model: CatalogModel = {
	id: 'google/gemini-nano-banana-2.1',
	name: 'Nano Banana 2.1',
	supported_parameters: { input_references: { type: 'range', min: 0, max: 14 } }
};
const sha = (c: string) => c.repeat(64);
const CUR = sha('c');
const item = (seq: number, settings: Record<string, string> = {}): SessionItem => ({
	...resultMeta(`Image ${seq}`, { settings }),
	marked: null,
	id: `outputs/2026-11/i${seq}.json`,
	uid: `r_${String(seq).padStart(16, '0')}`,
	createdAt: '2026-11-25T10:00:00.000Z',
	files: [`outputs/2026-11/i${seq}.png`],
	sha256: [seq === 3 || seq === 2 || seq === 1 ? CUR : sha(String(seq))],
	seq,
	parentSeq: null
});
const board = (c: string, label = '', role: RefRole = 'other', note = ''): Ref => ({ id: sha(c), path: `refs/${sha(c)}.png`, label, role, note });
const mara: SessionRecipe = {
	id: 'rc_0123456789ab',
	version: 3,
	name: 'Mara',
	always: [{ aspect: 'subject', detail: 'a red-haired woman in her thirties, scar over her left brow, green wool coat' }],
	notes: '',
	references: [board('m', 'mara-face', 'subject')]
};
const ink: SessionRecipe = {
	id: 'rc_ffffffffffff',
	version: 1,
	name: 'Ink wash',
	always: [
		{ aspect: 'colour', detail: 'muted indigo and sepia' },
		{ aspect: 'style', detail: 'loose ink wash, visible brush texture' }
	],
	notes: 'Leave the paper showing',
	references: [board('i', 'ink-wash-sample', 'style', 'brush texture')]
};

/** A session working on image `seq` (or a new shot for null), with board references and recipes. */
function input(seq: number | null, refs: Ref[] = [], over: Partial<NextMessageInput> = {}, recipes: SessionRecipe[] = [], restyle: string | null = null): NextMessageInput {
	const items = seq ? [item(seq)] : [];
	return {
		session: { working: seq ? { kind: 'image', result: items[0].uid } : { kind: 'new-shot' }, restyle, references: refs, refsOff: [], recipes },
		items,
		maxRefs: 14,
		cleaned: null,
		...over
	};
}
const build = (i: NextMessageInput, text: string) => {
	const req = messageRequest(nextMessage(i), text);
	return buildRequest({ model, draft: req.draft, refs: req.refIds.map((id) => ({ id, url: `data:${id}` })), lead: req.lead, ui: {}, defaults: {}, keep: req.keepPlan, rules: [] });
};

describe('the image request', () => {
	it('sends a first message as text alone when there are no references', () => {
		const r = build(input(null), '  A red fox asleep in snow ');
		expect(r.prompt).toBe('A red fox asleep in snow');
		expect(r.body.input_references).toBeUndefined();
	});

	it('sends a first message with the ticked references', () => {
		const r = build(input(null, [board('s')]), 'A fox in this style');
		expect(r.usedRefIds).toEqual([sha('s')]);
		expect(r.prompt).toBe('A fox in this style\n\nImage 1 is a reference.');
	});

	it('names board references by their labels in kebab case, but not the working image', () => {
		const r = build(input(3, [board('f', 'Red Fox.png'), board('r', 'Image #2'), board('p', ''), { ...board('c', 'Image #3'), id: CUR }]), 'Make it night');
		expect(r.prompt.split('\n\n').pop()).toBe(
			['Image 1 is the image to edit: result #3, to be changed.', 'Image 2 (red-fox) is a reference.', 'Image 3 (result-2) is a reference.', 'Image 4 is a reference.'].join('\n')
		);
	});

	it('sends the working image first as the image to edit, with no earlier prompt text and no Keep block', () => {
		const r = build(input(2, [board('s')]), 'Warmer light');
		expect(r.usedRefIds).toEqual([CUR, sha('s')]);
		expect(r.prompt).toBe('Warmer light\n\nImage 1 is the image to edit: result #2, to be changed.\nImage 2 is a reference.');
	});

	it("sends a new image at your chosen aspect ratio, not a cleanup's suggestion (which went into the choice)", () => {
		const cleaned: CleanupNotes = { model: 'm', suggested: { aspect_ratio: '16:9' }, forCurrent: null };
		const req = messageRequest(nextMessage(input(null, [], { cleaned })), 'Wide shot');
		const wide = { ...model, supported_parameters: { ...model.supported_parameters, aspect_ratio: { type: 'enum' as const, values: ['1:1', '16:9'] } } };
		const refs = req.refIds.map((id) => ({ id, url: id }));
		expect(req.draft.suggested).toEqual({});
		expect(buildRequest({ model: wide, draft: req.draft, refs, lead: 0, ui: { aspect_ratio: '1:1' }, defaults: {}, rules: [] }).settings.aspect_ratio).toBe('1:1');
	});

	it('gives a byte-identical body for the same input', () => {
		const i = input(3, [board('s')]);
		expect(JSON.stringify(build(i, 'Make it night').body)).toBe(JSON.stringify(build(i, 'Make it night').body));
	});
});

describe('nextMessage', () => {
	it('names the working image, or none for a new shot', () => {
		const plan = nextMessage(input(3));
		expect(plan.working).toMatchObject({ ref: CUR });
		expect(plan.working?.item.seq).toBe(3);
		expect(plan.restyle).toBeNull();
		expect(nextMessage(input(null)).working).toBeNull();
	});

	it('treats a working image that is gone as a new shot, with every recipe', () => {
		const i = input(3, [board('s')], {}, [mara]);
		const plan = nextMessage({ ...i, items: [] });
		expect(plan).toMatchObject({ working: null, missing: true, keep: [{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } }] });
		expect(plan.sent.map((r) => r.id)).toEqual([sha('m'), sha('s')]);
	});

	it('numbers what is sent in request order and lists what the limit drops', () => {
		const refs = [board('a', 'Alpha'), board('b', 'beta', 'style'), board('d', 'delta')];
		const plan = nextMessage({ ...input(3, refs), maxRefs: 3 });
		expect(plan.sent.map((r) => [r.name, r.badge, r.source])).toEqual([
			['#3', 1, 'working'],
			['beta', 2, 'board'],
			['Alpha', 3, 'board']
		]);
		expect(plan.sent[0]).toMatchObject({ path: 'outputs/2026-11/i3.png', sha256: CUR });
		expect(plan.sent[1]).toMatchObject({ path: `refs/${sha('b')}.png`, sha256: null, recipeName: null });
		expect(plan.dropped.map((r) => r.name)).toEqual(['delta']);
		expect(plan.order.map((r) => r.name)).toEqual(['#3', 'Alpha', 'beta', 'delta']);
	});

	it('leaves out unticked references and the working image when it is also on the board', () => {
		const i = input(1, [board('a'), { ...board('x'), id: CUR }, board('b')]);
		const plan = nextMessage({ ...i, session: { ...i.session, refsOff: [sha('a')] } });
		expect(plan.order.map((r) => r.id)).toEqual([CUR, sha('b')]);
	});

	it("sends every recipe's lines with a new image, in aspect order with their recipe names", () => {
		const plan = nextMessage(input(null, [], {}, [mara, ink]));
		expect(plan.lines.map((l) => [l.label, l.sourceName])).toEqual([
			['Subject', 'Mara'],
			['Colour', 'Ink wash'],
			['Style', 'Ink wash']
		]);
		expect(plan.recipes).toEqual([
			{ id: mara.id, version: 3 },
			{ id: ink.id, version: 1 }
		]);
		expect(plan.sent.find((r) => r.id === sha('m'))).toMatchObject({ recipeName: 'Mara', path: `refs/${sha('m')}.png` });
		// A recipe reference with no note is described by its recipe's name.
		expect(messageRequest(plan, 'x').draft.references.find((r) => r.id === sha('m'))).toEqual({ id: sha('m'), role: 'subject', note: 'Mara', label: 'mara-face' });
	});

	it("sends no recipe lines with a change to the working image, and only the restyling recipe's with a restyle", () => {
		expect(nextMessage(input(4, [], {}, [mara, ink])).keep).toEqual([]);
		const restyle = nextMessage(input(4, [], {}, [mara, ink], ink.id));
		expect(restyle.restyle).toEqual({ id: ink.id, name: 'Ink wash' });
		expect(restyle.lines.map((l) => l.label)).toEqual(['Colour', 'Style']);
	});
});

describe('the image request with recipes', () => {
	it('sends the Keep block with a new image, and names recipe references by their recipe unless they have a note', () => {
		const r = build(input(null, [board('b', 'harbour')], {}, [mara, ink]), 'Mara reads by the window');
		expect(r.usedRefIds).toEqual([sha('m'), sha('i'), sha('b')]);
		expect(r.prompt).toBe(
			[
				'Mara reads by the window',
				[
					'Keep these in this image:',
					'- Subject (Mara): a red-haired woman in her thirties, scar over her left brow, green wool coat',
					'- Colour (Ink wash): muted indigo and sepia',
					'- Style (Ink wash): loose ink wash, visible brush texture',
					'Ink wash: Leave the paper showing.',
					SUBJECT_FIRST,
					'Ensure these remain completely unchanged; everything else follows the description above.'
				].join('\n'),
				['Image 1 (mara-face) is the subject: Mara.', 'Image 2 (ink-wash-sample) is the style reference: brush texture.', 'Image 3 (harbour) is a reference.'].join('\n')
			].join('\n\n')
		);
	});

	it('tells Clean up the recipe lines and notes it is sent with', () => {
		expect(cleanupInput(nextMessage(input(null, [], {}, [mara, ink]))).recipes).toEqual({
			lines: [
				{ aspect: 'subject', detail: mara.always[0].detail, recipe: 'Mara' },
				{ aspect: 'colour', detail: 'muted indigo and sepia', recipe: 'Ink wash' },
				{ aspect: 'style', detail: 'loose ink wash, visible brush texture', recipe: 'Ink wash' }
			],
			notes: [{ recipe: 'Ink wash', text: 'Leave the paper showing' }]
		});
		expect(cleanupInput(nextMessage(input(2, [], {}, [mara]))).recipes).toEqual({ lines: [], notes: [] });
	});
});

describe('what a message records', () => {
	it('records what was sent', () => {
		const plan = nextMessage(input(3, [board('s')], {}, [mara], mara.id));
		const req = messageRequest(plan, 'x', 'Night fox');
		const keep = [{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } }];
		expect(req).toMatchObject({ parentId: item(3).uid, keep, recipes: [{ id: mara.id, version: 3 }] });
		expect(req.draft.title).toBe('Night fox');
		expect(messageSetup(plan, { refIds: [CUR], model: 'm', settings: { resolution: '1K' } })).toEqual({
			working: { kind: 'image', result: item(3).uid },
			keep,
			refIds: [CUR],
			guide: null,
			recipes: [{ id: mara.id, version: 3 }],
			model: 'm',
			settings: { resolution: '1K' }
		});
		expect(messageSetup(nextMessage(input(null)), { refIds: [], model: 'm', settings: {} }).working).toEqual({ kind: 'new-shot' });
	});
});

describe('cleanupInput', () => {
	it('sends Clean up the same images in the same order as the image request, as an edit of the working image', () => {
		const plan = nextMessage({ ...input(3, [board('a'), board('b', '', 'style'), board('d')]), maxRefs: 3 });
		const c = cleanupInput(plan);
		expect(c.refs.map((r) => r.id)).toEqual(plan.sent.map((r) => r.id));
		expect(c.edit).toBe(true);
	});

	it('is not an edit without a working image, or when the working image is not sent', () => {
		expect(cleanupInput(nextMessage(input(null, [board('a')])))).toMatchObject({ edit: false });
		expect(cleanupInput(nextMessage({ ...input(2), maxRefs: 0 }))).toMatchObject({ refs: [], edit: false });
	});
});

describe('message helpers', () => {
	it('leaves unchosen settings out of the request', () => {
		expect(uiChoices({ aspect: '', resolution: '' })).toEqual({});
		expect(uiChoices({ aspect: '16:9', resolution: '2K' })).toEqual({ aspect_ratio: '16:9', resolution: '2K' });
	});

	const current = { key: 'r_1', settings: { aspect_ratio: '1:1', resolution: '1K' } };
	const cleaned = { model: 'm', suggested: { resolution: '2K' }, forCurrent: 'r_1' };

	it('keeps the working image settings without a cleanup', () => {
		expect(fromCleanup(current, null)).toEqual({ suggested: { aspect_ratio: '1:1', resolution: '1K' } });
		expect(fromCleanup(null, null)).toEqual({ suggested: {} });
	});

	it("names the cleanup written for the image, keeping the image's settings (its suggestions went into your choice)", () => {
		expect(fromCleanup(current, cleaned)).toEqual({ suggested: { aspect_ratio: '1:1', resolution: '1K' }, cleanedBy: 'm' });
	});

	it('settles a new image\'s shape once every field the model offers was chosen', () => {
		const both = { aspect: ['1:1'], resolution: ['1K'] };
		expect(shapeSettled({ aspect: true, resolution: true }, both)).toBe(true);
		expect(shapeSettled({ aspect: true, resolution: false }, both)).toBe(false);
		expect(shapeSettled({ aspect: false, resolution: false }, both)).toBe(false);
		expect(shapeSettled({ aspect: true, resolution: false }, { aspect: ['1:1'], resolution: [] })).toBe(true);
		expect(shapeSettled({ aspect: false, resolution: false }, { aspect: [], resolution: [] })).toBe(true);
	});

	describe('askedShape', () => {
		const newImage = { aspect: '16:9', resolution: '2K' };
		const keep = { aspect: '', resolution: '' };
		const reshape = { aspect: '4:3', resolution: '' };

		it("asks for the session's shape for a new image", () => {
			expect(askedShape({ working: false, marked: false, newImage, reshape: keep })).toEqual(newImage);
		});

		it('asks for nothing for a marked change, whatever was chosen', () => {
			expect(askedShape({ working: true, marked: true, newImage, reshape })).toEqual(keep);
		});

		it("keeps the working image's shape for a whole-image change unless reshaped", () => {
			expect(askedShape({ working: true, marked: false, newImage, reshape: keep })).toEqual(keep);
			expect(askedShape({ working: true, marked: false, newImage, reshape })).toEqual(reshape);
		});
	});

	it('ignores a cleanup written for another image', () => {
		expect(fromCleanup(current, { ...cleaned, forCurrent: 'r_0' })).toEqual({ suggested: { aspect_ratio: '1:1', resolution: '1K' } });
	});
});

describe('marked changes', () => {
	const GUIDE = { id: sha('g'), path: `refs/${sha('g')}.png` };
	const marks = [
		{ points: [], note: 'Make the sign read NOODLES' },
		{ points: [], note: 'Matte black case' }
	];
	const busy = () => input(3, [board('a'), board('b', '', 'style')], {}, [mara], mara.id);

	it('sends the working image and the guide as Image 1 and 2, then the references, setting Keep and recipe lines aside', () => {
		const plan = markedMessage(busy(), GUIDE);
		expect(plan.marked).toBe(true);
		expect(plan.restyle).toBeNull();
		expect(plan.sent.map((r) => [r.id, r.role, r.badge])).toEqual([
			[CUR, 'edit-target', 1],
			[GUIDE.id, 'other', 2],
			[sha('m'), 'subject', 3],
			[sha('b'), 'style', 4],
			[sha('a'), 'other', 5]
		]);
		expect(plan.dropped).toEqual([]);
		expect(plan.keep).toEqual([]);
		expect(plan.keepPlan.lines).toEqual([]);
		expect(plan.recipes).toEqual([]);
		expect(plan.cleanedBy).toBeNull();
	});

	it('leaves out references switched off, and the working image when it is also on the board', () => {
		const i = input(3, [board('a'), board('c', 'image-3'), board('b', '', 'style')]);
		const plan = markedMessage({ ...i, session: { ...i.session, refsOff: [sha('a')] } }, GUIDE);
		expect(plan.sent.map((r) => r.id)).toEqual([CUR, GUIDE.id, sha('b')]);
	});

	it("cuts references past the model's limit, never the image or its guide", () => {
		const plan = markedMessage({ ...busy(), maxRefs: 3 }, GUIDE);
		expect(plan.sent.map((r) => r.id)).toEqual([CUR, GUIDE.id, sha('m')]);
		expect(plan.dropped.map((r) => r.id)).toEqual([sha('a'), sha('b')]);
		expect(markedSendable(plan)).toBe(true);
	});

	it('credits the cleanup of its notes, unless that was for another image', () => {
		const cleaned = { model: 'm', suggested: {}, forCurrent: item(3).uid };
		expect(markedMessage({ ...busy(), cleaned }, GUIDE).cleanedBy).toBe('m');
		expect(markedMessage({ ...busy(), cleaned: { ...cleaned, forCurrent: 'r_0' } }, GUIDE).cleanedBy).toBeNull();
	});

	it('leaves the usual next message as it was', () => {
		const plan = nextMessage(busy());
		expect(plan.marked).toBe(false);
		expect(plan.sent.length).toBeGreaterThan(2);
	});

	it('plans the guide under a placeholder until it is saved', () => {
		const plan = markedMessage(busy(), null);
		expect(plan.sent[1]).toMatchObject({ id: GUIDE_PLACEHOLDER, source: 'guide', name: 'marks' });
	});

	it('builds the request: the marked changes, then the two images and the references described', () => {
		const plan = markedMessage(busy(), GUIDE);
		const req = messageRequest(plan, markedText(plan, marks, ''));
		const r = buildRequest({ model, draft: req.draft, refs: req.refIds.map((id) => ({ id, url: `data:${id}` })), lead: req.lead, ui: {}, defaults: {}, keep: req.keepPlan, rules: ['No watermarks'] });
		expect(r.usedRefIds).toEqual([CUR, GUIDE.id, sha('m'), sha('b'), sha('a')]);
		const blocks = r.prompt.split('\n\n');
		expect(blocks[0].split('\n').slice(0, 3)).toEqual([
			'Make these changes to image 1, each inside its numbered outline in image 2:',
			'1 (red outline): Make the sign read NOODLES.',
			'2 (blue outline): Matte black case.'
		]);
		expect(r.prompt).not.toContain('keep these exactly');
		expect(blocks[1]).toBe('Rules for every image in this workspace:\n- No watermarks');
		expect(blocks[2].split('\n')).toEqual([
			'Image 1 is the image to edit: result #3, to be changed.',
			'Image 2 (marks) is a reference: image 1 with numbered coloured outlines marking where each change goes; a guide only.',
			'Image 3 (mara-face) is the subject: Mara.',
			'Image 4 is the style reference.',
			'Image 5 is a reference.'
		]);
	});

	it('keeps the image and its guide first when another model takes fewer images', () => {
		const plan = markedMessage(busy(), GUIDE);
		const req = messageRequest(plan, markedText(plan, marks, ''));
		const small: CatalogModel = { ...model, supported_parameters: { input_references: { type: 'range', min: 0, max: 3 } } };
		const r = buildRequest({ model: small, draft: req.draft, refs: req.refIds.map((id) => ({ id, url: `data:${id}` })), lead: req.lead, ui: {}, defaults: {}, keep: req.keepPlan, rules: [] });
		expect(r.usedRefIds).toEqual([CUR, GUIDE.id, sha('m')]);
		expect(r.droppedRefIds).toEqual([sha('a'), sha('b')]);
	});

	it('records no Keep or recipes, and the guide among the references', () => {
		const plan = markedMessage(busy(), GUIDE);
		const setup = messageSetup(plan, { refIds: [CUR, GUIDE.id], model: 'm', settings: {} });
		expect(setup).toMatchObject({ keep: [], recipes: [], refIds: [CUR, GUIDE.id], guide: GUIDE.id, working: { kind: 'image' } });
		expect(messageSetup(nextMessage(busy()), { refIds: [], model: 'm', settings: {} }).guide).toBeNull();
	});

	it("can't be sent when the model takes fewer than two images", () => {
		expect(markedSendable(markedMessage(busy(), GUIDE))).toBe(true);
		expect(markedSendable(markedMessage({ ...busy(), maxRefs: 2 }, GUIDE))).toBe(true);
		expect(markedSendable(markedMessage({ ...busy(), maxRefs: 1 }, GUIDE))).toBe(false);
		expect(markedSendable(nextMessage(busy()))).toBe(false);
	});

	it('is the usual next message without a working image', () => {
		expect(markedMessage(input(null, [board('a')]), GUIDE).marked).toBe(false);
	});
});
