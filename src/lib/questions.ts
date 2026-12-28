import type { PlanAnswer, PlanOption } from '#lib/types.ts';

/** A question with options, as Plan image and Clean up ask them. */
export interface Question {
	question: string;
	options: PlanOption[];
	/** The option the model would pick, preselected. */
	default: number;
}

/** An answer as the model reads it. */
export function answerText(q: Question, a: PlanAnswer): string {
	if ('decide' in a) return 'Let AI decide';
	if ('other' in a) return a.other.trim() || 'Let AI decide';
	const o = q.options[a.choice];
	return o ? `${o.label}: ${o.detail}` : 'Let AI decide';
}

/** Whether an answer is the model's own pick, so its rewrite already holds it. */
export function isSuggested(q: Question, a: PlanAnswer): boolean {
	return 'decide' in a || ('choice' in a ? a.choice === q.default : a.other.trim() === '');
}
