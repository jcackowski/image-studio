import { createHash } from 'node:crypto';
import { CLEANUP_PROMPT_VERSION, CLEANUP_SEED } from '../config';
import { REF_ROLES } from '../types';
import type { CatalogModel, Draft, RefRole } from '../types';
import { isLegal, maxReferences } from './build-request';

export interface CleanupInput {
	idea: string;
	/** Previews in your order; `url` is a small JPEG data URL. */
	refs: { id: string; url: string }[];
	target: CatalogModel;
	instructions?: string;
	previous?: Draft;
}

function allowed(target: CatalogModel, name: string): string[] | null {
	const spec = target.supported_parameters[name];
	return spec?.type === 'enum' ? spec.values.map(String) : null;
}

export function systemPrompt(target: CatalogModel): string {
	const ar = allowed(target, 'aspect_ratio');
	const res = allowed(target, 'resolution');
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
		'- When revising a previous draft, apply the new instructions to it and keep everything else unchanged. If the previous draft asked questions, the instructions may answer them; use those answers and do not ask the same questions again.',
		'- Reply with JSON only, matching the schema.'
	].join('\n');
}

export function responseSchema(target: CatalogModel, refCount: number) {
	const nullableEnum = (values: string[] | null) =>
		values ? { type: ['string', 'null'], enum: [...values, null] } : { type: 'null' };
	return {
		type: 'object',
		additionalProperties: false,
		required: ['title', 'prompt', 'references', 'suggested', 'questions'],
		properties: {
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
	const parts = [`Idea:\n${input.idea.trim() || '(none given; work from the images)'}`];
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
			...(input.previous.questions.length > 0 ? { questions: input.previous.questions } : {})
		};
		parts.push(`Previous draft:\n${JSON.stringify(prev)}`);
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
			json_schema: { name: 'image_prompt_draft', strict: true, schema: responseSchema(input.target, input.refs.length) }
		},
		messages: [
			{ role: 'system', content: systemPrompt(input.target) },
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

export function cacheKey(input: CleanupInput, model: string): string {
	const material = JSON.stringify([
		CLEANUP_PROMPT_VERSION,
		model,
		input.idea,
		input.refs.map((r) => r.id),
		input.target.id,
		input.instructions ?? '',
		input.previous ?? null
	]);
	return createHash('sha256').update(material).digest('hex');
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

	return { ...(title ? { title } : {}), prompt: raw.prompt.trim(), references, suggested, questions };
}
