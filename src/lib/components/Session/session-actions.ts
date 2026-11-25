/**
 * What a session's controls do: references, pins and settings, Clean up, Send, and the image actions.
 * Each takes the studio and the session's Composer; a task keeps its Composer, so it finishes in that
 * session after you move away.
 */
import { goto } from '$app/navigation';
import * as api from '#lib/data/api.ts';
import { MIME, sniffImage } from '#lib/data/library.ts';
import { randomHex } from '#lib/data/hash.ts';
import { makePreview, isImageFile } from '#lib/client/images.ts';
import { costLabel, plural, shortModel } from '#lib/client/format.ts';
import { routes } from '#lib/client/routes.ts';
import type { Composer } from '#lib/client/composer.svelte.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import { ASPECT_INFO, CLEANUP_CHAIN, PAID_FALLBACK } from '#lib/config.ts';
import { withPaidFallback } from '#lib/client/fallback.ts';
import { orderPins } from '#lib/prompt.ts';
import { resultKey } from '#lib/series.ts';
import { outputBaseName, refLabel } from '#lib/slug.ts';
import { fromCleanup, messageDraft, tickedRefs, uiChoices } from '#lib/session-request.ts';
import type { Aspect, ChatMessage, RefInfo, SessionItem, UnsavedResult } from '#lib/types.ts';

type S = StudioState;

/** Whether a chat model is free, from the loaded list or its id. */
export function isFreeModel(s: S, id: string): boolean {
	return s.chatModels.find((m) => m.id === id)?.free ?? id.endsWith(':free');
}

/** Says the paid model is now answering, and why. */
export function sayPaidSwitch(s: S, c: Composer, why: 'slow' | 'failed', auto: boolean) {
	const name = s.chatModels.find((m) => m.id === PAID_FALLBACK)?.name ?? shortModel(PAID_FALLBACK);
	const reason = why === 'slow' ? 'free models were slow' : 'free models failed';
	c.status = auto ? `Switched to ${name} (paid): ${reason}.` : `Trying ${name} (paid)…`;
}

/** The board's labels by reference id, for naming references in the prompt. */
function boardLabels(c: Composer): Record<string, string> {
	return Object.fromEntries(c.refs.map((r) => [r.id, r.label]));
}

/** The current image and the last cleanup, as fromCleanup needs them. */
function cleanupNotes(s: S, c: Composer) {
	const item = s.currentItem(c);
	return fromCleanup(item ? { key: resultKey(item), settings: item.settings } : null, c.cleaned);
}

// ---------- The estimate ----------

/** The latest estimate request per session, so an older reply that arrives late is ignored. */
const previewRuns = new WeakMap<Composer, number>();

/** Works out the estimate and adjustments for the next message, with a stand-in for the current image's reference. */
export async function refreshPreview(s: S, c: Composer) {
	if (!c.target) return;
	const run = (previewRuns.get(c) ?? 0) + 1;
	previewRuns.set(c, run);
	const item = s.currentItem(c);
	const { draft, refIds } = messageDraft({
		text: c.text.trim() || 'Your message',
		current: item ? { ref: 'current', seq: item.seq } : null,
		refIds: tickedRefs(c.refs, c.refsOff),
		labels: boardLabels(c),
		pins: c.pins,
		...cleanupNotes(s, c)
	});
	let preview: Composer['preview'] = null;
	try {
		preview = await api.preview({ idea: '', draft, ui: uiChoices(c), refIds, cleanupModel: null, model: c.target, workspace: c.workspace });
	} catch {
		// No estimate; sending still works.
	}
	if (previewRuns.get(c) === run) c.preview = preview;
}

const previewTimers = new WeakMap<Composer, ReturnType<typeof setTimeout>>();

/** The estimate follows the text a moment after typing stops (the prompt length doesn't change the price, but settings can). */
export function schedulePreview(s: S, c: Composer) {
	clearTimeout(previewTimers.get(c));
	previewTimers.set(c, setTimeout(() => refreshPreview(s, c), 400));
}

// ---------- References, pins and settings ----------

async function addRef(s: S, c: Composer, info: RefInfo, preview: string, label: string): Promise<boolean> {
	if (c.refs.some((r) => r.id === info.id)) return false;
	c.refs = [...c.refs, { id: info.id, path: info.path, preview, label }];
	if (c.session) await s.persist(c);
	else await s.ensureSession(c);
	return true;
}

/** Runs an upload-style task: the session is busy, and a failure shows as its error. */
async function uploading(c: Composer, task: () => Promise<void>) {
	c.busy = 'upload';
	c.error = '';
	try {
		await task();
	} catch (e) {
		c.fail((e as Error).message);
	} finally {
		c.busy = '';
	}
}

/** The label a pasted image has until a model names it; a rename before then is kept. */
const PASTED_LABEL = 'pasted-image';

/** Asks a free vision model to name a pasted reference, and uses the name if the label is still the placeholder. */
async function nameRefInBackground(s: S, c: Composer, ref: { id: string; preview: string }) {
	const say = (text: string) => {
		if (!c.busy) c.status = text;
	};
	try {
		const res = await api.nameRef(ref);
		if (!res.ok) {
			say(`Couldn't name the pasted image (${res.message}) Use its Rename button to name it.`);
			return;
		}
		if (c.refs.find((r) => r.id === ref.id)?.label !== PASTED_LABEL) return;
		c.refs = c.refs.map((r) => (r.id === ref.id ? { ...r, label: res.value } : r));
		await s.persist(c);
		say(`Named the pasted image ${res.value}.`);
		await refreshPreview(s, c);
	} catch (e) {
		say(`Couldn't name the pasted image: ${(e as Error).message}`);
	}
}

/** Adds image files to the board. Pasted images (`autoName`) are named afterwards by a free vision model. */
export async function addFiles(s: S, c: Composer, files: File[], opts: { autoName?: boolean } = {}) {
	const images = files.filter(isImageFile);
	const skipped = files.length - images.length;
	if (images.length === 0) {
		c.fail('Those files are not PNG, JPEG, WebP or GIF images.');
		return;
	}
	const toName: { id: string; preview: string }[] = [];
	await uploading(c, async () => {
		c.status = `Adding ${plural(images.length, 'image')}…`;
		for (const file of images) {
			const info = await api.addRefFile(file);
			const preview = await makePreview(file);
			const added = await addRef(s, c, info, preview, opts.autoName ? PASTED_LABEL : file.name);
			if (added && opts.autoName) toName.push({ id: info.id, preview });
		}
		const naming = toName.length ? ` Naming ${toName.length === 1 ? 'it' : 'them'}…` : '';
		c.status = `Added ${plural(images.length, 'image')}.${skipped ? ` Skipped ${plural(skipped, 'file')} that were not images.` : ''}${naming}`;
		await refreshPreview(s, c);
	});
	// Naming runs after the upload finishes, so the board is usable while the model looks at the images.
	for (const ref of toName) void nameRefInBackground(s, c, ref);
}

export async function addSource(s: S, c: Composer, name: string) {
	await uploading(c, async () => {
		const info = await api.addSourceRef(c.workspace, name);
		const blob = await api.readImage(info.path);
		await addRef(s, c, info, await makePreview(blob), name);
		c.status = `Added ${name}.`;
		await refreshPreview(s, c);
	});
}

/** Puts one of the session's images on its references board. */
export async function addResultRef(s: S, c: Composer, item: SessionItem) {
	await uploading(c, async () => {
		const info = await api.addOutputRef(c.workspace, item.files[0]);
		const added = await addRef(s, c, info, '', `Image #${item.seq}`);
		c.status = added ? `Added image #${item.seq} to the references.` : `Image #${item.seq} is already in the references.`;
		await refreshPreview(s, c);
	});
}

/** Renames a reference on this session's board; the name is saved in kebab case and named in prompts. */
export async function renameRef(s: S, c: Composer, i: number, name: string) {
	const label = refLabel(name);
	if (!label) throw new Error('Use at least one letter or digit.');
	const id = c.refs[i].id;
	c.refs = c.refs.map((r) => (r.id === id ? { ...r, label } : r));
	await s.persist(c);
	c.status = `Renamed the reference to ${label}.`;
	await refreshPreview(s, c);
}

export async function removeRef(s: S, c: Composer, i: number) {
	const gone = c.refs[i];
	c.refs = c.refs.filter((_, k) => k !== i);
	c.refsOff = c.refsOff.filter((id) => id !== gone.id);
	c.status = `Removed ${gone.label}.`;
	await s.persist(c);
	await refreshPreview(s, c);
}

export async function toggleRef(s: S, c: Composer, id: string) {
	c.refsOff = c.refsOff.includes(id) ? c.refsOff.filter((x) => x !== id) : [...c.refsOff, id];
	await s.persist(c);
	await refreshPreview(s, c);
}

export async function togglePin(s: S, c: Composer, aspect: Aspect) {
	const pinned = c.pins.includes(aspect);
	c.pins = orderPins(pinned ? c.pins.filter((a) => a !== aspect) : [...c.pins, aspect]);
	c.status = `${ASPECT_INFO[aspect].label} ${pinned ? 'unpinned' : 'pinned'}.`;
	await s.persist(c);
	await refreshPreview(s, c);
}

/** Aspect or resolution changed. */
export async function changeSetting(s: S, c: Composer) {
	await s.persist(c);
	await refreshPreview(s, c);
}

/** The image model changed: settings it doesn't offer go back to automatic. */
export async function changeTarget(s: S, c: Composer) {
	const keep = (v: string, values: string[]) => (values.includes(v) ? v : '');
	c.aspect = keep(c.aspect, s.enumValues('aspect_ratio', c.target));
	c.resolution = keep(c.resolution, s.enumValues('resolution', c.target));
	await changeSetting(s, c);
}

export async function setCleanupModel(s: S, c: Composer, id: string, name: string) {
	c.cleanupModel = id;
	await s.persist(c);
	c.status = `Clean up in this session now starts with ${name}.`;
}

export async function setPlanModel(s: S, c: Composer, id: string, name: string) {
	c.planModel = id;
	await s.persist(c);
	c.status = `Plan image in this session now starts with ${name}.`;
}

/** Picks an image to refine (null: back to the latest); the next message changes it. */
export async function setCurrent(s: S, c: Composer, item: SessionItem | null) {
	if (!c.session) return;
	try {
		c.session = await api.updateSession(c.workspace, c.session.id, { currentResult: item ? resultKey(item) : null });
		const now = s.currentItem(c);
		c.status = item ? `Continuing from #${item.seq}. Your next message changes it.` : `Back to the latest image${now ? `, #${now.seq}` : ''}. Your next message changes it.`;
		await s.reloadCards();
		await refreshPreview(s, c);
	} catch (e) {
		c.fail((e as Error).message);
	}
}

// ---------- Send ----------

/** Adds a message to the session file, with any other changes, and keeps the page's copy in step. */
async function record(c: Composer, message: ChatMessage, changes: { currentResult?: string | null; title?: string } = {}) {
	if (!c.session) return;
	c.session = await api.updateSession(c.workspace, c.session.id, { messages: [...c.session.messages, message], ...changes });
}

/** Sends the session's message, or retries its pending one with another model. */
export async function send(s: S, c: Composer, modelId = c.target) {
	if (!modelId) return;
	const retry = c.pending;
	const text = retry ? retry.text : c.text.trim();
	if (!text) return;
	c.busy = 'generate';
	c.startedAt = Date.now();
	c.error = '';
	const item = s.currentItem(c);
	const pending = retry ?? { text, refIds: tickedRefs(c.refs, c.refsOff), pins: item ? [...c.pins] : [], at: new Date().toISOString(), ...cleanupNotes(s, c) };
	c.pending = pending;
	if (!retry) {
		c.text = '';
		c.cleaned = null;
		c.planned = null;
	}
	const name = s.models.find((m) => m.id === modelId)?.name ?? modelId;
	const base = { id: `m_${randomHex(6)}`, at: pending.at, text, refIds: pending.refIds, pins: pending.pins, model: modelId, settings: {}, ...(pending.cleanedBy ? { cleanedBy: pending.cleanedBy } : {}) };
	try {
		await s.ensureSession(c);
		const session = c.session!;
		const currentRef = item ? await api.addOutputRef(c.workspace, item.files[0]) : null;
		const { draft, refIds } = messageDraft({
			text,
			title: session.title || undefined,
			current: currentRef && item ? { ref: currentRef.id, seq: item.seq } : null,
			refIds: pending.refIds,
			labels: boardLabels(c),
			pins: pending.pins,
			keep: pending.keep,
			suggested: pending.suggested
		});
		c.status = `Generating with ${name}. This can take a minute…`;
		const res = await api.generate({
			idea: text,
			draft,
			ui: uiChoices(c),
			refIds,
			cleanupModel: pending.cleanedBy ?? null,
			model: modelId,
			parentId: item ? resultKey(item) : null,
			workspace: c.workspace,
			session: session.id
		});
		const failures = res.attempts.map((a) => `${a.model}: ${a.error}`);
		if (res.kind === 'fallback') {
			c.status = '';
			c.fallback = { options: res.options, failures };
			return;
		}
		c.pending = null;
		if (res.kind === 'done') {
			const r = res.sidecar;
			await record(c, { ...base, model: r.model, settings: r.settings, result: resultKey(r), costUsd: r.costUsd }, { currentResult: null, ...(session.title ? {} : { title: r.title ?? '' }) });
			await s.reloadItems(c);
			if (c.workspace === s.workspace) await s.reloadCards();
			const cost = r.costUsd === null ? 'Cost not reported' : `Cost ${costLabel(r.costUsd)}`;
			const skipped = res.attempts.length ? ` ${plural(res.attempts.length, 'model')} failed first and were skipped.` : '';
			c.status = `Saved image #${c.items.length} from ${shortModel(r.model)}. ${cost}.${skipped}`;
			await refreshPreview(s, c);
		} else if (res.kind === 'unsaved') {
			await record(c, { ...base, error: res.message, costUsd: res.unsaved.meta.costUsd });
			showUnsaved(s, c, res.unsaved, res.message, base.id);
		} else {
			const message = `${res.message}${failures.length ? ` (${failures.join(' | ')})` : ''}`;
			await record(c, { ...base, error: message });
			if (!c.text) c.text = text;
			c.fail(message);
		}
	} catch (e) {
		c.pending = null;
		if (!c.text) c.text = text;
		c.fail((e as Error).message);
	} finally {
		c.busy = '';
		c.startedAt = null;
	}
}

/** Closing the model offer sends nothing; the message goes back in the text box. */
export function closeFallback(c: Composer) {
	c.fallback = null;
	if (c.pending && !c.text) c.text = c.pending.text;
	c.pending = null;
}

export async function pickFallback(s: S, c: Composer, id: string) {
	c.fallback = null;
	c.target = id;
	await s.persist(c);
	await send(s, c, id);
}

// ---------- A paid image that couldn't be saved ----------

function showUnsaved(s: S, c: Composer, result: UnsavedResult, message: string, messageId: string) {
	s.discardUnsaved(c);
	const base = outputBaseName(result.meta.title, result.meta.model, new Date());
	const images = result.images.map((img, i) => {
		const ext = sniffImage(img.bytes) ?? 'png';
		const blob = new Blob([img.bytes as Uint8Array<ArrayBuffer>], { type: MIME[ext] });
		return { url: URL.createObjectURL(blob), name: result.images.length === 1 ? `${base}.${ext}` : `${base}-${i + 1}.${ext}` };
	});
	c.unsaved = { result, message, messageId, images };
	c.fail(message);
}

export async function retrySave(s: S, c: Composer) {
	const unsaved = c.unsaved;
	if (!unsaved) return;
	c.busy = 'generate';
	c.error = '';
	c.status = 'Saving the image again…';
	try {
		const sidecar = await api.saveUnsaved(unsaved.result);
		s.discardUnsaved(c);
		if (c.session) {
			const messages = c.session.messages.map((m) => (m.id === unsaved.messageId ? { ...m, error: undefined, result: resultKey(sidecar) } : m));
			c.session = await api.updateSession(c.workspace, c.session.id, { messages, currentResult: null });
		}
		await s.reloadItems(c);
		if (c.workspace === s.workspace) await s.reloadCards();
		c.status = `Saved ${plural(sidecar.files.length, 'image')} to the library folder.`;
	} catch (e) {
		c.fail(`Still couldn't save it: ${(e as Error).message} You can download it instead.`);
	} finally {
		c.busy = '';
	}
}

// ---------- Clean up ----------

/**
 * Rewrites the message in the text box with the cleanup model; nothing is sent to the image model.
 * With a current image, it is image 1 and the reply is an instruction for what to change in it.
 */
export async function cleanUp(s: S, c: Composer) {
	const text = c.text.trim();
	if (!text || !c.target) return;
	c.busy = 'cleanup';
	c.startedAt = Date.now();
	c.error = '';
	c.status = 'Cleaning up your message…';
	try {
		const item = s.currentItem(c);
		const refs: { id: string; preview: string }[] = [];
		let currentRef: string | null = null;
		if (item) {
			const info = await api.addOutputRef(c.workspace, item.files[0]);
			currentRef = info.id;
			refs.push({ id: info.id, preview: await makePreview(await api.readImage(item.files[0], item.sha256?.[0])) });
		}
		for (const r of c.refs.filter((x) => !c.refsOff.includes(x.id) && x.id !== currentRef)) {
			const preview = r.preview || (await makePreview(await api.readImage(r.path)));
			c.refs = c.refs.map((x) => (x.id === r.id ? { ...x, preview } : x));
			refs.push({ id: r.id, preview });
		}
		const chosen = c.cleanupModel || CLEANUP_CHAIN[0];
		const res = await withPaidFallback(
			c,
			'cleanup',
			isFreeModel(s, chosen),
			(o) =>
				api.cleanup({
					idea: text,
					refs,
					targetModel: c.target,
					cleanupModel: chosen,
					edit: item !== null,
					...(item && currentRef && c.pins.length ? { refine: { ref: currentRef, pins: [...c.pins] } } : {}),
					...o
				}),
			(why, auto) => sayPaidSwitch(s, c, why, auto)
		);
		if (!res.ok) {
			const tried = res.attempts.map((a) => `${a.model}: ${a.error}`).join(' | ');
			c.fail(`${res.message} Your message is unchanged and nothing was paid for.${tried ? ` (${tried})` : ''}`);
			return;
		}
		const d = res.draft;
		// Only use the cleaned text if you haven't typed since pressing Clean up.
		if (c.text.trim() !== text) {
			c.status = 'You changed the message while it was being cleaned up, so the cleanup was not used.';
			return;
		}
		c.cleaned = { original: c.text, model: res.model, keep: d.keep?.items ?? [], suggested: d.suggested, forCurrent: item ? resultKey(item) : null };
		c.text = d.prompt;
		if (d.title && !c.session?.named) {
			if (c.session) {
				c.session = await api.updateSession(c.workspace, c.session.id, { title: d.title, named: true });
				if (c.workspace === s.workspace) await s.reloadCards();
			} else c.newTitle = d.title;
		}
		const who = res.model !== chosen ? `${chosen} didn't answer, so ${res.model} cleaned it up. ` : '';
		const done = res.cached ? 'Cleaned up (same message as before, so the saved result was reused).' : 'Cleaned up. Edit it or Send.';
		const asks = d.questions.length ? ` The model asks: ${d.questions.join(' ')}` : '';
		c.status = `${who}${done}${asks}`;
		await refreshPreview(s, c);
	} catch (e) {
		c.fail((e as Error).message);
	} finally {
		c.busy = '';
		c.startedAt = null;
	}
}

export function undoCleanup(s: S, c: Composer) {
	if (!c.cleaned) return;
	c.text = c.cleaned.original;
	c.cleaned = null;
	c.status = 'Back to your own text.';
	refreshPreview(s, c);
}

// ---------- The session and its images ----------

export async function renameSession(s: S, c: Composer, title: string) {
	if (!c.session) return;
	c.session = await api.renameSession(c.workspace, c.session.id, title);
	await s.reloadCards();
	c.status = `Renamed to ${c.session.title}.`;
}

/** Moves the session and its images to the trash together, forgets its open copy and goes to the Library. */
export async function trashSession(s: S, c: Composer) {
	const session = c.session;
	if (!session) return;
	const { images } = await api.trashSession(session.workspace, session.id);
	s.composers.delete(session.id);
	if (s.cur === c) await goto(routes.library);
	await Promise.all([s.reloadCards(), s.trash.load()]);
	s.say(`Moved "${session.title || 'Untitled session'}" and its ${plural(images, 'image')} to the trash. Restore it from Trash.`);
}

/** Moves one image to the trash; if you had picked it, the latest image becomes current. */
export async function trashImage(s: S, c: Composer, item: SessionItem) {
	if (!c.session) return;
	await api.trashResult(c.workspace, item.id);
	if (c.session.currentResult === resultKey(item)) c.session = await api.updateSession(c.workspace, c.session.id, { currentResult: null });
	await s.reloadItems(c);
	await Promise.all([s.reloadCards(), s.trash.load()]);
	c.status = `Moved image #${item.seq} to the trash.`;
	await refreshPreview(s, c);
}

/** Adds an image to a session's board: the open one's page copy when it is open, else its file; null starts a new session. */
export async function putOnBoard(s: S, files: string[], label: string, target: string | null) {
	const info = await api.addOutputRef(s.workspace, files[0]);
	const ref = { id: info.id, path: info.path, label };
	if (target === null) {
		const c = s.makeComposer(s.workspace);
		c.refs = [{ ...ref, preview: '' }];
		await s.ensureSession(c);
		s.say(`Started a new session with ${label} on its references.`);
		await goto(routes.session(c.key));
		return;
	}
	const open = s.composers.get(target);
	const title = open?.title ?? s.cards.find((x) => x.session.id === target)?.session.title ?? 'that session';
	if (open) {
		if (!open.refs.some((r) => r.id === ref.id)) {
			open.refs = [...open.refs, { ...ref, preview: '' }];
			await s.persist(open);
		}
	} else {
		const session = await api.getSession(s.workspace, target);
		if (!session.references.some((r) => r.id === ref.id)) await api.updateSession(s.workspace, target, { references: [...session.references, ref] });
	}
	await s.reloadCards();
	s.say(`Added ${label} to the references of ${title}.`);
}
