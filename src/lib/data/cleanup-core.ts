import { sha256Hex } from '#lib/data/hash.ts';
import { CLEANUP_PROMPT_VERSION, CLEANUP_SEED } from '#lib/config.ts';
import { REF_ROLES } from '#lib/types.ts';
import type { CatalogModel, Draft, RefRole, WorkspaceDetails } from '#lib/types.ts';
import { isLegal, maxReferences, workspaceContext } from '#lib/data/build-request.ts';
import { enumOrAuto, extractJson, jsonRequest } from '#lib/data/chat-body.ts';
import { recipeLinesText, type RecipeLines } from '#lib/request-plan.ts';

export interface CleanupInput {
	idea: string;
	/** Previews in your order; `url` is a small JPEG data URL. */
	refs: { id: string; url: string }[];
	target: CatalogModel;
	/**
	 * A chat message about an existing image: image 1 is the current image, and the reply is an
	 * instruction for what to change in it rather than a full prompt.
	 */
	edit?: boolean;
	/** The recipe lines and notes the image request adds after the prompt. */
	recipes: RecipeLines;
	/** The workspace's description and rules, as they are when the cleanup runs. */
	workspace: WorkspaceDetails;
}

/** The aspects set by recipe lines, in the order of the lines. */
function recipeAspects(input: CleanupInput): string[] {
	return [...new Set((input.recipes?.lines ?? []).map((l) => l.aspect))];
}

/** The values an image model accepts for an enum setting, or null when it has no such setting. */
export function allowed(target: CatalogModel, name: string): string[] | null {
	const spec = target.supported_parameters[name];
	return spec?.type === 'enum' ? spec.values.map(String) : null;
}

/** The instructions for the model, then what it is told about the workspace when there is anything to tell. */
export function systemPrompt(target: CatalogModel, edit: boolean, workspace: WorkspaceDetails): string {
	const context = workspaceContext(workspace);
	const base = edit ? editPrompt(target) : newPrompt(target);
	return context ? `${base}\n\n${context}` : base;
}

function newPrompt(target: CatalogModel): string {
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
		ar ? `- If the idea implies a shape, suggest aspect_ratio from: ${ar.join(', ')}. Otherwise use "auto".` : '- This model has no aspect_ratio option; use "auto".',
		res ? `- Suggest resolution from: ${res.join(', ')} only if the idea asks for a size or level of detail. Otherwise use "auto".` : '- This model has no resolution option; use "auto".',
		'- Give the image a short title of 2 to 6 plain words that names what it shows (for example "Red fox asleep in snow"). No quotes, no trailing punctuation.',
		'- If something essential is genuinely ambiguous, add a short question to "questions". Otherwise leave it empty.',
		'- Reply with JSON only, matching the schema.'
	].join('\n');
}

/** For a message about an existing image: the reply says what to change in image 1, not what the whole picture is. */
function editPrompt(target: CatalogModel): string {
	const ar = allowed(target, 'aspect_ratio');
	const res = allowed(target, 'resolution');
	return [
		`You turn a person's rough request for changes to an existing image into one clear instruction for the image model "${target.name}" (${target.id}). Image 1 is the current image, the one to change. Any further images are references.`,
		'',
		'Rules:',
		'- Write the "prompt" as a plain, direct instruction that says what to change in image 1 and how, for example: "Change the sky to a clear night with a full moon low on the left, and light the snow with cool moonlight." Be specific about the change: what, where, and how it should look.',
		'- Keep every concrete detail the person asked for. Do not invent other changes. Do not describe image 1 back, except where needed to say where a change goes.',
		'- If the person asks for something from a reference image, say which image and what to take from it, by what it shows, never by file name.',
		`- For each image, give its role: one of ${REF_ROLES.join(', ')}. Image 1 is "edit-target". Add a note of at most 12 words saying what to take from each.`,
		`- The model accepts at most ${maxReferences(target)} reference images.`,
		ar ? `- Suggest aspect_ratio from: ${ar.join(', ')} only if the person asks to change the shape. Otherwise use "auto".` : '- This model has no aspect_ratio option; use "auto".',
		res ? `- Suggest resolution from: ${res.join(', ')} only if the person asks for a size or level of detail. Otherwise use "auto".` : '- This model has no resolution option; use "auto".',
		'- Give the changed image a short title of 2 to 6 plain words that names what it shows (for example "Red fox under a full moon"). No quotes, no trailing punctuation.',
		'- If something essential is genuinely ambiguous, add a short question to "questions". Otherwise leave it empty.',
		'- Reply with JSON only, matching the schema.'
	].join('\n');
}

export function responseSchema(target: CatalogModel, refCount: number) {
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
					aspect_ratio: enumOrAuto(allowed(target, 'aspect_ratio')),
					resolution: enumOrAuto(allowed(target, 'resolution'))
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
	const fromRecipes = recipeAspects(input);
	if (input.recipes && input.recipes.lines.length > 0) {
		parts.push(
			[
				`These aspects are set by recipes: ${fromRecipes.join(', ')}. The image request adds these lines after your prompt, word for word:`,
				...recipeLinesText(input.recipes),
				'- Do not contradict these lines anywhere in the prompt, and do not repeat them: describe only what the idea adds.'
			].join('\n')
		);
	}
	return parts.join('\n\n');
}

/** The cleanup request for one model; `params` are the request parameters it accepts. */
export function buildCleanupBody(input: CleanupInput, model: string, params: readonly string[] = []) {
	return jsonRequest(model, params, {
		temperature: 0,
		seed: CLEANUP_SEED,
		maxTokens: 4000,
		schemaName: 'image_prompt_draft',
		schema: responseSchema(input.target, input.refs.length),
		messages: [
			{ role: 'system', content: systemPrompt(input.target, input.edit ?? false, input.workspace) },
			{
				role: 'user',
				content: [
					{ type: 'text', text: userText(input) },
					...input.refs.map((r) => ({ type: 'image_url', image_url: { url: r.url } }))
				]
			}
		]
	});
}

export function cacheKey(input: CleanupInput, model: string): Promise<string> {
	const material = JSON.stringify([
		CLEANUP_PROMPT_VERSION,
		model,
		input.idea,
		input.refs.map((r) => r.id),
		input.target.id,
		input.edit ?? false,
		input.recipes?.lines.length ? input.recipes : null,
		workspaceContext(input.workspace)
	]);
	return sha256Hex(material);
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
