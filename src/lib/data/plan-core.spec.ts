import { describe, expect, it } from 'vitest';
import { answerText } from '#lib/questions.ts';
import { chosenAspect, parsePrompt, parseQuestions, parseStart, promptBody, questionsBody, startBody } from '#lib/data/plan-core.ts';
import type { CatalogModel, PlanQuestion, WorkspaceDetails } from '#lib/types.ts';

const target: CatalogModel = {
	id: 'google/gemini-nano-banana-2.1',
	name: 'Nano Banana 2.1',
	supported_parameters: { aspect_ratio: { type: 'enum', values: ['1:1', '2:3', '16:9'] } }
};
const square: CatalogModel = { id: 'x/square', name: 'Square', supported_parameters: {} };

const moment: PlanQuestion = {
	topic: 'moment',
	question: 'Which moment?',
	options: [
		{ label: 'At the map table', detail: 'She bends over the chart.' },
		{ label: 'Night market', detail: 'She stands among lanterns.' }
	],
	default: 0
};

const NO_RECIPES = { lines: [], notes: [] };
const NO_DETAILS: WorkspaceDetails = { description: '', rules: [] };
const opt = (label: string) => ({ label, detail: `${label} detail` });

describe('request bodies', () => {
	it('send seed and temperature only to models that list them', () => {
		const withAll = startBody({ story: 'A story', target, recipes: NO_RECIPES, workspace: NO_DETAILS }, 'm', ['seed', 'temperature']);
		expect(withAll).toMatchObject({ seed: 7, temperature: 0.3, provider: { require_parameters: true } });
		const without = startBody({ story: 'A story', target, recipes: NO_RECIPES, workspace: NO_DETAILS }, 'm', []);
		expect('seed' in without || 'temperature' in without).toBe(false);
	});

	it('asks about the shape only with the image model ratios, and not at all without them', () => {
		const body = questionsBody({ story: 's', target, assumed: [], moment, answer: { choice: 1 }, recipes: NO_RECIPES, workspace: NO_DETAILS }, 'm');
		expect(body.messages[0].content).toContain('labels must be ratios from: 1:1, 2:3, 16:9');
		expect(body.messages[1].content).toContain('Chosen moment: Night market: She stands among lanterns.');
		const items = body.response_format.json_schema.schema.properties.questions.items;
		expect(items.properties.topic.enum).toContain('aspect');

		const noShape = questionsBody({ story: 's', target: square, assumed: [], moment, answer: { choice: 0 }, recipes: NO_RECIPES, workspace: NO_DETAILS }, 'm');
		expect(noShape.response_format.json_schema.schema.properties.questions.items.properties.topic.enum).not.toContain('aspect');
		expect(noShape.messages[0].content).toContain('Do not ask about the shape.');
	});

	it('gives the prompt step every question with its answer', () => {
		const style: PlanQuestion = { topic: 'style', question: 'Which style?', options: [opt('Oil'), opt('Ink')], default: 1 };
		const body = promptBody(
			{ story: 's', target, assumed: ['She has a white streak.'], questions: [moment, style], answers: [{ other: 'On the roof' }, { decide: true }], recipes: NO_RECIPES, workspace: NO_DETAILS },
			'm'
		);
		const text = body.messages[1].content;
		expect(text).toContain('- She has a white streak.');
		expect(text).toContain('Q: Which moment?\nA: On the roof');
		expect(text).toContain('Q: Which style?\nA: Let AI decide');
	});

	it('tells every step the recipe lines, which nothing it writes may contradict', () => {
		const recipes = {
			lines: [{ aspect: 'subject' as const, detail: 'red hair, scar over the left brow', recipe: 'Mara' }],
			notes: [{ recipe: 'Mara', text: 'Always barefoot.' }]
		};
		const block = [
			'Set by recipes: these lines are sent to the image model with the prompt, and the image must match them. Nothing you write may contradict them.',
			'- Subject (Mara): red hair, scar over the left brow',
			'Mara: Always barefoot.'
		].join('\n');
		const bodies = [
			startBody({ story: 'A story', target, recipes, workspace: NO_DETAILS }, 'm'),
			questionsBody({ story: 's', target, assumed: [], moment, answer: { choice: 1 }, recipes, workspace: NO_DETAILS }, 'm'),
			promptBody({ story: 's', target, assumed: [], questions: [moment], answers: [{ choice: 0 }], recipes, workspace: NO_DETAILS }, 'm')
		];
		for (const body of bodies) expect(body.messages[1].content).toContain(`\n\n${block}`);
		expect(bodies[1].messages[1].content).toContain(`${block}\n\nChosen moment:`);
		expect(bodies[0].messages[0].content).toContain('Leave out anything the recipe lines set');
		expect(startBody({ story: 'A story', target, recipes: { lines: [], notes: [] }, workspace: NO_DETAILS }, 'm').messages[1].content).toBe('Story:\n\nA story');
	});
});

describe('workspace context', () => {
	const details = { description: 'Covers for a fantasy book series.', rules: ['No text on the image'] };
	const steps = (workspace: WorkspaceDetails) => [
		startBody({ story: 'A story', target, recipes: NO_RECIPES, workspace }, 'm'),
		questionsBody({ story: 's', target, assumed: [], moment, answer: { choice: 1 }, recipes: NO_RECIPES, workspace }, 'm'),
		promptBody({ story: 's', target, assumed: [], questions: [moment], answers: [{ choice: 0 }], recipes: NO_RECIPES, workspace }, 'm')
	];

	it("adds the workspace's description and rules after every step's instructions", () => {
		const plain = steps(NO_DETAILS);
		steps(details).forEach((body, i) => {
			expect(body.messages[0].content).toBe(
				[
					plain[i].messages[0].content,
					'',
					'This workspace:',
					"What it is for, in the person's words: Covers for a fantasy book series.",
					'Every image in it is sent with these rules after the prompt, word for word:',
					'- No text on the image',
					'Nothing you write may contradict these rules. Do not repeat them: the image request already has them.'
				].join('\n')
			);
			expect(body.messages[1]).toEqual(plain[i].messages[1]);
		});
	});

	it('leaves every step unchanged when the workspace has neither', () => {
		for (const body of steps({ description: '  ', rules: ['', ' '] })) expect(body.messages[0].content).not.toContain('This workspace');
	});
});

describe('parseStart', () => {
	it('keeps up to four options, clamps the default and drops empty assumptions', () => {
		const content = JSON.stringify({
			summary: ' A portrait. ',
			assumed: ['Black hair', ' ', 'Green coat'],
			moment: { question: 'Which?', options: [opt('A'), opt('B'), opt(''), opt('C'), opt('D'), opt('E')], default: 9 }
		});
		const start = parseStart(content);
		expect(start.summary).toBe('A portrait.');
		expect(start.assumed).toEqual(['Black hair', 'Green coat']);
		expect(start.moment.options.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D']);
		expect(start.moment.default).toBe(0);
	});

	it('throws without a usable moment question', () => {
		expect(() => parseStart(JSON.stringify({ summary: '', assumed: [], moment: { question: 'Q', options: [opt('A')], default: 0 } }))).toThrow();
		expect(() => parseStart('not json')).toThrow();
	});
});

describe('parseQuestions', () => {
	it('drops unknown, repeated and moment topics, keeps legal ratios, and sorts broad to specific', () => {
		const content = JSON.stringify({
			questions: [
				{ topic: 'style', question: 'Style?', options: [opt('Oil'), opt('Ink')], default: 1 },
				{ topic: 'aspect', question: 'Shape?', options: [opt('2:3'), opt('7:5'), opt('16:9')], default: 0 },
				{ topic: 'moment', question: 'Again?', options: [opt('A'), opt('B')], default: 0 },
				{ topic: 'weather', question: 'Rain?', options: [opt('A'), opt('B')], default: 0 },
				{ topic: 'pose', question: 'Pose?', options: [opt('Kneeling'), opt('Standing')], default: 1 },
				{ topic: 'pose', question: 'Pose again?', options: [opt('A'), opt('B')], default: 0 }
			]
		});
		const qs = parseQuestions(content, target);
		expect(qs.map((q) => q.topic)).toEqual(['pose', 'style', 'aspect']);
		expect(qs[2].options.map((o) => o.label)).toEqual(['2:3', '16:9']);
	});

	it('leaves out the shape for a model without ratios, and throws when nothing is usable', () => {
		const content = JSON.stringify({ questions: [{ topic: 'aspect', question: 'Shape?', options: [opt('1:1'), opt('2:3')], default: 0 }] });
		expect(() => parseQuestions(content, square)).toThrow();
	});
});

describe('parsePrompt', () => {
	it('tidies the title and requires a prompt', () => {
		expect(parsePrompt(JSON.stringify({ title: '"Cartographer at her table."', prompt: ' A woman. ' }))).toEqual({ title: 'Cartographer at her table', prompt: 'A woman.' });
		expect(() => parsePrompt(JSON.stringify({ title: 't', prompt: '' }))).toThrow();
	});
});

describe('answers', () => {
	const shape: PlanQuestion = { topic: 'aspect', question: 'Shape?', options: [opt('2:3'), opt('16:9')], default: 1 };

	it('read as the option, your words, or the model choice', () => {
		expect(answerText(moment, { choice: 1 })).toBe('Night market: She stands among lanterns.');
		expect(answerText(moment, { other: '  ' })).toBe('Let AI decide');
		expect(answerText(moment, { decide: true })).toBe('Let AI decide');
	});

	it('set the shape from the chosen option, or the suggested one when left to the model', () => {
		expect(chosenAspect([moment, shape], [{ choice: 0 }, { choice: 0 }])).toBe('2:3');
		expect(chosenAspect([moment, shape], [{ choice: 0 }, { decide: true }])).toBe('16:9');
		expect(chosenAspect([moment, shape], [{ choice: 0 }, { other: 'tall' }])).toBeNull();
		expect(chosenAspect([moment], [{ choice: 0 }])).toBeNull();
	});
});
