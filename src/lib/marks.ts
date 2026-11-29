/*
 * Marked changes: areas marked on the working image, each with a note saying what to change there. The areas are
 * outlines in image space (0 to 1 across and down), numbered by their place in the list; the image model is
 * sent the image and a copy with the outlines drawn on (see client/marks-guide.ts) and the prompt below.
 */

/** A point in the image, 0 to 1 from the left and from the top. */
export type Point = readonly [number, number];

/** A marked area: its outline, closed from the last point back to the first, and what to change in it. */
export interface Mark {
	points: Point[];
	note: string;
}

/** The most areas one message marks. */
export const MAX_MARKS = 5;

/** Each area's colour by number, as the prompt names it; the hex values are the --mark-N tokens in tokens.css. */
export const MARK_COLOURS = ['red', 'blue', 'green', 'orange', 'purple'] as const;

/** A tap adds a circle this big: its radius as a share of the image's shorter side. */
export const TAP_RADIUS = 0.1;

/** Outlines smaller than this across (as a share of the image's width and height) count as a tap. */
const MIN_SPAN = 0.02;

/** Points closer than this to the one before are dropped while drawing. */
const MIN_STEP = 0.004;

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Places kept per coordinate when an outline is saved with a result: a 10,000th of the image, under a pixel at any size the app makes. */
const SAVED_PLACES = 4;

/** An outline as saved with a result: each coordinate rounded to SAVED_PLACES decimals, which keeps records small. */
export function savedOutline(points: readonly Point[]): Point[] {
	const round = (v: number) => Number(v.toFixed(SAVED_PLACES));
	return points.map(([x, y]) => [round(x), round(y)] as Point);
}

/** Adds `p` to an outline being drawn, unless it is right next to the last point. */
export function extend(points: readonly Point[], p: Point): Point[] {
	const q: Point = [clamp(p[0]), clamp(p[1])];
	const last = points[points.length - 1];
	if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < MIN_STEP) return [...points];
	return [...points, q];
}

/** True when an outline is too small to be an area, so it is taken as a tap. */
export function isTap(points: readonly Point[]): boolean {
	if (points.length < 3) return true;
	const xs = points.map((p) => p[0]);
	const ys = points.map((p) => p[1]);
	return Math.max(...xs) - Math.min(...xs) < MIN_SPAN && Math.max(...ys) - Math.min(...ys) < MIN_SPAN;
}

/** A circle around a tapped point, round on an image `aspect` (width / height) wide. */
export function tapCircle(centre: Point, aspect: number, steps = 24): Point[] {
	const rx = aspect >= 1 ? TAP_RADIUS / aspect : TAP_RADIUS;
	const ry = aspect >= 1 ? TAP_RADIUS : TAP_RADIUS * aspect;
	return Array.from({ length: steps }, (_, i) => {
		const a = (i / steps) * 2 * Math.PI;
		return [clamp(centre[0] + rx * Math.cos(a)), clamp(centre[1] + ry * Math.sin(a))] as Point;
	});
}

/** The list with an area added at the end; unchanged once it has MAX_MARKS. */
export function addMark(marks: readonly Mark[], points: Point[]): Mark[] {
	return marks.length >= MAX_MARKS ? [...marks] : [...marks, { points, note: '' }];
}

/** The list without area `i`; the ones after it move up a number. */
export function removeMark(marks: readonly Mark[], i: number): Mark[] {
	return marks.filter((_, j) => j !== i);
}

/** The list with area `i`'s outline replaced (drawn again), keeping its note and number. */
export function setOutline(marks: readonly Mark[], i: number, points: Point[]): Mark[] {
	return marks.map((m, j) => (j === i ? { ...m, points } : m));
}

/** The list with area `i` moved `dx` across and `dy` down, as far as the image's edges allow. */
export function moveMark(marks: readonly Mark[], i: number, dx: number, dy: number): Mark[] {
	return marks.map((m, j) => {
		if (j !== i || !m.points.length) return m;
		const xs = m.points.map((p) => p[0]);
		const ys = m.points.map((p) => p[1]);
		const x = Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), dx));
		const y = Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), dy));
		return { ...m, points: m.points.map(([px, py]) => [px + x, py + y] as Point) };
	});
}

export function setNote(marks: readonly Mark[], i: number, note: string): Mark[] {
	return marks.map((m, j) => (j === i ? { ...m, note } : m));
}

/** The areas' numbers (from 1) that have no note yet. */
export function missingNotes(marks: readonly Mark[]): number[] {
	return marks.flatMap((m, i) => (m.note.trim() ? [] : [i + 1]));
}

/** Words a note can't end on: it was cut off before what they lead to. */
const DANGLING = new Set(
	'a an the of to for with without and or but nor in on at by from into onto over under near like than as so if my your its our their whose which'.split(' ')
);
/** Words that point at something: fine at the end ("fix that"), but not two in a row ("the object that this"). */
const POINTING = new Set('this that these those it them here there'.split(' '));

/**
 * The areas' numbers (from 1) whose note looks cut off: a single word, a last word that leads to something that
 * never came ("…on the"), two pointing words to end ("…that this"), or a stray single letter after other words
 * ("…decorative i"). A hint only; such notes can still be sent.
 */
export function unfinishedNotes(marks: readonly Mark[]): number[] {
	return marks.flatMap((m, i) => {
		const words = m.note
			.toLowerCase()
			.replace(/[.!?,;:…]+\s*$/u, '')
			.split(/\s+/u)
			.filter(Boolean);
		if (!words.length) return [];
		const last = words[words.length - 1];
		const before = words[words.length - 2];
		const cut =
			words.length === 1 ||
			DANGLING.has(last) ||
			(POINTING.has(last) && before !== undefined && POINTING.has(before)) ||
			(last.length === 1 && /\p{L}/u.test(last) && last !== 'a' && words.length > 1);
		return cut ? [i + 1] : [];
	});
}

/** True when the marks can be sent: at least one area, each with a note. */
export function readyToSend(marks: readonly Mark[]): boolean {
	return marks.length > 0 && missingNotes(marks).length === 0;
}

/** Where an area is, in words: "top left", "bottom", "centre" and so on, from the middle of its outline. */
export function position(points: readonly Point[]): string {
	if (!points.length) return 'centre';
	const xs = points.map((p) => p[0]);
	const ys = points.map((p) => p[1]);
	const x = (Math.min(...xs) + Math.max(...xs)) / 2;
	const y = (Math.min(...ys) + Math.max(...ys)) / 2;
	const v = y < 1 / 3 ? 'top' : y > 2 / 3 ? 'bottom' : '';
	const h = x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : '';
	return [v, h].filter(Boolean).join(' ') || 'centre';
}

/** Where an area's number badge goes: on its outline, at the outline's highest point (the first one, on a flat top). */
export function badgeAt(points: readonly Point[]): Point {
	if (!points.length) return [0, 0];
	return points.reduce((top, p) => (p[1] < top[1] ? p : top));
}

function sentence(text: string): string {
	const t = text.trim().replace(/\s+/g, ' ');
	return /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * The message marked changes send: each area's change by number and colour, the note for all of them when there
 * is one, and how to read the outlined copy. `image` and `guide` are their numbers in the request.
 */
export function marksPrompt(marks: readonly Mark[], note: string, image: number, guide: number): string {
	const lines = marks.map((m, i) => `${i + 1} (${MARK_COLOURS[i]} outline): ${sentence(m.note)}`);
	return [
		`Make these changes to image ${image}, each inside its numbered outline in image ${guide}:`,
		...lines,
		...(note.trim() ? [`For all of them: ${sentence(note)}`] : []),
		`Image ${guide} is image ${image} with numbered coloured outlines that only show where each change goes. The outlines and numbers are not part of the picture: do not draw them. Leave everything outside the outlined areas exactly as it is in image ${image}.`
	].join('\n');
}

/** How a message with marked changes reads in the chat: each area's note by number and colour, then the note for all of them. */
export function marksSummary(marks: readonly Mark[], note: string): string {
	return [...marks.map((m, i) => `${i + 1} (${MARK_COLOURS[i]}): ${sentence(m.note)}`), ...(note.trim() ? [`For all of them: ${sentence(note)}`] : [])].join('\n');
}

/** How the prompt describes the outlined copy, in its "Image N is a reference" line. */
export function guideNote(image: number): string {
	return `image ${image} with numbered coloured outlines marking where each change goes; a guide only`;
}
