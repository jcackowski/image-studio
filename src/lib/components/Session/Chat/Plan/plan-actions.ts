/**
 * What Plan image does: reads the story in the message box, asks which moment to show, then the rest of the
 * questions for that moment, and writes a prompt into the box. Nothing is sent to the image model.
 * Each step is one call; the paid fallback applies to each, as for Clean up.
 */
import * as api from '#lib/data/api.ts';
import { chosenAspect } from '#lib/data/plan-core.ts';
import type { ChainResult } from '#lib/data/chat-chain.ts';
import { PLAN_CHAIN } from '#lib/config.ts';
import { withPaidFallback } from '#lib/client/fallback.ts';
import type { Composer, Planning } from '#lib/client/composer.svelte.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import { isFreeModel, refreshPreview, sayPaidSwitch } from '#lib/components/Session/session-actions.ts';
import { recipeLines } from '#lib/request-plan.ts';
import { setAspect, setPlan, suggestTitle } from '#lib/session-changes.ts';
import type { PlanAnswer, PlanQuestion, SessionPlan } from '#lib/types.ts';

/** The recipe lines Keep will send with the next message, so Plan's questions and prompt don't contradict them. */
function planRecipes(s: StudioState, c: Composer) {
	return recipeLines(s.nextMessage(c).keepPlan);
}

type S = StudioState;

/**
 * Runs one plan step with the session's Plan model, the free chain and the paid fallback; null when it failed
 * (the error is shown). `note` says the paid model answered instead, for the step's closing status.
 */
async function step<T>(
	s: S,
	c: Composer,
	what: string,
	call: (o: { chosen: string; workspace: string; session: string; only?: string; signal?: AbortSignal }) => Promise<ChainResult<T>>
): Promise<{ value: T; model: string; note: string } | null> {
	const chosen = c.session.planModel || PLAN_CHAIN[0];
	c.busy = 'plan';
	c.startedAt = Date.now();
	c.error = '';
	c.status = what;
	let note = '';
	try {
		const res = await withPaidFallback(c, 'plan', isFreeModel(s, chosen), s.paidFallback.id, (o) => call({ chosen, workspace: c.workspace, session: c.session.id, ...o }), (why, auto) => {
			sayPaidSwitch(s, c, why, auto);
			if (auto) note = c.status;
		});
		if (res.ok) return { value: res.value, model: res.model, note };
		const tried = res.attempts.map((a) => `${a.model}: ${a.error}`).join(' | ');
		c.fail(`${res.message} Nothing was changed.${tried ? ` (${tried})` : ''}`);
		return null;
	} catch (e) {
		c.fail((e as Error).message);
		return null;
	} finally {
		c.busy = '';
		c.startedAt = null;
	}
}

const momentKey = (p: Planning) => JSON.stringify(p.answers[0]);

/** Step 1: reads the story and asks which moment to show. */
export async function startPlan(s: S, c: Composer) {
	const story = c.text.trim();
	const target = c.session.target;
	if (!story || !target) return;
	const got = await step(s, c, 'Reading your story…', (o) => api.planStart({ story, targetModel: target, recipes: planRecipes(s, c), ...o }));
	if (!got) return;
	const { summary, assumed, moment } = got.value;
	c.planning = { story, model: got.model, summary, assumed, questions: [moment], answers: [{ choice: moment.default }], step: 0, restFor: null };
	c.status = `${got.note} Answer a few questions about the image, or skip the rest at any point.`.trim();
}

export function answer(c: Composer, a: PlanAnswer) {
	const p = c.planning;
	if (!p) return;
	p.answers[p.step] = a;
}

export function removeAssumed(c: Composer, i: number) {
	c.planning?.assumed.splice(i, 1);
}

/** The questions and answers that count: the later ones only if they were written for the chosen moment. */
function current(p: Planning): { questions: PlanQuestion[]; answers: PlanAnswer[] } {
	const fresh = p.restFor === momentKey(p);
	return { questions: fresh ? p.questions : p.questions.slice(0, 1), answers: fresh ? p.answers : p.answers.slice(0, 1) };
}

/** Next question; after the moment, asks for the rest (again, if the moment changed). After the last, writes the prompt. */
export async function next(s: S, c: Composer) {
	const p = c.planning;
	if (!p) return;
	if (p.step === 0 && p.restFor !== momentKey(p)) {
		const got = await step(s, c, 'Writing questions for that moment…', (o) =>
			api.planQuestions({ story: p.story, targetModel: c.session.target, assumed: p.assumed, moment: p.questions[0], answer: p.answers[0], recipes: planRecipes(s, c), ...o })
		);
		if (!got || c.planning !== p) return;
		p.questions = [p.questions[0], ...got.value];
		p.answers = [p.answers[0], ...got.value.map((q) => ({ choice: q.default }))];
		p.restFor = momentKey(p);
		c.status = got.note;
	}
	if (p.step < p.questions.length - 1) p.step += 1;
	else await finish(s, c);
}

export function back(c: Composer) {
	if (c.planning && c.planning.step > 0) c.planning.step -= 1;
}

/** Leaves planning; the story stays in the box. */
export function cancelPlan(c: Composer) {
	c.planning = null;
	c.status = 'Planning stopped. Your story is still in the box.';
}

/** Writes the prompt from the answers so far; questions not reached keep the model's picks. */
export async function finish(s: S, c: Composer) {
	const p = c.planning;
	if (!p) return;
	const { questions, answers } = current(p);
	const got = await step(s, c, 'Writing the prompt…', (o) =>
		api.planPrompt({ story: p.story, targetModel: c.session.target, assumed: p.assumed, questions, answers, recipes: planRecipes(s, c), ...o })
	);
	if (!got || c.planning !== p) return;
	const { title, prompt } = got.value;
	c.planning = null;
	c.cleaned = null;
	c.planned = { original: p.story, model: got.model };
	c.text = prompt;
	const ratio = chosenAspect(questions, answers);
	const shape = ratio && s.enumValues('aspect_ratio', c.session.target).includes(ratio) ? ratio : null;
	const plan: SessionPlan = { story: p.story, model: got.model, summary: p.summary, assumed: [...p.assumed], questions, answers, prompt };
	const renamed = !c.session.named && !!title;
	try {
		const kept = await s.change(c, (x) => suggestTitle(setPlan(shape ? setAspect(x, shape) : x, plan), title));
		if (!kept) throw new Error(c.error);
		await s.ensureSession(c);
		if (renamed && c.workspace === s.workspace) await s.reloadCards();
	} catch (e) {
		c.fail(`The prompt is in the box, but the plan couldn't be saved: ${(e as Error).message}`);
		return;
	}
	c.status = `${got.note} Planned. Check the prompt, edit it if you like, then Send.`.trim();
	await refreshPreview(s, c);
}

/** Puts the story back in the box. */
export function undoPlan(s: S, c: Composer) {
	if (!c.planned) return;
	c.text = c.planned.original;
	c.planned = null;
	c.status = 'Back to your story.';
	refreshPreview(s, c);
}
