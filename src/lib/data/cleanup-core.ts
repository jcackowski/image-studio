import { sha256Hex } from '#lib/data/hash.ts';
import { CLEANUP_MAX_ROUNDS, CLEANUP_PROMPT_VERSION, CLEANUP_SEED } from '#lib/config.ts';
import type { CatalogModel, CleanupQuestion, CleanupReply, CleanupRound, WorkspaceDetails } from '#lib/types.ts';
import { isLegal, workspaceContext } from '#lib/data/build-request.ts';
import { enumOrAuto, extractJson, jsonRequest } from '#lib/data/chat-body.ts';
import { MARK_COLOURS } from '#lib/marks.ts';
import { answerText } from '#lib/questions.ts';
import { recipeLinesText, type RecipeLines } from '#lib/request-plan.ts';

const MAX_QUESTIONS = 3;
const MAX_OPTIONS = 4;

/** Marked changes as Clean up reads them. */
export interface CleanupMarks {
	/** Each area's note, in number order. */
	notes: string[];
	/** The area numbers that go to the image model in one request, for each request. */
	groups: number[][];
}

export interface CleanupInput {
	/** The message as typed; not used for marked changes. */
	idea: string;
	/** Previews in your order; `url` is a small JPEG data URL. */
	refs: { id: string; url: string }[];
	target: CatalogModel;
	/**
	 * A chat message about an existing image: image 1 is the current image, and the reply is an
	 * instruction for what to change in it rather than a full prompt.
	 */
	edit?: boolean;
	/** Marked changes on image 1, with image 2 its outlined copy: the reply rewrites each area's note. */
	marks?: CleanupMarks;
	/** The recipe lines and notes the image request adds after the prompt. */
	recipes: RecipeLines;
	/** The workspace's description and rules, as they are when the cleanup runs. */
	workspace: WorkspaceDetails;
	/** The questions asked so far, with their answers. */
	rounds?: CleanupRound[];
	/** Ask nothing more: settle what is open and give the finished rewrite. */
	finish?: boolean;
}

/** Whether this call has to settle the request: it was asked to, or the questions have gone on long enough. */
function finishing(input: CleanupInput): boolean {
	return input.finish === true || (input.rounds?.length ?? 0) >= CLEANUP_MAX_ROUNDS - 1;
}

/** The values an image model accepts for an enum setting, or null when it has no such setting. */
export function allowed(target: CatalogModel, name: string): string[] | null {
	const spec = target.supported_parameters[name];
	return spec?.type === 'enum' ? spec.values.map(String) : null;
}

/** How an edit is worded: a long description of everything in view makes the image model redraw things that should stay. */
const SHORT =
	'Keep it short, normally under 60 words: what changes and how it should end up, then one plain sentence naming what must stay exactly as it is. Do not describe what is already there, except to say which thing you mean.';

/** Text for a new image can be a story, or not about an image at all. */
const LONG_TEXTS = [
	'- One image shows one moment. When the text tells a story with several, which one to show is undecided: ask that first, on its own question, with the moments as the options. A long description of a single scene is not a story: do not ask about moments, and keep its details.',
	'- When the text does not describe anything to picture (meeting notes, an email, instructions), say so in the first question and ask what the image should show, with options drawn from the text.'
];

/** What the request is, and what the rewrite has to be, for each kind of message. */
function kindOf(input: CleanupInput): { about: string; rewrite: string[] } {
	if (input.marks) {
		return {
			about:
				'The person has marked areas of an existing image, each with a note saying what to change there. Image 1 is that image. Image 2 is a copy with numbered coloured outlines showing where each note applies; the outlines are not part of the picture. Any further images are references.',
			rewrite: [
				'"notes" holds one rewritten note per marked area, in number order.',
				SHORT,
				'Areas can go to the image model in separate requests, each with only its own notes and a cut-out of the image round it. So each note must make sense alone: repeat what it needs from another note, and say what things are rather than pointing at another area by number.'
			]
		};
	}
	if (input.edit) {
		return {
			about: 'The person wants to change an existing image. Image 1 is that image. Any further images are references.',
			rewrite: [
				'"prompt" is one plain, direct instruction for changing image 1.',
				SHORT
			]
		};
	}
	return {
		about: 'The person wants a new image. Any images attached are references.',
		rewrite: [
			'"prompt" describes the whole image in plain prose, as someone would describe a finished picture.',
			'From a story, describe only the chosen moment. Leave out what happens before or after it, and check each object and garment against the text: include it only if it would be there at that moment. This comes before keeping every detail.'
		]
	};
}

/** The instructions for the model, then what it is told about the workspace when there is anything to tell. */
export function systemPrompt(input: CleanupInput): string {
	const { target } = input;
	const kind = kindOf(input);
	const ar = allowed(target, 'aspect_ratio');
	const res = allowed(target, 'resolution');
	const base = [
		`You help a person get an image request right before it goes to the image model "${target.name}" (${target.id}): you find what is undecided or works against itself, ask about it, and rewrite the request.`,
		'',
		kind.about,
		'',
		'How to read the request:',
		'1. Work out what the person is trying to achieve, beyond their literal words. Put it in "goal", in one sentence.',
		'2. Look closely at the images, and read every note, reference and rule together, as one request.',
		'3. Look for anything that works against something else: one part of the request against another, against a rule, or against what the images show. Check in particular whether something the person asks to keep is what stands in the way of their goal. Then check that everything asked for and everything kept could be true together in one believable picture, with each thing still having the room and support it needs. List each problem in "conflicts". Never settle a conflict silently: ask which side gives way, and suggest the answer that serves the goal.',
		'4. Imagine several careful artists each carrying out the request exactly as written. Wherever their images would look clearly different from each other, something is undecided. Name each such point in "open", in a few words. What a reference is for is undecided too, unless the request or the images make it plain.',
		'',
		'Asking:',
		`- Ask about the conflicts and open points that would change the image most, at most ${MAX_QUESTIONS} at a time, the most important first. Put related points in one question.`,
		'- Ask only what the images, the notes and the earlier answers do not settle. Decide small details yourself. Never ask for confirmation, and never ask the same thing twice.',
		...(input.marks || input.edit ? [] : LONG_TEXTS),
		`- Write each question in terms of this image, with 2 to ${MAX_OPTIONS} options that would look clearly different. An option has a "label" of at most 8 words and a "detail" of one sentence saying what would be seen. "default" is the 0-based index of the one you suggest.`,
		'- The person does not see image numbers. In "question", "options" and "open", never write "image 1", "image 2" and so on: call the image being changed "the image", and a reference "your reference image", adding what it shows when there is more than one.',
		input.marks ? '- "marks" holds the numbers of the areas the question is about.' : '- Leave "marks" empty.',
		'- When what is left is too small to matter, the request is settled: leave "questions" and "open" empty. A request that is already clear is settled at once, and most need no more than one round.',
		'',
		'Rewriting, in every reply:',
		'- Always give the finished rewrite, ready to send now. Use the answers so far, and your suggested options for whatever is still open.',
		...kind.rewrite.map((r) => `- ${r}`),
		'- Keep every concrete detail the person gave, and any wording that must appear in the image exactly as they wrote it. Add nothing they did not ask for, unless the change cannot work without it.',
		'- Say what should be seen, not what went wrong before. For each reference, say by its image number what to copy from it, never by file name.',
		...(input.marks
			? []
			: [
					ar ? `- Suggest aspect_ratio from: ${ar.join(', ')} only if the request implies a shape. Otherwise use "auto".` : '- This model has no aspect_ratio option; use "auto".',
					res ? `- Suggest resolution from: ${res.join(', ')} only if the request asks for a size or level of detail. Otherwise use "auto".` : '- This model has no resolution option; use "auto".',
					'- "title" names what the finished image shows, in 2 to 6 plain words. No quotes, no trailing punctuation.'
				]),
		'- Reply with JSON only, matching the schema.'
	].join('\n');
	const context = workspaceContext(input.workspace);
	return context ? `${base}\n\n${context}` : base;
}

const TEXT = { type: 'string' } as const;
const TEXTS = { type: 'array', items: TEXT } as const;

function object<P extends Record<string, unknown>>(properties: P) {
	return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };
}

/** The reply's shape: the reading of the request first, then the questions, then the rewrite. */
export function responseSchema(input: CleanupInput) {
	const question = object({
		marks: { type: 'array', items: { type: 'integer' } },
		question: TEXT,
		options: { type: 'array', items: object({ label: TEXT, detail: TEXT }) },
		default: { type: 'integer' }
	});
	const reading = { goal: TEXT, conflicts: TEXTS, open: TEXTS, questions: { type: 'array', items: question } };
	if (input.marks) return object({ ...reading, notes: TEXTS });
	return object({
		...reading,
		prompt: TEXT,
		title: TEXT,
		suggested: object({
			aspect_ratio: enumOrAuto(allowed(input.target, 'aspect_ratio')),
			resolution: enumOrAuto(allowed(input.target, 'resolution'))
		})
	});
}

const listed = (numbers: readonly number[]) => numbers.join(' and ');

function userText(input: CleanupInput): string {
	const parts: string[] = [];
	if (input.marks) {
		parts.push(['Marked changes to image 1:', ...input.marks.notes.map((n, i) => `${i + 1} (${MARK_COLOURS[i]} outline): ${n.trim()}`)].join('\n'));
		if (input.marks.groups.length > 1) {
			parts.push(`These go to the image model as ${input.marks.groups.length} separate requests: ${input.marks.groups.map((g) => `area ${listed(g)}`).join('; ')}.`);
		}
	} else {
		parts.push(`${input.edit ? 'Requested change to image 1' : 'Idea'}:\n${input.idea.trim() || '(none given; work from the images)'}`);
	}
	const images = input.refs.length;
	parts.push(images === 0 ? 'There are no images attached.' : images === 1 ? 'Image 1 is attached.' : `Attached, in order: image 1 to image ${images}.`);
	if (input.recipes.lines.length > 0) {
		const aspects = [...new Set(input.recipes.lines.map((l) => l.aspect))];
		parts.push(
			[
				`These aspects are set by recipes: ${aspects.join(', ')}. The image request adds these lines after your prompt, word for word:`,
				...recipeLinesText(input.recipes),
				'- Do not contradict these lines anywhere in the prompt, and do not repeat them: describe only what the idea adds.'
			].join('\n')
		);
	}
	return parts.join('\n\n');
}

const FINISH = 'Ask nothing more. Settle whatever is still open with your own suggestions, leave "questions" and "open" empty, and give the finished rewrite.';

/** A reply as the model gave it, for the conversation: only the fields its schema has. */
function replyText(input: CleanupInput, r: CleanupReply): string {
	const reading = { goal: r.goal, conflicts: r.conflicts, open: r.open, questions: r.questions };
	if (input.marks) return JSON.stringify({ ...reading, notes: r.notes });
	const suggested = { aspect_ratio: r.suggested.aspect_ratio ?? 'auto', resolution: r.suggested.resolution ?? 'auto' };
	return JSON.stringify({ ...reading, prompt: r.prompt, title: r.title ?? '', suggested });
}

type Part = { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } } | { type: 'image_url'; image_url: { url: string } };
type Message = { role: 'system' | 'user' | 'assistant'; content: string | Part[] };

/**
 * The conversation so far: the images and the request, then each round's reply and its answers. The first message is
 * marked for Anthropic's prompt cache, which other providers don't take, so later rounds don't pay for the images again.
 */
function messages(input: CleanupInput, model: string): Message[] {
	const rounds = input.rounds ?? [];
	const last = finishing(input);
	const text = userText(input) + (last && !rounds.length ? `\n\n${FINISH}` : '');
	return [
		{ role: 'system', content: systemPrompt(input) },
		{
			role: 'user',
			content: [
				...input.refs.map((r): Part => ({ type: 'image_url', image_url: { url: r.url } })),
				{ type: 'text', text, ...(model.startsWith('anthropic/') ? { cache_control: { type: 'ephemeral' as const } } : {}) }
			]
		},
		...rounds.flatMap((r, i): Message[] => [
			{ role: 'assistant', content: replyText(input, r.reply) },
			{
				role: 'user',
				content: [
					r.reply.questions.map((q, n) => `Q: ${q.question}\nA: ${answerText(q, r.answers[n] ?? { choice: q.default })}`).join('\n\n'),
					...(last && i === rounds.length - 1 ? [FINISH] : [])
				].join('\n\n')
			}
		])
	];
}

/** The cleanup request for one model; `params` are the request parameters it accepts. */
export function buildCleanupBody(input: CleanupInput, model: string, params: readonly string[] = []) {
	return jsonRequest(model, params, {
		temperature: 0,
		seed: CLEANUP_SEED,
		// Thinking counts too: models that think at length use over 5000.
		maxTokens: 8000,
		schemaName: 'image_request',
		schema: responseSchema(input),
		messages: messages(input, model)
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
		input.marks ?? null,
		input.recipes.lines.length ? input.recipes : null,
		workspaceContext(input.workspace),
		input.rounds ?? [],
		finishing(input)
	]);
	return sha256Hex(material);
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texts = (v: unknown) => list(v).map(text).filter(Boolean);

/** The questions that can be asked: ones with a text and at least two options. */
function parseQuestions(raw: unknown, areas: number): CleanupQuestion[] {
	return list(raw)
		.flatMap((r) => {
			const q = (r ?? {}) as Record<string, unknown>;
			const options = list(q.options)
				.map((o) => ({ label: text((o as Record<string, unknown>)?.label), detail: text((o as Record<string, unknown>)?.detail) }))
				.slice(0, MAX_OPTIONS);
			if (!text(q.question) || options.length < 2 || options.some((o) => !o.label)) return [];
			const marks = [...new Set(list(q.marks).filter((m): m is number => Number.isInteger(m) && (m as number) >= 1 && (m as number) <= areas))];
			const pick = q.default as number;
			return [{ marks, question: text(q.question), options, default: Number.isInteger(pick) && options[pick] ? pick : 0 }];
		})
		.slice(0, MAX_QUESTIONS);
}

/** Validates the model's JSON. Throws if there is no complete rewrite in it. */
export function parseReply(content: string, input: CleanupInput): CleanupReply {
	const raw = extractJson(content) as Record<string, unknown>;
	const prompt = input.marks ? '' : text(raw?.prompt);
	const notes = input.marks ? list(raw?.notes).map(text) : [];
	if (input.marks && (notes.length !== input.marks.notes.length || notes.some((n) => !n))) throw new Error('The reply had no note for some areas.');
	if (!input.marks && !prompt) throw new Error('No prompt in the reply.');

	const suggested: CleanupReply['suggested'] = {};
	const s = (raw.suggested ?? {}) as Record<string, unknown>;
	for (const name of ['aspect_ratio', 'resolution'] as const) {
		const spec = input.target.supported_parameters[name];
		const v = s[name];
		if (!input.marks && spec && typeof v === 'string' && isLegal(spec, v)) suggested[name] = v;
	}

	const questions = finishing(input) ? [] : parseQuestions(raw.questions, input.marks?.notes.length ?? 0);
	const title = input.marks ? '' : text(raw.title).replace(/^["']+|["'.!]+$/g, '').slice(0, 80);
	return {
		goal: text(raw.goal),
		conflicts: texts(raw.conflicts),
		open: questions.length ? texts(raw.open) : [],
		questions,
		prompt,
		notes,
		...(title ? { title } : {}),
		suggested
	};
}
