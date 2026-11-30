/*
 * Undo and Redo for Mark changes' areas: adding, deleting, moving and redrawing them. Notes aren't steps (the note
 * box has its own undo), and stepping never throws away a note typed since: a step is kept as what it did, not as
 * the list it left, and undoing a move or redraw puts back only the outline.
 */
import { setOutline, type Mark, type Point } from '#lib/marks.ts';

/** One step: an area added at `i`, deleted from `i`, or its outline moved or drawn again. */
export type MarkStep = AreaStep | OutlineStep;
type AreaStep = { kind: 'add' | 'remove'; i: number; mark: Mark };
type OutlineStep = { kind: 'move' | 'redraw'; i: number; from: Point[]; to: Point[] };
const isOutline = (step: MarkStep): step is OutlineStep => step.kind === 'move' || step.kind === 'redraw';

export interface MarkHistory {
	done: MarkStep[];
	undone: MarkStep[];
}

export const emptyHistory = (): MarkHistory => ({ done: [], undone: [] });

/**
 * The history with `step` done after the rest; anything undone is dropped. With `merge`, a move of the same area as
 * the last step joins it, so a run of arrow-key nudges undoes as one.
 */
export function record(h: MarkHistory, step: MarkStep, merge = false): MarkHistory {
	const last = h.done.at(-1);
	if (merge && step.kind === 'move' && last?.kind === 'move' && last.i === step.i) {
		return { done: [...h.done.slice(0, -1), { ...last, to: step.to }], undone: [] };
	}
	return { done: [...h.done, step], undone: [] };
}

const insert = (marks: readonly Mark[], i: number, mark: Mark): Mark[] => [...marks.slice(0, i), mark, ...marks.slice(i)];
const without = (marks: readonly Mark[], i: number): Mark[] => marks.filter((_, j) => j !== i);

/**
 * Does (`forward`) or undoes a step on the list. The step comes back with the area as it is now when the area goes,
 * so its note returns with it.
 */
function apply(marks: readonly Mark[], step: MarkStep, forward: boolean): { marks: Mark[]; step: MarkStep } {
	if (isOutline(step)) return { marks: setOutline(marks, step.i, forward ? step.to : step.from), step };
	if ((step.kind === 'add' && forward) || (step.kind === 'remove' && !forward)) return { marks: insert(marks, step.i, step.mark), step };
	return { marks: without(marks, step.i), step: { ...step, mark: marks[step.i] ?? step.mark } };
}

/** Undoes the last step, or null when there is none. */
export function undo(h: MarkHistory, marks: readonly Mark[]): { history: MarkHistory; marks: Mark[] } | null {
	const last = h.done.at(-1);
	if (!last) return null;
	const r = apply(marks, last, false);
	return { history: { done: h.done.slice(0, -1), undone: [...h.undone, r.step] }, marks: r.marks };
}

/** Does the last undone step again, or null when there is none. */
export function redo(h: MarkHistory, marks: readonly Mark[]): { history: MarkHistory; marks: Mark[] } | null {
	const last = h.undone.at(-1);
	if (!last) return null;
	const r = apply(marks, last, true);
	return { history: { done: [...h.done, r.step], undone: h.undone.slice(0, -1) }, marks: r.marks };
}

/** A step in words, for the Undo and Redo buttons: "add area 3". */
export function stepLabel(step: MarkStep): string {
	const verb = { add: 'add', remove: 'delete', move: 'move', redraw: 'redraw' }[step.kind];
	return `${verb} area ${step.i + 1}`;
}
