import { describe, expect, it } from 'vitest';
import { buildRequest, SUBJECT_FIRST } from '#lib/data/build-request.ts';
import {
	cleanupInput,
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
import type { Aspect, CatalogModel, KeepEntry, Ref, RefRole, SessionItem, SessionRecipe } from '#lib/types.ts';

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
const fromImg = (...aspects: Aspect[]): KeepEntry[] => aspects.map((aspect) => ({ aspect, from: { kind: 'image' } }));

/** A session working on image `seq` (or a new shot for null), with board references and Keep. */
function input(seq: number | null, refs: Ref[] = [], keep: KeepEntry[] = [], over: Partial<NextMessageInput> = {}): NextMessageInput {
	const items = seq ? [item(seq)] : [];
	return {
		session: { working: seq ? { kind: 'image', result: items[0].uid } : { kind: 'new-shot' }, keep, references: refs, refsOff: [], recipes: [] },
		items,
		maxRefs: 14,
		cleaned: null,
		...over
	};
}
const build = (i: NextMessageInput, text: string) => {
	const req = messageRequest(nextMessage(i), text);
	return buildRequest({ model, draft: req.draft, refs: req.refIds.map((id) => ({ id, url: `data:${id}` })), ui: {}, defaults: {}, keep: req.keepPlan, rules: [] });
};

describe('the image request, as today', () => {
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
			['Image 1 is the subject: result #3, for reference.', 'Image 2 (red-fox) is a reference.', 'Image 3 (result-2) is a reference.', 'Image 4 is a reference.'].join('\n')
		);
	});

	it('puts the working image first, as a subject with a Keep block for what is kept from it', () => {
		const r = build(input(3, [board('s')], fromImg('subject', 'pose')), 'Make it night');
		expect(r.usedRefIds).toEqual([CUR, sha('s')]);
		expect(r.prompt).toBe(
			[
				'Make it night',
				'From image 1, keep these exactly as they are:\n- Subject: as in image 1\n- Pose: as in image 1\nEnsure these remain completely unchanged; everything else follows the description above.',
				'Image 1 is the subject: result #3; keep only what the Keep lines list.\nImage 2 is a reference.'
			].join('\n\n')
		);
	});

	it('sends the working image as the image to edit when composition, camera and setting are kept', () => {
		const r = build(input(1, [], fromImg('composition', 'camera', 'setting')), 'Add a moon');
		expect(r.prompt).toContain('Image 1 is the image to edit: result #1, to be changed.');
	});

	it('includes no earlier prompt text, and no Keep block with nothing kept', () => {
		const r = build(input(2), 'Warmer light');
		expect(r.prompt).toBe('Warmer light\n\nImage 1 is the subject: result #2, for reference.');
	});

	it("uses a cleanup's descriptions of kept aspects, only for aspects still kept and the image it was written for", () => {
		const cleaned: CleanupNotes = {
			model: 'm',
			keep: [
				{ aspect: 'subject', detail: 'a red fox curled up asleep.' },
				{ aspect: 'pose', detail: 'curled up' }
			],
			suggested: {},
			forCurrent: item(2).uid
		};
		const r = build(input(2, [], fromImg('subject'), { cleaned }), 'Make it night');
		expect(r.prompt).toContain('- Subject: a red fox curled up asleep\n');
		expect(r.prompt).not.toContain('Pose');
		expect(build(input(2, [], fromImg('subject'), { cleaned: { ...cleaned, forCurrent: 'r_0000000000000009' } }), 'x').prompt).toContain('- Subject: as in image 1');
	});

	it("uses a cleanup's suggested aspect ratio unless you chose one", () => {
		const cleaned: CleanupNotes = { model: 'm', keep: [], suggested: { aspect_ratio: '16:9' }, forCurrent: null };
		const req = messageRequest(nextMessage(input(null, [], [], { cleaned })), 'Wide shot');
		const wide = { ...model, supported_parameters: { ...model.supported_parameters, aspect_ratio: { type: 'enum' as const, values: ['1:1', '16:9'] } } };
		const refs = req.refIds.map((id) => ({ id, url: id }));
		expect(buildRequest({ model: wide, draft: req.draft, refs, ui: {}, defaults: {}, rules: [] }).settings.aspect_ratio).toBe('16:9');
		expect(buildRequest({ model: wide, draft: req.draft, refs, ui: { aspect_ratio: '1:1' }, defaults: {}, rules: [] }).settings.aspect_ratio).toBe('1:1');
	});

	it('gives a byte-identical body for the same input', () => {
		const i = input(3, [board('s')], fromImg('subject'));
		expect(JSON.stringify(build(i, 'Make it night').body)).toBe(JSON.stringify(build(i, 'Make it night').body));
	});
});

describe('nextMessage', () => {
	it('names the working image and whether it is edited in place or redrawn', () => {
		const redraw = nextMessage(input(3, [], fromImg('subject')));
		expect(redraw.working).toMatchObject({ ref: CUR, inPlace: false });
		expect(redraw.working?.item.seq).toBe(3);
		expect(nextMessage(input(3, [], fromImg('composition', 'camera', 'setting'))).working?.inPlace).toBe(true);
		expect(nextMessage(input(null)).working).toBeNull();
	});

	it('treats a working image that is gone as a new shot, keeping nothing from it', () => {
		const i = input(3, [board('s')], fromImg('subject'));
		const plan = nextMessage({ ...i, items: [] });
		expect(plan).toMatchObject({ working: null, missing: true, keep: [], lines: [] });
		expect(plan.sent.map((r) => r.id)).toEqual([sha('s')]);
	});

	it('numbers what is sent in request order and lists what the limit drops', () => {
		const refs = [board('a', 'Alpha'), board('b', 'beta', 'style'), board('d', 'delta')];
		const plan = nextMessage({ ...input(3, refs, fromImg('subject')), maxRefs: 3 });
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

	it('lists the Keep lines in aspect order with their source names', () => {
		const mara: SessionRecipe = {
			id: 'rc_0123456789ab',
			version: 3,
			name: 'Mara',
			always: [{ aspect: 'subject', detail: 'red hair' }],
			notes: '',
			references: [board('m', 'mara-face', 'subject')],
			keepFromImage: []
		};
		const keep: KeepEntry[] = [{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } }, ...fromImg('lighting')];
		const i = input(4, [], keep);
		const plan = nextMessage({ ...i, session: { ...i.session, recipes: [mara] } });
		expect(plan.lines.map((l) => [l.label, l.sourceName, l.detail])).toEqual([
			['Subject', 'Mara', 'red hair'],
			['Lighting', '#4', '']
		]);
		expect(plan.recipes).toEqual([{ id: mara.id, version: 3 }]);
		expect(plan.sent.find((r) => r.id === sha('m'))).toMatchObject({ recipeName: 'Mara', path: `refs/${sha('m')}.png` });
		// A recipe reference with no note is described by its recipe's name.
		expect(messageRequest(plan, 'x').draft.references.find((r) => r.id === sha('m'))).toEqual({ id: sha('m'), role: 'subject', note: 'Mara', label: 'mara-face' });
	});
});

describe('the image request with recipes', () => {
	const mara: SessionRecipe = {
		id: 'rc_0123456789ab',
		version: 3,
		name: 'Mara',
		always: [{ aspect: 'subject', detail: 'a red-haired woman in her thirties, scar over her left brow, green wool coat' }],
		notes: '',
		references: [board('m', 'mara-face', 'subject')],
		keepFromImage: []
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
		references: [board('i', 'ink-wash-sample', 'style', 'brush texture')],
		keepFromImage: []
	};
	const keep: KeepEntry[] = [
		{ aspect: 'subject', from: { kind: 'recipe', id: mara.id } },
		{ aspect: 'lighting', from: { kind: 'image' } },
		{ aspect: 'colour', from: { kind: 'recipe', id: ink.id } },
		{ aspect: 'style', from: { kind: 'recipe', id: ink.id } }
	];
	const withRecipes = (seq: number | null, recipes = [mara, ink], k = keep): NextMessageInput => {
		const i = input(seq, [board('b', 'harbour')], k);
		return { ...i, session: { ...i.session, recipes } };
	};

	it('sends the merged Keep block, and names recipe references by their recipe unless they have a note', () => {
		const cleaned: CleanupNotes = { model: 'm', keep: [{ aspect: 'lighting', detail: 'soft window light from the left' }], suggested: {}, forCurrent: item(4).uid };
		const r = build({ ...withRecipes(4), cleaned }, 'Mara reads by the window');
		expect(r.usedRefIds).toEqual([sha('4'), sha('m'), sha('i'), sha('b')]);
		expect(r.prompt).toBe(
			[
				'Mara reads by the window',
				[
					'Keep these in this image:',
					'- Subject (Mara): a red-haired woman in her thirties, scar over her left brow, green wool coat',
					'- Lighting (from image 1): soft window light from the left',
					'- Colour (Ink wash): muted indigo and sepia',
					'- Style (Ink wash): loose ink wash, visible brush texture',
					'Ink wash: Leave the paper showing.',
					SUBJECT_FIRST,
					'Ensure these remain completely unchanged; everything else follows the description above.'
				].join('\n'),
				[
					'Image 1 is the subject: result #4; keep only what the Keep lines list.',
					'Image 2 (mara-face) is the subject: Mara.',
					'Image 3 (ink-wash-sample) is the style reference: brush texture.',
					'Image 4 (harbour) is a reference.'
				].join('\n')
			].join('\n\n')
		);
	});

	it('tells Clean up the recipe lines and notes, and keeps only image aspects to describe', () => {
		const c = cleanupInput(nextMessage(withRecipes(4)));
		expect(c.refine).toEqual({ ref: sha('4'), pins: ['lighting'] });
		expect(c.recipes).toEqual({
			lines: [
				{ aspect: 'subject', detail: mara.always[0].detail, recipe: 'Mara' },
				{ aspect: 'colour', detail: 'muted indigo and sepia', recipe: 'Ink wash' },
				{ aspect: 'style', detail: 'loose ink wash, visible brush texture', recipe: 'Ink wash' }
			],
			notes: [{ recipe: 'Ink wash', text: 'Leave the paper showing' }]
		});
		expect(cleanupInput(nextMessage(input(2))).recipes).toEqual({ lines: [], notes: [] });
	});
});

describe('what a message records', () => {
	it('records what was sent', () => {
		const plan = nextMessage(input(3, [board('s')], fromImg('subject')));
		const req = messageRequest(plan, 'x', 'Night fox');
		expect(req).toMatchObject({ parentId: item(3).uid, keep: fromImg('subject'), recipes: [], refIds: [CUR, sha('s')] });
		expect(req.draft.title).toBe('Night fox');
		expect(messageSetup(plan, { refIds: [CUR], model: 'm', settings: { resolution: '1K' } })).toEqual({
			working: { kind: 'image', result: item(3).uid },
			keep: fromImg('subject'),
			refIds: [CUR],
			guide: null,
			recipes: [],
			model: 'm',
			settings: { resolution: '1K' }
		});
		expect(messageSetup(nextMessage(input(null)), { refIds: [], model: 'm', settings: {} }).working).toEqual({ kind: 'new-shot' });
	});
});

describe('cleanupInput', () => {
	it('sends Clean up the same images in the same order as the image request', () => {
		const plan = nextMessage({ ...input(3, [board('a'), board('b', '', 'style'), board('d')], fromImg('subject', 'pose')), maxRefs: 3 });
		const c = cleanupInput(plan);
		expect(c.refs.map((r) => r.id)).toEqual(plan.sent.map((r) => r.id));
		expect(c).toMatchObject({ edit: true, refine: { ref: CUR, pins: ['subject', 'pose'] } });
	});

	it('is not an edit without a working image, and describes nothing when nothing is kept from it', () => {
		expect(cleanupInput(nextMessage(input(null, [board('a')])))).toMatchObject({ edit: false });
		expect(cleanupInput(nextMessage(input(null, [board('a')]))).refine).toBeUndefined();
		expect(cleanupInput(nextMessage(input(2))).refine).toBeUndefined();
		expect(cleanupInput(nextMessage({ ...input(2, [], fromImg('subject')), maxRefs: 0 }))).toMatchObject({ refs: [], edit: false });
	});
});

describe('message helpers', () => {
	it('leaves unchosen settings out of the request', () => {
		expect(uiChoices({ aspect: '', resolution: '' })).toEqual({});
		expect(uiChoices({ aspect: '16:9', resolution: '2K' })).toEqual({ aspect_ratio: '16:9', resolution: '2K' });
	});

	const current = { key: 'r_1', settings: { aspect_ratio: '1:1', resolution: '1K' } };
	const cleaned = { model: 'm', keep: [{ aspect: 'subject' as const, detail: 'a fox' }], suggested: { resolution: '2K' }, forCurrent: 'r_1' };

	it('keeps the working image settings without a cleanup', () => {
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

describe('marked changes', () => {
	const GUIDE = { id: sha('g'), path: `refs/${sha('g')}.png` };
	const marks = [
		{ points: [], note: 'Make the sign read NOODLES' },
		{ points: [], note: 'Matte black case' }
	];
	const mara = {
		id: 'rc_mara',
		name: 'Mara',
		version: 1,
		always: [{ aspect: 'subject' as const, detail: 'red hair' }],
		notes: '',
		references: [board('m', 'mara')]
	} as unknown as SessionRecipe;
	const busy = () => {
		const i = input(3, [board('a'), board('b', '', 'style')], [...fromImg('composition'), { aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } }]);
		return { ...i, session: { ...i.session, recipes: [mara] } };
	};

	it('sends only the working image to edit and the guide, setting Keep, references and recipes aside', () => {
		const plan = markedMessage(busy(), GUIDE);
		expect(plan.marked).toBe(true);
		expect(plan.working?.inPlace).toBe(true);
		expect(plan.sent.map((r) => [r.id, r.role, r.badge])).toEqual([
			[CUR, 'edit-target', 1],
			[GUIDE.id, 'other', 2]
		]);
		expect(plan.keep).toEqual([]);
		expect(plan.keepPlan.lines).toEqual([]);
		expect(plan.recipes).toEqual([]);
		expect(plan.cleanedBy).toBeNull();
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

	it('builds the request: the marked changes, then the two images described', () => {
		const plan = markedMessage(busy(), GUIDE);
		const req = messageRequest(plan, markedText(plan, marks, ''));
		const r = buildRequest({ model, draft: req.draft, refs: req.refIds.map((id) => ({ id, url: `data:${id}` })), ui: {}, defaults: {}, keep: req.keepPlan, rules: ['No watermarks'] });
		expect(r.usedRefIds).toEqual([CUR, GUIDE.id]);
		const blocks = r.prompt.split('\n\n');
		expect(blocks[0].split('\n').slice(0, 3)).toEqual([
			'Make these changes to image 1, each inside its numbered outline in image 2:',
			'1 (red outline): Make the sign read NOODLES.',
			'2 (blue outline): Matte black case.'
		]);
		expect(r.prompt).not.toContain('keep these exactly');
		expect(blocks[1]).toBe('Rules for every image in this workspace:\n- No watermarks');
		expect(blocks[2]).toBe(
			'Image 1 is the image to edit: result #3, to be changed.\nImage 2 (marks) is a reference: image 1 with numbered coloured outlines marking where each change goes; a guide only.'
		);
	});

	it('records no Keep or recipes, and the guide among the references', () => {
		const plan = markedMessage(busy(), GUIDE);
		const setup = messageSetup(plan, { refIds: [CUR, GUIDE.id], model: 'm', settings: {} });
		expect(setup).toMatchObject({ keep: [], recipes: [], refIds: [CUR, GUIDE.id], guide: GUIDE.id, working: { kind: 'image' } });
		expect(messageSetup(nextMessage(busy()), { refIds: [], model: 'm', settings: {} }).guide).toBeNull();
	});

	it("can't be sent when the model takes fewer than two images", () => {
		expect(markedSendable(markedMessage(busy(), GUIDE))).toBe(true);
		expect(markedSendable(markedMessage({ ...busy(), maxRefs: 1 }, GUIDE))).toBe(false);
		expect(markedSendable(nextMessage(busy()))).toBe(false);
	});

	it('is the usual next message without a working image', () => {
		expect(markedMessage(input(null, [board('a')]), GUIDE).marked).toBe(false);
	});
});
