import { sha256Hex } from './hash';
import { ASPECT_INFO, CLEANUP_PROMPT_VERSION, CLEANUP_SEED } from '../config';
import { REF_ROLES } from '../types';
import type { Aspect, CatalogModel, Draft, KeepItem, RefRole } from '../types';
import { isLegal, maxReferences } from './build-request';

export interface CleanupInput {
	idea: string;
	/** Previews in your order; `url` is a small JPEG data URL. */
	refs: { id: string; url: string }[];
	target: CatalogModel;
	instructions?: string;
	previous?: Draft;
	/** When refining: the refined result's reference id and the aspects pinned to keep from it. */
	refine?: { ref: string; pins: Aspect[] };
	/**
	 * A chat message about an existing image: image 1 is the current image, and the reply is an
	 * instruction for what to change in it rather than a full prompt.
	 */
	edit?: boolean;
}

/** The refined image's number among the references, and its pins, when there is anything to describe. */
function refineTarget(input: CleanupInput): { image: number; pins: Aspect[] } | null {
	if (!input.refine || input.refine.pins.length === 0) return null;
	const image = input.refs.findIndex((r) => r.id === input.refine!.ref) + 1;
	return image > 0 ? { image, pins: input.refine.pins } : null;
}

function allowed(target: CatalogModel, name: string): string[] | null {
	const spec = target.supported_parameters[name];
	return spec?.type === 'enum' ? spec.values.map(String) : null;
}

export function systemPrompt(target: CatalogModel, edit = false): string {
	const ar = allowed(target, 'aspect_ratio');
	const res = allowed(target, 'resolution');
	if (edit) return editPrompt(target, ar, res);
	return [
		`You turn a person's rough idea and reference images into one clear, detailed prompt for the image model "${target.name}" (${target.id}).`,
		'',
		'Rules:',
		'- Write the prompt as plain descriptive prose: subject, setting, composition, lighting, style, mood, and any text that must appear (quoted exactly).',
		"- Keep every concrete detail the person asked for. Do not invent new subjects or change their intent. Fill gaps only with neutral, sensible choices.",
		'- Refer to reference images by what they show and what they are for, never by file names.',
		`- For each reference image, give its role: one of ${REF_ROLES.join(', ')}. "edit-target" means the image should be changed rather than used as inspiration. Add a note of at most 12 words saying what to take from it.`,
		`- The model accepts at most ${maxReferences(target)} reference images.`,
		ar ? `- If the idea implies a shape, suggest aspect_ratio from: ${ar.join(', ')}. Otherwise use null.` : '- This model has no aspect_ratio option; use null.',
		res ? `- Suggest resolution from: ${res.join(', ')} only if the idea asks for a size or level of detail. Otherwise use null.` : '- This model has no resolution option; use null.',
		'- Give the image a short title of 2 to 6 plain words that names what it shows (for example "Red fox asleep in snow"). No quotes, no trailing punctuation.',
		'- If something essential is genuinely ambiguous, add a short question to "questions". Otherwise leave it empty.',
		'- When revising a previous draft, apply the new instructions to it. If an instruction changes the camera angle, framing, pose, setting, lighting, colour or style, rewrite or remove the earlier sentences that conflict with it, so the prompt never asks for both. Keep everything else unchanged. If the previous draft asked questions, the instructions may answer them; use those answers and do not ask the same questions again.',
		'- Reply with JSON only, matching the schema.'
	].join('\n');
}

/** For a message about an existing image: the reply says what to change in image 1, not what the whole picture is. */
function editPrompt(target: CatalogModel, ar: string[] | null, res: string[] | null): string {
	return [
		`You turn a person's rough request for changes to an existing image into one clear instruction for the image model "${target.name}" (${target.id}). Image 1 is the current image, the one to change. Any further images are references.`,
		'',
		'Rules:',
		'- Write the "prompt" as a plain, direct instruction that says what to change in image 1 and how, for example: "Change the sky to a clear night with a full moon low on the left, and light the snow with cool moonlight." Be specific about the change: what, where, and how it should look.',
		'- Keep every concrete detail the person asked for. Do not invent other changes. Do not describe image 1 back, except where needed to say where a change goes.',
		'- If the person asks for something from a reference image, say which image and what to take from it, by what it shows, never by file name.',
		`- For each image, give its role: one of ${REF_ROLES.join(', ')}. Image 1 is "edit-target". Add a note of at most 12 words saying what to take from each.`,
		`- The model accepts at most ${maxReferences(target)} reference images.`,
		ar ? `- Suggest aspect_ratio from: ${ar.join(', ')} only if the person asks to change the shape. Otherwise use null.` : '- This model has no aspect_ratio option; use null.',
		res ? `- Suggest resolution from: ${res.join(', ')} only if the person asks for a size or level of detail. Otherwise use null.` : '- This model has no resolution option; use null.',
		'- Give the changed image a short title of 2 to 6 plain words that names what it shows (for example "Red fox under a full moon"). No quotes, no trailing punctuation.',
		'- If something essential is genuinely ambiguous, add a short question to "questions". Otherwise leave it empty.',
		'- Reply with JSON only, matching the schema.'
	].join('\n');
}

export function responseSchema(target: CatalogModel, refCount: number, pins: Aspect[] = []) {
	const nullableEnum = (values: string[] | null) =>
		values ? { type: ['string', 'null'], enum: [...values, null] } : { type: 'null' };
	const keep =
		pins.length > 0
			? {
					keep: {
						type: 'array',
						items: {
							type: 'object',
							additionalProperties: false,
							required: ['aspect', 'detail'],
							properties: { aspect: { type: 'string', enum: [...pins] }, detail: { type: 'string' } }
						}
					}
				}
			: {};
	return {
		type: 'object',
		additionalProperties: false,
		required: ['title', 'prompt', 'references', 'suggested', 'questions', ...Object.keys(keep)],
		properties: {
			...keep,
			title: { type: 'string' },
			prompt: { type: 'string' },
			references: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: ['image', 'role', 'note'],
					properties: {
						image: { type: 'integer', minimum: 1, maximum: Math.max(1, refCount) },
						role: { type: 'string', enum: [...REF_ROLES] },
						note: { type: 'string' }
					}
				}
			},
			suggested: {
				type: 'object',
				additionalProperties: false,
				required: ['aspect_ratio', 'resolution'],
				properties: {
					aspect_ratio: nullableEnum(allowed(target, 'aspect_ratio')),
					resolution: nullableEnum(allowed(target, 'resolution'))
				}
			},
			questions: { type: 'array', items: { type: 'string' } }
		}
	};
}

function userText(input: CleanupInput): string {
	const label = input.edit ? 'Requested change to image 1' : 'Idea';
	const parts = [`${label}:\n${input.idea.trim() || '(none given; work from the images)'}`];
	parts.push(
		input.refs.length > 0
			? `There are ${input.refs.length} reference images, attached below in order as image 1 to ${input.refs.length}.`
			: 'There are no reference images.'
	);
	if (input.previous) {
		const prev = {
			prompt: input.previous.prompt,
			references: input.previous.references.map((r) => ({
				image: input.refs.findIndex((x) => x.id === r.id) + 1,
				role: r.role,
				note: r.note
			})),
			suggested: input.previous.suggested,
			...(input.previous.questions.length > 0 ? { questions: input.previous.questions } : {}),
			...(input.previous.keep?.items.some((k) => k.detail) ? { keep: input.previous.keep.items.filter((k) => k.detail) } : {})
		};
		parts.push(`Previous draft:\n${JSON.stringify(prev)}`);
	}
	const refine = refineTarget(input);
	if (refine) {
		const n = refine.image;
		const pinned = refine.pins.map((a) => `${a} (${ASPECT_INFO[a].hint})`).join('; ');
		const free = (Object.keys(ASPECT_INFO) as Aspect[]).filter((a) => !refine.pins.includes(a));
		parts.push(
			[
				`Refining image ${n}. The person pinned these aspects of image ${n} to keep: ${pinned}.`,
				`- In "keep", give one entry per pinned aspect, describing it in great detail exactly as it appears in image ${n}, so the image model can preserve it.`,
				free.length
					? `- These aspects are not pinned and may change: ${free.join(', ')}. Describe them in the prompt as the idea and instructions ask, stated positively and in photographic terms for camera and lighting. Do not describe them from image ${n}, and do not tell the image model to take them from image ${n}.`
					: '- Every aspect is pinned: the prompt should describe only the changes the instructions ask for.'
			].join('\n')
		);
	}
	if (input.instructions?.trim()) parts.push(`Revision instructions:\n${input.instructions.trim()}`);
	return parts.join('\n\n');
}

export function buildCleanupBody(input: CleanupInput, model: string) {
	return {
		model,
		temperature: 0,
		seed: CLEANUP_SEED,
		max_tokens: 4000,
		provider: { require_parameters: true },
		response_format: {
			type: 'json_schema',
			json_schema: { name: 'image_prompt_draft', strict: true, schema: responseSchema(input.target, input.refs.length, refineTarget(input)?.pins) }
		},
		messages: [
			{ role: 'system', content: systemPrompt(input.target, input.edit) },
			{
				role: 'user',
				content: [
					{ type: 'text', text: userText(input) },
					...input.refs.map((r) => ({ type: 'image_url', image_url: { url: r.url } }))
				]
			}
		]
	};
}

export function cacheKey(input: CleanupInput, model: string): Promise<string> {
	const material = JSON.stringify([
		CLEANUP_PROMPT_VERSION,
		model,
		input.idea,
		input.refs.map((r) => r.id),
		input.target.id,
		input.instructions ?? '',
		input.previous ?? null,
		input.refine ?? null,
		input.edit ?? false
	]);
	return sha256Hex(material);
}

/** Strips a ```json fence if a model adds one despite the schema. */
function extractJson(content: string): unknown {
	const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
	return JSON.parse(trimmed);
}

/** Validates the model's JSON and maps image numbers back to reference ids. Throws if unusable. */
export function parseDraft(content: string, input: CleanupInput): Draft {
	const raw = extractJson(content) as Record<string, unknown>;
	if (typeof raw?.prompt !== 'string' || raw.prompt.trim() === '') throw new Error('No prompt in the reply.');

	const seen = new Set<string>();
	const references = (Array.isArray(raw.references) ? raw.references : []).flatMap((r) => {
		const ref = input.refs[Number((r as { image?: unknown }).image) - 1];
		if (!ref || seen.has(ref.id)) return [];
		seen.add(ref.id);
		const role = (r as { role?: unknown }).role;
		const note = (r as { note?: unknown }).note;
		return [
			{
				id: ref.id,
				role: ((REF_ROLES as readonly string[]).includes(role as string) ? role : 'other') as RefRole,
				note: typeof note === 'string' ? note : ''
			}
		];
	});
	for (const ref of input.refs) {
		if (!seen.has(ref.id)) references.push({ id: ref.id, role: 'other', note: '' });
	}

	const suggested: Draft['suggested'] = {};
	const s = (raw.suggested ?? {}) as Record<string, unknown>;
	for (const name of ['aspect_ratio', 'resolution'] as const) {
		const spec = input.target.supported_parameters[name];
		const v = s[name];
		if (spec && typeof v === 'string' && isLegal(spec, v)) suggested[name] = v;
	}

	const questions = (Array.isArray(raw.questions) ? raw.questions : []).filter(
		(q): q is string => typeof q === 'string' && q.trim() !== ''
	);

	const title = typeof raw.title === 'string' ? raw.title.trim().replace(/^["']+|["'.!]+$/g, '').slice(0, 80) : '';

	const pins = input.refine?.pins ?? [];
	const described = new Map<Aspect, string>();
	for (const k of Array.isArray(raw.keep) ? raw.keep : []) {
		const { aspect, detail } = (k ?? {}) as { aspect?: unknown; detail?: unknown };
		if (pins.includes(aspect as Aspect) && typeof detail === 'string' && detail.trim() && !described.has(aspect as Aspect)) {
			described.set(aspect as Aspect, detail.trim());
		}
	}
	const items: KeepItem[] = pins.map((aspect) => ({ aspect, detail: described.get(aspect) ?? '' }));
	const keep = input.refine && items.length > 0 ? { keep: { ref: input.refine.ref, items } } : {};

	return { ...(title ? { title } : {}), prompt: raw.prompt.trim(), references, suggested, questions, ...keep };
}
