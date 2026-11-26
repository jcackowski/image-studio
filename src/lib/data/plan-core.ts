/**
 * Plan image: three requests that turn a long story into one image prompt. (1) Read the story and ask which
 * moment to show. (2) With the moment chosen, ask the rest, broad to specific, with options that fit it.
 * (3) Write the prompt from the story and the answers. Pure: builds requests and checks replies.
 */
import { PLAN_TOPICS } from '#lib/types.ts';
import type { CatalogModel, PlanAnswer, PlanDraft, PlanOption, PlanQuestion, PlanStart, PlanTopic, WorkspaceDetails } from '#lib/types.ts';
import { workspaceContext } from '#lib/data/build-request.ts';
import { allowed } from '#lib/data/cleanup-core.ts';
import { extractJson, jsonRequest } from '#lib/data/chat-body.ts';
import { recipeLinesText, type RecipeLines } from '#lib/request-plan.ts';

const SAMPLING = { temperature: 0.3, seed: 7, maxTokens: 16_000 };
const MAX_OPTIONS = 4;
const MAX_QUESTIONS = 7;

const OPTION_SCHEMA = {
	type: 'object',
	additionalProperties: false,
	required: ['label', 'detail'],
	properties: { label: { type: 'string' }, detail: { type: 'string' } }
};

const OPTION_RULES = [
	'- Each option has a "label" of at most 6 words and a "detail" of one sentence describing how the image would look.',
	'- "default" is the 0-based index of the option you would pick if the person has no preference.'
];

function startSystem(target: CatalogModel): string {
	return [
		`You help a person turn a long story or set of character notes into ONE image, made by the image model "${target.name}".`,
		'The story is too long and unfocused to use as a prompt. You brief it the way an illustrator briefs a client, one decision at a time. This first step decides the most important thing: which moment, or what kind of picture.',
		'',
		'Rules:',
		'- "summary": one or two sentences, addressed to the person, on what image they seem to want.',
		'- "assumed": short statements of visual facts the story itself settles (appearance, clothing, key objects), so they need not be asked. Leave out anything the recipe lines set, if any are given: those are fixed already.',
		'- "moment": one question with 3 or 4 options. Each option is a distinct scene from the story, or a distinct kind of picture (for example a plain character portrait) if the person seems to want that.',
		...OPTION_RULES,
		'- Reply with JSON only, matching the schema.'
	].join('\n');
}

const START_SCHEMA = {
	type: 'object',
	additionalProperties: false,
	required: ['summary', 'assumed', 'moment'],
	properties: {
		summary: { type: 'string' },
		assumed: { type: 'array', items: { type: 'string' } },
		moment: {
			type: 'object',
			additionalProperties: false,
			required: ['question', 'options', 'default'],
			properties: { question: { type: 'string' }, options: { type: 'array', items: OPTION_SCHEMA }, default: { type: 'integer' } }
		}
	}
};

/** The topics to ask about for this image model: the shape only when it has aspect ratios. */
function topicsFor(target: CatalogModel): string[] {
	return allowed(target, 'aspect_ratio') ? [...PLAN_TOPICS] : PLAN_TOPICS.filter((t) => t !== 'aspect');
}

function questionsSystem(target: CatalogModel): string {
	const ratios = allowed(target, 'aspect_ratio');
	const topics = topicsFor(target);
	return [
		`You help a person turn a long story into ONE image, made by the image model "${target.name}". They have already chosen the moment. Now write the remaining questions an illustrator would ask about that moment, ordered from broad to specific:`,
		`subject (who is in frame) → pose → setting → composition and camera → lighting and colour → style${ratios ? ' → aspect (shape)' : ''}.`,
		'',
		'Rules:',
		`- Ask 3 to ${MAX_QUESTIONS} questions. Skip any topic the story or the chosen moment already settles.`,
		'- Every option must fit the chosen moment. Do not offer poses, places or lighting from other scenes.',
		"- Options for subject, pose and setting must use the story's own details: names, places, objects.",
		'- Each question gets 3 or 4 options.',
		...OPTION_RULES,
		ratios ? `- For the aspect question, labels must be ratios from: ${ratios.join(', ')}.` : '- Do not ask about the shape.',
		`- "topic" is one of: ${topics.join(', ')}.`,
		'- Reply with JSON only, matching the schema.'
	].join('\n');
}

function questionsSchema(target: CatalogModel) {
	return {
		type: 'object',
		additionalProperties: false,
		required: ['questions'],
		properties: {
			questions: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: ['topic', 'question', 'options', 'default'],
					properties: {
						topic: { type: 'string', enum: topicsFor(target) },
						question: { type: 'string' },
						options: { type: 'array', items: OPTION_SCHEMA },
						default: { type: 'integer' }
					}
				}
			}
		}
	};
}

function promptSystem(target: CatalogModel): string {
	return [
		`You write one prompt for the image model "${target.name}" from a story and the person's answers about the image they want.`,
		'',
		'Rules:',
		'- Describe only what can be seen: subject and appearance, pose, setting, composition and camera, lighting, colour, style, and any lettering (quoted exactly).',
		'- Use the story for visual details the answers leave open (clothes, scars, objects, places), but leave out backstory, names and plot that cannot be seen.',
		'- Where the person said "Let AI decide", choose what suits the story and the chosen moment.',
		'- Do not mention the shape or aspect ratio; it is set separately.',
		'- Plain descriptive prose, about 80 to 200 words.',
		'- "title": 2 to 6 plain words naming what the image shows. No quotes, no trailing punctuation.',
		'- Reply with JSON only, matching the schema.'
	].join('\n');
}

const PROMPT_SCHEMA = {
	type: 'object',
	additionalProperties: false,
	required: ['title', 'prompt'],
	properties: { title: { type: 'string' }, prompt: { type: 'string' } }
};

function settled(assumed: string[]): string {
	return assumed.length ? `\n\nSettled by the story:\n${assumed.map((a) => `- ${a}`).join('\n')}` : '';
}

/** The recipe lines the image is sent with, which every question, option and the prompt must fit; empty without any. */
function fixed(recipes: RecipeLines | undefined): string {
	if (!recipes || recipes.lines.length === 0) return '';
	const intro = 'Set by recipes: these lines are sent to the image model with the prompt, and the image must match them. Nothing you write may contradict them.';
	return `\n\n${[intro, ...recipeLinesText(recipes)].join('\n')}`;
}

/** A step's instructions, then what the model is told about the workspace when there is anything to tell. */
function system(rules: string, workspace: WorkspaceDetails) {
	const context = workspaceContext(workspace);
	return { role: 'system', content: context ? `${rules}\n\n${context}` : rules };
}

function user(text: string) {
	return [{ role: 'user', content: text }];
}

export interface PlanStartInput {
	story: string;
	target: CatalogModel;
	/** The Keep lines and notes from the session's recipes. */
	recipes: RecipeLines;
	/** The workspace's description and rules, as they are when the step runs. */
	workspace: WorkspaceDetails;
}

export interface PlanQuestionsInput extends PlanStartInput {
	assumed: string[];
	moment: PlanQuestion;
	answer: PlanAnswer;
}

export interface PlanPromptInput extends PlanStartInput {
	assumed: string[];
	questions: PlanQuestion[];
	answers: PlanAnswer[];
}

export function startBody(input: PlanStartInput, model: string, params: readonly string[] = []) {
	return jsonRequest(model, params, {
		...SAMPLING,
		schemaName: 'plan_moment',
		schema: START_SCHEMA,
		messages: [system(startSystem(input.target), input.workspace), ...user(`Story:\n\n${input.story.trim()}${fixed(input.recipes)}`)]
	});
}

export function questionsBody(input: PlanQuestionsInput, model: string, params: readonly string[] = []) {
	return jsonRequest(model, params, {
		...SAMPLING,
		schemaName: 'plan_questions',
		schema: questionsSchema(input.target),
		messages: [
			system(questionsSystem(input.target), input.workspace),
			...user(`Story:\n\n${input.story.trim()}${settled(input.assumed)}${fixed(input.recipes)}\n\nChosen moment: ${answerText(input.moment, input.answer)}`)
		]
	});
}

export function promptBody(input: PlanPromptInput, model: string, params: readonly string[] = []) {
	const qa = input.questions
		.map((q, i) => `Q: ${q.question}\nA: ${answerText(q, input.answers[i] ?? { choice: q.default })}`)
		.join('\n\n');
	return jsonRequest(model, params, {
		...SAMPLING,
		schemaName: 'image_prompt',
		schema: PROMPT_SCHEMA,
		messages: [
			system(promptSystem(input.target), input.workspace),
			...user(`Story:\n\n${input.story.trim()}${settled(input.assumed)}${fixed(input.recipes)}\n\nAnswers about the image:\n\n${qa}`)
		]
	});
}

/** An answer as the model reads it. */
export function answerText(q: PlanQuestion, a: PlanAnswer): string {
	if ('decide' in a) return 'Let AI decide';
	if ('other' in a) return a.other.trim() || 'Let AI decide';
	const o = q.options[a.choice];
	return o ? `${o.label}: ${o.detail}` : 'Let AI decide';
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function options(raw: unknown, keep?: (o: PlanOption) => boolean): PlanOption[] {
	const list = (Array.isArray(raw) ? raw : [])
		.map((o) => ({ label: text((o as PlanOption)?.label), detail: text((o as PlanOption)?.detail) }))
		.filter((o) => o.label !== '' && (!keep || keep(o)));
	return list.slice(0, MAX_OPTIONS);
}

/** A question with at least two usable options, its default kept in range; null when unusable. */
function question(raw: unknown, topic: PlanTopic, keep?: (o: PlanOption) => boolean): PlanQuestion | null {
	const r = (raw ?? {}) as Record<string, unknown>;
	const opts = options(r.options, keep);
	const q = text(r.question);
	if (!q || opts.length < 2) return null;
	const d = Number(r.default);
	return { topic, question: q, options: opts, default: Number.isInteger(d) && d >= 0 && d < opts.length ? d : 0 };
}

/** Checks the first reply. Throws if there is no usable moment question. */
export function parseStart(content: string): PlanStart {
	const raw = extractJson(content) as Record<string, unknown>;
	const moment = question(raw?.moment, 'moment');
	if (!moment) throw new Error('The reply had no usable question about the moment.');
	const assumed = (Array.isArray(raw.assumed) ? raw.assumed : []).map(text).filter(Boolean);
	return { summary: text(raw.summary), assumed, moment };
}

/**
 * Checks the second reply: drops questions on unknown topics or with too few options, keeps only shapes the
 * image model accepts, and puts the rest in broad-to-specific order. Throws if nothing usable is left.
 */
export function parseQuestions(content: string, target: CatalogModel): PlanQuestion[] {
	const raw = extractJson(content) as Record<string, unknown>;
	const ratios = allowed(target, 'aspect_ratio');
	const seen = new Set<string>();
	const out: PlanQuestion[] = [];
	for (const r of Array.isArray(raw?.questions) ? raw.questions : []) {
		const topic = text((r as Record<string, unknown>)?.topic) as PlanTopic;
		if (!(PLAN_TOPICS as readonly string[]).includes(topic) || seen.has(topic)) continue;
		if (topic === 'aspect' && !ratios) continue;
		const q = question(r, topic, topic === 'aspect' ? (o) => ratios!.includes(o.label) : undefined);
		if (!q) continue;
		seen.add(topic);
		out.push(q);
	}
	if (out.length === 0) throw new Error('The reply had no usable questions.');
	const rank = (t: PlanTopic) => (PLAN_TOPICS as readonly string[]).indexOf(t);
	return out.sort((a, b) => rank(a.topic) - rank(b.topic)).slice(0, MAX_QUESTIONS);
}

/** Checks the last reply. Throws if there is no prompt. */
export function parsePrompt(content: string): PlanDraft {
	const raw = extractJson(content) as Record<string, unknown>;
	const prompt = text(raw?.prompt);
	if (!prompt) throw new Error('No prompt in the reply.');
	return { title: text(raw.title).replace(/^["']+|["'.!]+$/g, '').slice(0, 80), prompt };
}

/** The aspect ratio a finished plan chose, or null when the shape was left open or not asked. */
export function chosenAspect(questions: PlanQuestion[], answers: PlanAnswer[]): string | null {
	const i = questions.findIndex((q) => q.topic === 'aspect');
	if (i < 0) return null;
	const q = questions[i];
	const a = answers[i] ?? { choice: q.default };
	if ('choice' in a) return q.options[a.choice]?.label ?? null;
	if ('decide' in a) return q.options[q.default]?.label ?? null;
	return null;
}
