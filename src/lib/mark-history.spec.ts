import { describe, expect, it } from 'vitest';
import { setNote, type Mark, type Point } from '#lib/marks.ts';
import { emptyHistory, record, redo, stepLabel, undo, type MarkHistory } from '#lib/mark-history.ts';

const pt = (x: number): Point[] => [[x, x]];
const mark = (x: number, note = ''): Mark => ({ points: pt(x), note });

/** Undoes or redoes, failing the test when there is nothing to step. */
function step(fn: typeof undo, h: MarkHistory, marks: Mark[]) {
	const r = fn(h, marks);
	if (!r) throw new Error('nothing to step');
	return r;
}

describe('mark history', () => {
	it('has nothing to undo or redo at first', () => {
		expect(undo(emptyHistory(), [])).toBeNull();
		expect(redo(emptyHistory(), [])).toBeNull();
	});

	it('undoes an add and redoes it with the note typed in between', () => {
		const h = record(emptyHistory(), { kind: 'add', i: 0, mark: mark(0.1) });
		const typed = setNote([mark(0.1)], 0, 'red hat');
		const u = step(undo, h, typed);
		expect(u.marks).toEqual([]);
		const r = step(redo, u.history, u.marks);
		expect(r.marks).toEqual([mark(0.1, 'red hat')]);
	});

	it('puts a deleted area back in its place, with its note', () => {
		const marks = [mark(0.1, 'a'), mark(0.2, 'b'), mark(0.3, 'c')];
		const h = record(emptyHistory(), { kind: 'remove', i: 1, mark: marks[1] });
		const u = step(undo, h, [marks[0], marks[2]]);
		expect(u.marks).toEqual(marks);
		const r = step(redo, u.history, setNote(u.marks, 1, 'b2'));
		expect(r.marks).toEqual([marks[0], marks[2]]);
		// The note typed after the undo comes back on the next undo.
		expect(step(undo, r.history, r.marks).marks[1]).toEqual(mark(0.2, 'b2'));
	});

	it('undoes a move or redraw by its outline only, keeping the note', () => {
		const h = record(emptyHistory(), { kind: 'redraw', i: 0, from: pt(0.1), to: pt(0.5) });
		const u = step(undo, h, [mark(0.5, 'later note')]);
		expect(u.marks).toEqual([mark(0.1, 'later note')]);
		expect(step(redo, u.history, u.marks).marks).toEqual([mark(0.5, 'later note')]);
	});

	it('joins nudges of one area when asked, not of another', () => {
		let h = record(emptyHistory(), { kind: 'move', i: 0, from: pt(0.1), to: pt(0.2) }, true);
		h = record(h, { kind: 'move', i: 0, from: pt(0.2), to: pt(0.3) }, true);
		expect(h.done).toEqual([{ kind: 'move', i: 0, from: pt(0.1), to: pt(0.3) }]);
		h = record(h, { kind: 'move', i: 1, from: pt(0.4), to: pt(0.5) }, true);
		expect(h.done).toHaveLength(2);
		h = record(h, { kind: 'move', i: 1, from: pt(0.5), to: pt(0.6) });
		expect(h.done).toHaveLength(3);
	});

	it('drops what was undone once a new step is done', () => {
		const h = record(emptyHistory(), { kind: 'add', i: 0, mark: mark(0.1) });
		const u = step(undo, h, [mark(0.1)]);
		expect(record(u.history, { kind: 'add', i: 0, mark: mark(0.2) }).undone).toEqual([]);
	});

	it('names steps by area number', () => {
		expect(stepLabel({ kind: 'add', i: 2, mark: mark(0) })).toBe('add area 3');
		expect(stepLabel({ kind: 'remove', i: 0, mark: mark(0) })).toBe('delete area 1');
	});
});
