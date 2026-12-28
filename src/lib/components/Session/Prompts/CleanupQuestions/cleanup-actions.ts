/**
 * What Clean up does: reads the message, or every marked note together, with the images it goes with, asks about
 * what is unclear, a round at a time, and puts its rewrite in the box. Nothing is sent to the image model, and your
 * words stay as they are until the rewrite replaces them.
 */
import * as api from '#lib/data/api.ts';
import { sha256Hex } from '#lib/data/hash.ts';
import type { Cleaning, CleanupSource, Composer } from '#lib/client/composer.svelte.ts';
import type { CleanupChoice } from '#lib/client/cleanup-choice.ts';
import { withPaidFallback } from '#lib/client/fallback.ts';
import { makePreview } from '#lib/client/images.ts';
import { renderGuide } from '#lib/client/marks-guide.ts';
import { readyToSend } from '#lib/marks.ts';
import { isSuggested } from '#lib/questions.ts';
import * as change from '#lib/session-changes.ts';
import { cleanupInput } from '#lib/session-request.ts';
import type { CleanupReply, CleanupRound, PlanAnswer } from '#lib/types.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import { cropsOn } from '#lib/components/Session/marked-send.ts';
import { isFreeModel, refreshPreview, sayPaidSwitch } from '#lib/components/Session/session-actions.ts';

type S = StudioState;

/** How a Clean up step ended: with questions to answer, with the rewrite in the box, or with neither. */
export type CleanupEnd = 'questions' | 'done' | null;

/** The images, notes and rules one cleanup is about, in the order the image request sends them. */
async function readSource(s: S, c: Composer): Promise<CleanupSource> {
	const marks = c.marks.length ? c.marks : null;
	const target = c.session.target;
	const plan = marks ? s.markedPlan(c, target) : s.nextMessage(c);
	const input = cleanupInput(plan);
	const working = plan.working?.item ?? null;
	const refs: CleanupSource['refs'] = [];
	for (const r of input.refs) {
		if (r.source === 'guide' && marks && working) {
			const guide = await renderGuide(await api.readImage(working.files[0], working.sha256[0]), marks);
			// Named after its outlines, so moving an area doesn't reuse a saved reply.
			refs.push({ id: `marks:${await sha256Hex(JSON.stringify(marks.map((m) => m.points)))}`, preview: await makePreview(guide) });
			continue;
		}
		let preview = r.source === 'board' ? (c.previews[r.id] ?? '') : '';
		if (!preview) preview = await makePreview(await api.readImage(r.path, r.sha256 ?? undefined));
		if (r.source === 'board') c.previews[r.id] = preview;
		refs.push({ id: r.id, preview });
	}
	return {
		text: c.text,
		marks,
		groups: marks ? (await cropsOn(s, c, marks, target)).map((crop) => crop.areas.map((a) => a + 1)) : [],
		refs,
		edit: input.edit,
		recipes: input.recipes,
		target,
		working: working?.uid ?? null
	};
}

/**
 * One call to the cleanup model, with the paid fallback for free ones; null when it was stopped or failed (`fail` says
 * why). `prepare` runs first, inside the same busy state.
 */
async function call(s: S, c: Composer, prepare: () => Promise<CleanupSource>, rounds: CleanupRound[], finish: boolean, fail: (message: string) => void) {
	const stopper = (c.stopper = new AbortController());
	const stopped = 'Clean up stopped. Your message is unchanged.';
	const chosen = s.cleanupModelOf(c);
	const free = isFreeModel(s, chosen);
	c.busy = 'cleanup';
	c.startedAt = Date.now();
	c.error = '';
	c.status = rounds.length ? 'Reading your answers…' : c.marks.length ? 'Reading your marked changes…' : 'Cleaning up your message…';
	try {
		const source = await prepare();
		const res = await withPaidFallback(
			c,
			'cleanup',
			free,
			s.paidFallback.id,
			(o) =>
				api.cleanup({
					idea: source.marks ? '' : source.text.trim(),
					refs: source.refs,
					targetModel: source.target,
					cleanupModel: chosen,
					edit: source.edit,
					marks: source.marks ? { notes: source.marks.map((m) => m.note), groups: source.groups } : undefined,
					rounds,
					finish,
					recipes: source.recipes,
					workspace: c.workspace,
					session: c.session.id,
					...o
				}),
			(why, auto) => sayPaidSwitch(s, c, why, auto),
			stopper.signal
		);
		// Checked before the result, so a reply that arrived as Stop was pressed isn't used either.
		if (stopper.signal.aborted) {
			c.status = stopped;
			return null;
		}
		if (!res.ok) {
			const tried = res.attempts.map((a) => `${a.model}: ${a.error}`).join(' | ');
			fail(`${res.message} Your message is unchanged${free ? ' and nothing was paid for' : ''}.${tried ? ` (${tried})` : ''}`);
			return null;
		}
		// Nothing more to say: the box shows the questions or the rewrite, and a toast would cover them.
		c.status = '';
		return { source, reply: res.reply, model: res.model, costUsd: res.costUsd };
	} catch (e) {
		if (stopper.signal.aborted) c.status = stopped;
		else fail((e as Error).message);
		return null;
	} finally {
		c.busy = '';
		c.startedAt = null;
		c.stopper = null;
	}
}

/** Shows a reply's questions, or puts its rewrite in the box when it has none. */
async function take(s: S, c: Composer, got: { source: CleanupSource; reply: CleanupReply; model: string }, rounds: CleanupRound[], costUsd: number): Promise<CleanupEnd> {
	const { source, reply, model } = got;
	if (reply.questions.length) {
		c.cleaning = { source, rounds, reply, answers: reply.questions.map((q) => ({ choice: q.default })), step: 0, model, costUsd, error: '' };
		return 'questions';
	}
	await use(s, c, source, reply, model, costUsd);
	return 'done';
}

/** Puts a rewrite in the box (or in the marks' notes), kept with your own words so it can be undone. */
async function use(s: S, c: Composer, source: CleanupSource, reply: CleanupReply, model: string, costUsd: number) {
	c.cleaning = null;
	c.cleaned = { original: source.text, marks: source.marks, model, costUsd, shape: '', suggested: reply.suggested, forCurrent: source.working };
	if (source.marks) c.marks = source.marks.map((m, i) => ({ ...m, note: reply.notes[i] }));
	else c.text = reply.prompt;
	if (reply.title && !c.session.named) {
		await s.change(c, (x) => change.suggestTitle(x, reply.title!));
		if (c.saved && c.workspace === s.workspace) await s.reloadCards();
	}
	const shape = await useSuggestedShape(s, c, reply.suggested, source.working !== null);
	if (shape && c.cleaned) c.cleaned.shape = shape;
	await refreshPreview(s, c);
}

/**
 * Puts the shape a cleanup suggested into your choice, for a new image or a whole-image change, so what is shown is
 * what is sent. Returns the shape when that changed it, else empty.
 */
async function useSuggestedShape(s: S, c: Composer, suggested: CleanupReply['suggested'], working: boolean): Promise<string> {
	const now = working ? c.reshape : c.session.newImage;
	const next = { aspect: suggested.aspect_ratio || now.aspect, resolution: suggested.resolution || now.resolution };
	if (next.aspect === now.aspect && next.resolution === now.resolution) return '';
	if (working) c.reshape = next;
	else if (!(await s.change(c, (x) => change.setResolution(change.setAspect(x, next.aspect), next.resolution)))) return '';
	return [next.aspect, next.resolution].filter(Boolean).join(', ');
}

/** Starts Clean up on the message or the marked notes. The first time in a browser it asks about the paid model first. */
export async function cleanUp(s: S, c: Composer): Promise<CleanupEnd> {
	const { text, marks } = c;
	if (!c.session.target || (marks.length ? !readyToSend(marks) : !text.trim())) return null;
	if (s.asksCleanupModel(c)) {
		c.choosingCleanup = true;
		return null;
	}
	const got = await call(s, c, () => readSource(s, c), [], false, (m) => c.fail(m));
	if (!got) return null;
	// Only use it if nothing it was written from has changed since.
	if (c.marks !== marks || (!marks.length && c.text.trim() !== text.trim())) {
		c.status = 'You changed the message while it was being cleaned up, so the cleanup was not used.';
		return null;
	}
	return take(s, c, got, [], got.costUsd);
}

/** The answer to the first-use question, remembered in this browser; then Clean up runs. */
export async function chooseCleanup(s: S, c: Composer, choice: CleanupChoice): Promise<CleanupEnd> {
	s.setCleanupChoice(choice);
	c.choosingCleanup = false;
	return cleanUp(s, c);
}

export function answer(c: Composer, a: PlanAnswer) {
	const q = c.cleaning;
	if (q) c.cleaning = { ...q, answers: q.answers.map((old, i) => (i === q.step ? a : old)) };
}

export function back(c: Composer) {
	const q = c.cleaning;
	if (q && q.step > 0) c.cleaning = { ...q, step: q.step - 1 };
}

const answered = (q: Cleaning): CleanupRound[] => [...q.rounds, { reply: q.reply, answers: q.answers }];

/** The next question; after a round's last one, sends the answers, which brings more questions or the rewrite. */
export async function next(s: S, c: Composer): Promise<CleanupEnd> {
	const q = c.cleaning;
	if (!q) return null;
	if (q.step < q.reply.questions.length - 1) {
		c.cleaning = { ...q, step: q.step + 1 };
		return 'questions';
	}
	return proceed(s, c, q, false);
}

/**
 * Sends the answers so far; `finish` asks for the rewrite with no more questions. A failure shows with the questions,
 * which stay with their answers: a toast would cover the buttons.
 */
async function proceed(s: S, c: Composer, asked: Cleaning, finish: boolean): Promise<CleanupEnd> {
	const q = { ...asked, error: '' };
	c.cleaning = q;
	const rounds = answered(q);
	const got = await call(s, c, async () => q.source, rounds, finish, (error) => {
		c.status = '';
		if (c.cleaning === q) c.cleaning = { ...q, error };
		else c.fail(error);
	});
	if (!got || c.cleaning !== q) return null;
	return take(s, c, got, rounds, q.costUsd + got.costUsd);
}

/**
 * Settles open questions for Send: the last rewrite already holds the suggested answers, so it is used as it is when
 * those are the answers given, and otherwise one more call writes your answers in. False when that failed: the
 * questions and answers are then still there.
 */
export async function settle(s: S, c: Composer): Promise<boolean> {
	const q = c.cleaning;
	if (!q) return true;
	if (q.reply.questions.every((x, i) => isSuggested(x, q.answers[i]))) {
		await use(s, c, q.source, q.reply, q.model, q.costUsd);
		return true;
	}
	return (await proceed(s, c, q, true)) === 'done';
}

/** Leaves the questions, stopping a call that is running; your own words are still in the box. */
export function stopQuestions(c: Composer) {
	c.stop();
	c.cleaning = null;
}

/** Puts your own words back: the text, or the marks as they were when Clean up read them. */
export function undoCleanup(s: S, c: Composer) {
	if (!c.cleaned) return;
	if (c.cleaned.marks) c.marks = c.cleaned.marks;
	else c.text = c.cleaned.original;
	c.cleaned = null;
	c.status = 'Back to your own words.';
	refreshPreview(s, c);
}
