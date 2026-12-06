/**
 * Getting marked changes ready to send, for session-actions.ts: the guide, the crops each marked area goes in (see
 * marked-crops.ts) and the paster that cuts each crop when its turn comes and pastes the answers back (see
 * client/paste-back.ts), the status while they go, and why answers that didn't line up are held.
 */
import * as api from '#lib/data/api.ts';
import { renderGuide } from '#lib/client/marks-guide.ts';
import { markedPaster } from '#lib/client/paste-back.ts';
import type { GenerateInput } from '#lib/data/generate.ts';
import { boxShare, cropsFor, type Crop } from '#lib/marked-crops.ts';
import type { Composer, PendingMessage } from '#lib/client/composer.svelte.ts';
import type { StudioState } from '#lib/components/Studio/studio.svelte.ts';
import { markedText, type NextMessage } from '#lib/session-request.ts';
import { savedOutline, type Mark } from '#lib/marks.ts';
import type { Missed, ModelInfo, ParamSpec } from '#lib/types.ts';

type S = StudioState;

/**
 * The guide for marked changes (the working image with the areas outlined), drawn and saved in refs/ unless an
 * earlier try already did. It is kept on the pending message, through `c.pending` so a retry sees it.
 */
export async function guideFor(s: S, c: Composer, marked: NonNullable<PendingMessage['marked']>): Promise<{ id: string; path: string }> {
	if (marked.guide) return marked.guide;
	const item = s.workingItem(c);
	if (!item) throw new Error('There is no image to mark changes on.');
	c.status = 'Drawing the marked areas…';
	const info = await api.addRefFile(await renderGuide(await api.readImage(item.files[0], item.sha256[0]), marked.marks));
	const guide = { id: info.id, path: info.path };
	if (c.pending?.marked) c.pending.marked.guide = guide;
	return guide;
}

/** An enum parameter's values as text, or null when the model doesn't take it. */
function enumValues(spec: ParamSpec | undefined): string[] | null {
	return spec?.type === 'enum' ? spec.values.map(String) : null;
}

/** The working image's size in pixels, by checksum: read once, for the estimate as marks change. */
const imageSizes = new Map<string, { width: number; height: number }>();

async function sizeOf(sha256: string, image: Blob): Promise<{ width: number; height: number }> {
	let size = imageSizes.get(sha256);
	if (!size) {
		const bitmap = await createImageBitmap(image);
		size = { width: bitmap.width, height: bitmap.height };
		bitmap.close();
		imageSizes.set(sha256, size);
	}
	return size;
}

/** The working image, its size, the marked areas' outlines and the crops they would be sent as to `modelId`. */
async function cropPlan(s: S, c: Composer, marks: readonly Mark[], modelId: string) {
	const item = s.workingItem(c);
	if (!item) throw new Error('There is no image to mark changes on.');
	const base = await api.readImage(item.files[0], item.sha256[0]);
	const { width, height } = await sizeOf(item.sha256[0], base);
	const model: ModelInfo | undefined = s.models.find((m) => m.id === modelId);
	const areas = marks.map((m) => savedOutline(m.points));
	const { crops, chains } = cropsFor(areas, width, height, {
		ratios: enumValues(model?.supported_parameters.aspect_ratio),
		resolutions: enumValues(model?.supported_parameters.resolution)
	});
	return { base, width, height, areas, crops, chains };
}

/** The crops marked changes on the working image would send to `modelId` (see marked-crops.ts). */
export async function cropsOn(s: S, c: Composer, marks: readonly Mark[], modelId: string): Promise<Crop[]> {
	return (await cropPlan(s, c, marks, modelId)).crops;
}

/** What the status says while `count` marked requests go to `name` in `chains` chains (one after another within each). */
export function sendingStatus(count: number, chains: number, name: string): string {
	if (count < 2) return `Generating with ${name}. This can take a minute…`;
	if (chains === count) return `Sending ${count} marked areas to ${name} at once. This can take a minute…`;
	if (chains === 1) return `Sending ${count} marked areas to ${name} one after another, since they're close. This can take a few minutes…`;
	return `Sending ${count} marked areas to ${name}; areas close together go one after another. This can take a few minutes…`;
}

/** A Blob as a data URL, as an image request carries it. */
function dataUrl(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(new Error('Could not read the cut image.'));
		reader.readAsDataURL(blob);
	});
}

/**
 * For marked changes: a crop of the image worked on round each marked area (or areas close enough to share one), each
 * sent with its own guide and prompt, in chains (see marked-crops.ts), and how to cut each crop when its turn comes
 * and paste the answers into the image worked on, so the rest of the picture isn't redrawn (see client/paste-back.ts).
 */
export async function marksFor(s: S, c: Composer, plan: NextMessage, marks: readonly Mark[], note: string, modelId: string): Promise<NonNullable<GenerateInput['marked']>> {
	const { base, width, height, areas, crops, chains } = await cropPlan(s, c, marks, modelId);
	const paster = await markedPaster(base, marks, areas, crops);
	return {
		areas,
		notes: marks.map((m) => m.note),
		note,
		crops: crops.map((crop) => ({ ...crop, share: boxShare(crop.box, width, height), prompt: markedText(plan, crop.areas.map((a) => marks[a]), note) })),
		chains,
		paster: {
			async cut(i) {
				const cut = await paster.cut(i);
				return { image: await dataUrl(cut.image), guide: await dataUrl(cut.guide) };
			},
			paste: (i, answer) => paster.paste(i, answer),
			result: () => paster.result()
		}
	};
}

/** Why answers are held: which areas their images were for, as numbered when sent. */
export function heldReason(missed: Missed, nothingSaved: boolean): string {
	const areas = missed.areas.filter((m) => m.reason.includes('line up')).flatMap((m) => m.areas.map((a) => a + 1));
	const one = missed.held.length === 1;
	const which = `${areas.length > 1 ? 'areas' : 'area'} ${areas.join(' and ')}`;
	const what = one ? `The model's image for ${which} didn't line up with it` : `The model's images for ${which} didn't line up with them`;
	return `${what}, so ${nothingSaved ? 'nothing was saved' : `${one ? "it wasn't" : "they weren't"} pasted`}.`;
}

