import { PLAN_CHAIN } from '#lib/config.ts';
import type { PlanDraft, PlanQuestion, PlanStart } from '#lib/types.ts';
import { runChain, type ChainResult } from '#lib/data/chat-chain.ts';
import {
	parsePrompt,
	parseQuestions,
	parseStart,
	promptBody,
	questionsBody,
	startBody,
	type PlanPromptInput,
	type PlanQuestionsInput,
	type PlanStartInput
} from '#lib/data/plan-core.ts';

/**
 * Which models a plan step tries: `only` alone (the paid fallback), else the chosen model, then the free chain
 * without it. `workspace` is logged with each call.
 */
export interface PlanRun {
	chosen?: string;
	only?: string;
	signal?: AbortSignal;
	workspace?: string | null;
	session?: string | null;
}

export function planChain(chosen?: string): string[] {
	return chosen ? [chosen, ...PLAN_CHAIN.filter((m) => m !== chosen)] : [...PLAN_CHAIN];
}

function models(run: PlanRun): string[] {
	return run.only ? [run.only] : planChain(run.chosen);
}

export function planStart(input: PlanStartInput, run: PlanRun = {}): Promise<ChainResult<PlanStart>> {
	return runChain(models(run), { kind: 'plan', workspace: run.workspace ?? null, session: run.session ?? null, body: (m, p) => startBody(input, m, p), parse: parseStart, signal: run.signal });
}

export function planQuestions(input: PlanQuestionsInput, run: PlanRun = {}): Promise<ChainResult<PlanQuestion[]>> {
	return runChain(models(run), {
		kind: 'plan',
		workspace: run.workspace ?? null, session: run.session ?? null,
		body: (m, p) => questionsBody(input, m, p),
		parse: (content) => parseQuestions(content, input.target),
		signal: run.signal
	});
}

export function planPrompt(input: PlanPromptInput, run: PlanRun = {}): Promise<ChainResult<PlanDraft>> {
	return runChain(models(run), { kind: 'plan', workspace: run.workspace ?? null, session: run.session ?? null, body: (m, p) => promptBody(input, m, p), parse: parsePrompt, signal: run.signal });
}
