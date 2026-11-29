import { describe, expect, it } from 'vitest';
import {
	addMark,
	badgeAt,
	extend,
	guideNote,
	marksSummary,
	isTap,
	MAX_MARKS,
	missingNotes,
	moveMark,
	position,
	readyToSend,
	removeMark,
	setNote,
	setOutline,
	tapCircle,
	marksPrompt,
	savedOutline,
	type Mark,
	type Point
} from '#lib/marks.ts';

const square = (x: number, y: number, s = 0.1): Point[] => [
	[x, y],
	[x + s, y],
	[x + s, y + s],
	[x, y + s]
];
const mark = (note: string, at: Point = [0.1, 0.1]): Mark => ({ points: square(...at), note });

describe('drawing an outline', () => {
	it('skips points right next to the last one and keeps points inside the image', () => {
		let pts: Point[] = [];
		pts = extend(pts, [0.5, 0.5]);
		pts = extend(pts, [0.501, 0.5]);
		pts = extend(pts, [0.6, 1.4]);
		expect(pts).toEqual([
			[0.5, 0.5],
			[0.6, 1]
		]);
	});

	it('takes a tiny or short outline as a tap', () => {
		expect(isTap([[0.5, 0.5]])).toBe(true);
		expect(isTap(square(0.5, 0.5, 0.01))).toBe(true);
		expect(isTap(square(0.5, 0.5, 0.1))).toBe(false);
	});

	it('makes a tap circle round on a wide image', () => {
		const pts = tapCircle([0.5, 0.5], 2);
		const xs = pts.map((p) => p[0]);
		const ys = pts.map((p) => p[1]);
		expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.2, 5);
		expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.1, 5);
	});

	it('keeps a tap circle inside the image at an edge', () => {
		for (const p of tapCircle([0, 1], 1)) {
			expect(p[0]).toBeGreaterThanOrEqual(0);
			expect(p[1]).toBeLessThanOrEqual(1);
		}
	});
});

describe('the list of areas', () => {
	it(`adds up to ${MAX_MARKS} areas`, () => {
		let marks: Mark[] = [];
		for (let i = 0; i < MAX_MARKS + 2; i++) marks = addMark(marks, square(0.1, 0.1));
		expect(marks).toHaveLength(MAX_MARKS);
		expect(marks[0].note).toBe('');
	});

	it('renumbers the rest when one is removed', () => {
		const marks = [mark('a'), mark('b'), mark('c')];
		expect(removeMark(marks, 1).map((m) => m.note)).toEqual(['a', 'c']);
	});

	it('sets one note', () => {
		expect(setNote([mark('a'), mark('b')], 1, 'x').map((m) => m.note)).toEqual(['a', 'x']);
	});

	it('redraws one outline, keeping its note and place', () => {
		const marks = setOutline([mark('a'), mark('b')], 0, square(0.5, 0.5));
		expect(marks.map((m) => m.note)).toEqual(['a', 'b']);
		expect(marks[0].points).toEqual(square(0.5, 0.5));
		expect(marks[1].points).toEqual(square(0.1, 0.1));
	});

	it('moves one area', () => {
		const marks = moveMark([mark('a'), mark('b')], 1, 0.25, 0.5);
		expect(marks[0].points).toEqual(square(0.1, 0.1));
		expect(marks[1].points[0][0]).toBeCloseTo(0.35);
		expect(marks[1].points[0][1]).toBeCloseTo(0.6);
		expect(marks[1].note).toBe('b');
	});

	it('stops a moved area at the image edges, keeping its shape', () => {
		const [right] = moveMark([mark('a')], 0, 2, -2);
		expect(right.points[1][0]).toBeCloseTo(1);
		expect(right.points[0][1]).toBeCloseTo(0);
		expect(right.points[1][0] - right.points[0][0]).toBeCloseTo(0.1);
	});

	it('is ready only with an area and a note for each', () => {
		expect(readyToSend([])).toBe(false);
		expect(readyToSend([mark('a'), mark(' ')])).toBe(false);
		expect(missingNotes([mark('a'), mark(' '), mark('')])).toEqual([2, 3]);
		expect(readyToSend([mark('a')])).toBe(true);
	});
});

describe('position', () => {
	it('names where an area is', () => {
		expect(position(square(0.05, 0.05))).toBe('top left');
		expect(position(square(0.45, 0.45))).toBe('centre');
		expect(position(square(0.85, 0.45))).toBe('right');
		expect(position(square(0.45, 0.85))).toBe('bottom');
	});

	it("puts the badge on the outline's highest point", () => {
		expect(badgeAt(square(0.2, 0.3))).toEqual([0.2, 0.3]);
		expect(badgeAt([[0.5, 0.6], [0.4, 0.2], [0.3, 0.5]])).toEqual([0.4, 0.2]);
	});
});

describe('marksPrompt', () => {
	it('lists each change by number and colour, and says how to read the guide', () => {
		const p = marksPrompt([mark('Make the sign read NOODLES'), mark('make the case matte black.')], '', 1, 2);
		expect(p).toBe(
			[
				'Make these changes to image 1, each inside its numbered outline in image 2:',
				'1 (red outline): Make the sign read NOODLES.',
				'2 (blue outline): make the case matte black.',
				'Image 2 is image 1 with numbered coloured outlines that only show where each change goes. The outlines and numbers are not part of the picture: do not draw them. Leave everything outside the outlined areas exactly as it is in image 1.'
			].join('\n')
		);
	});

	it('adds the note for all the areas when there is one', () => {
		const p = marksPrompt([mark('Fix the hand')], '  keep the painterly   style ', 1, 2);
		expect(p.split('\n')[2]).toBe('For all of them: keep the painterly style.');
	});

	it('sums the notes up for the chat, without the instructions to the model', () => {
		expect(marksSummary([mark('Make the sign read NOODLES'), mark('matte black case.')], '')).toBe('1 (red): Make the sign read NOODLES.\n2 (blue): matte black case.');
		expect(marksSummary([mark('Fix the hand')], ' keep the style ')).toBe('1 (red): Fix the hand.\nFor all of them: keep the style.');
	});

	it('describes the guide by the image number', () => {
		expect(guideNote(1)).toContain('image 1 with numbered coloured outlines');
	});
});

describe('savedOutline', () => {
	it('rounds each coordinate to 4 decimals, keeping the shape', () => {
		expect(savedOutline([[0.123456789, 0.987654321], [0, 1], [0.5, 0.33333333]])).toEqual([[0.1235, 0.9877], [0, 1], [0.5, 0.3333]]);
	});
});
