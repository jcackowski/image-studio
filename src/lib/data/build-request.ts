import { ASPECT_INFO, ROLE_ORDER } from '../config';
import { REF_ROLES } from '../types';
import type { Adjustment, CatalogModel, Draft, KeepItem, ParamSpec, RefRole, UiChoices } from '../types';

export interface ImageRequestBody {
	model: string;
	prompt: string;
	aspect_ratio?: string;
	resolution?: string;
	input_references?: { type: 'image_url'; image_url: { url: string } }[];
	/** Image bytes inline, never a download URL on another host (the page's CSP only allows openrouter.ai). */
	response_format: 'b64_json';
}

export interface BuildInput {
	model: CatalogModel;
	draft: Draft;
	/** References in the order you arranged them. `url` is a data URL or https URL. */
	refs: { id: string; url: string }[];
	ui: UiChoices;
	defaults: UiChoices;
	/** Set when you edited the prompt: it is used word for word. */
	promptOverride?: string;
}

export interface BuildResult {
	body: ImageRequestBody;
	prompt: string;
	settings: Record<string, string>;
	adjustments: Adjustment[];
	usedRefIds: string[];
	droppedRefIds: string[];
}

const PARAMS = ['aspect_ratio', 'resolution'] as const;

const ROLE_LABEL: Record<RefRole, string> = {
	'edit-target': 'the image to edit',
	subject: 'the subject',
	style: 'the style reference',
	composition: 'the composition reference',
	other: 'a reference'
};

export function isLegal(spec: ParamSpec, value: string): boolean {
	if (spec.type === 'enum') return spec.values.some((v) => String(v) === value);
	const n = Number(value);
	return Number.isFinite(n) && n >= spec.min && n <= spec.max;
}

export function maxReferences(model: CatalogModel): number {
	const spec = model.supported_parameters.input_references;
	return spec?.type === 'range' ? spec.max : 0;
}

/**
 * The lines that list what to keep from the refined image, numbered by its place in the request.
 * Google's image docs advise describing preserved details closely; an aspect not yet described points at the image.
 */
export function keepBlock(image: number, items: KeepItem[]): string {
	const lines = items.map((k) => {
		const detail = k.detail.trim().replace(/[.\s]+$/, '');
		return `- ${ASPECT_INFO[k.aspect].label}: ${detail || `as in image ${image}`}`;
	});
	return [
		`From image ${image}, keep these exactly as they are:`,
		...lines,
		'Ensure these remain completely unchanged; everything else follows the description above.'
	].join('\n');
}

export function composePrompt(prompt: string, refs: { id?: string; role: RefRole; note: string }[], keep?: Draft['keep']): string {
	const blocks = [prompt.trim()];
	const image = keep ? refs.findIndex((r) => r.id === keep.ref) + 1 : 0;
	if (keep && image > 0 && keep.items.length > 0) blocks.push(keepBlock(image, keep.items));
	if (refs.length > 0) {
		const lines = refs.map((r, i) => {
			const note = r.note.trim().replace(/[.\s]+$/, '');
			return `Image ${i + 1} is ${ROLE_LABEL[r.role]}${note ? `: ${note}` : ''}.`;
		});
		blocks.push(lines.join('\n'));
	}
	return blocks.join('\n\n');
}

/** Pure and deterministic: the same input always gives a byte-identical body. */
export function buildRequest(input: BuildInput): BuildResult {
	const { model, draft, ui, defaults } = input;
	const adjustments: Adjustment[] = [];
	const settings: Record<string, string> = {};

	for (const name of PARAMS) {
		const levels: { source: string; value: string | undefined }[] = [
			{ source: 'your choice', value: ui[name] },
			{ source: 'suggested', value: draft.suggested?.[name] },
			{ source: 'default', value: defaults[name] }
		];
		const candidates = levels.flatMap((c) => (c.value ? [{ source: c.source, value: c.value }] : []));
		if (candidates.length === 0) continue;

		const spec = model.supported_parameters[name];
		const first = candidates[0];
		if (!spec) {
			if (first.source !== 'default') {
				adjustments.push({ param: name, requested: first.value, used: null, reason: 'not supported by this model' });
			}
			continue;
		}
		const hit = candidates.find((c) => isLegal(spec, c.value));
		if (hit !== first) {
			adjustments.push({
				param: name,
				requested: first.value,
				used: hit ? hit.value : null,
				reason: hit ? `not allowed by this model; using the ${hit.source} value` : 'not allowed by this model'
			});
		}
		if (hit) settings[name] = hit.value;
	}

	const byId = new Map(draft.references.map((r) => [r.id, r]));
	const ordered = input.refs
		.map((r, index) => {
			const d = byId.get(r.id);
			const role: RefRole = d && (REF_ROLES as readonly string[]).includes(d.role) ? d.role : 'other';
			return { ...r, index, role, note: d?.note ?? '' };
		})
		.sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.index - b.index);

	const max = maxReferences(model);
	const kept = ordered.slice(0, max);
	const dropped = ordered.slice(max);

	const prompt = input.promptOverride !== undefined ? input.promptOverride : composePrompt(draft.prompt, kept, draft.keep);

	const body: ImageRequestBody = { model: model.id, prompt, response_format: 'b64_json' };
	if (settings.aspect_ratio) body.aspect_ratio = settings.aspect_ratio;
	if (settings.resolution) body.resolution = settings.resolution;
	if (kept.length > 0) {
		body.input_references = kept.map((r) => ({ type: 'image_url', image_url: { url: r.url } }));
	}

	return {
		body,
		prompt,
		settings,
		adjustments,
		usedRefIds: kept.map((r) => r.id),
		droppedRefIds: dropped.map((r) => r.id)
	};
}
