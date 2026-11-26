import { ASPECT_INFO } from '#lib/config.ts';
import { hasRecipeLines, sendOrder, type KeepLine, type KeepPlan, type RecipeNote } from '#lib/request-plan.ts';
import { REF_ROLES } from '#lib/types.ts';
import type { Adjustment, CatalogModel, Draft, KeepItem, ParamSpec, RefRole, UiChoices, WorkspaceDetails } from '#lib/types.ts';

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
	/** The Keep lines with their sources, used in place of `draft.keep` when given. */
	keep?: KeepPlan;
	/** The workspace's rules, sent after the Keep block. */
	rules: string[];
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

function sentence(text: string): string {
	const t = text.trim().replace(/\s+/g, ' ');
	return /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * The Keep block when at least one line comes from a recipe: every kept aspect in aspect order, each naming its
 * source, then each recipe's notes. Image lines are left out when the image is not sent (`image` is 0).
 */
export function mergedKeepBlock(image: number, lines: KeepLine[], notes: RecipeNote[]): string {
	const out = lines.flatMap((l) => {
		const label = ASPECT_INFO[l.aspect].label;
		const detail = l.detail.trim().replace(/[.\s]+$/, '');
		if (l.from.kind === 'recipe') return [`- ${label} (${l.from.name}): ${detail}`];
		if (image === 0) return [];
		return [detail ? `- ${label} (from image ${image}): ${detail}` : `- ${label}: as in image ${image}`];
	});
	return [
		'Keep these in this image:',
		...out,
		...notes.filter((n) => n.text.trim() !== '').map((n) => `${n.name}: ${sentence(n.text)}`),
		...(subjectFirst(lines, image) ? [SUBJECT_FIRST] : []),
		'Ensure these remain completely unchanged; everything else follows the description above.'
	].join('\n');
}

/** Said when a character comes from a recipe and the palette or style from elsewhere, so a style doesn't recolour the character. */
export const SUBJECT_FIRST =
	"Where these overlap, the Subject lines win: keep each subject's own colours (hair, eyes, skin, clothes) as described; the Colour and Style lines set the rest of the palette and how everything is drawn.";

/** True when a recipe keeps the subject and a different source keeps colour or style. */
function subjectFirst(lines: KeepLine[], image: number): boolean {
	const key = (l: KeepLine) => (l.from.kind === 'recipe' ? l.from.id : 'image');
	const subjects = new Set(lines.filter((l) => l.aspect === 'subject' && l.from.kind === 'recipe').map(key));
	return lines.some((l) => (l.aspect === 'colour' || l.aspect === 'style') && (l.from.kind === 'recipe' || image > 0) && [...subjects].some((s) => s !== key(l)));
}

function keepText(refs: { id?: string }[], keep: NonNullable<Draft['keep']> | KeepPlan): string | null {
	const image = keep.ref === null ? 0 : refs.findIndex((r) => r.id === keep.ref) + 1;
	if ('lines' in keep && hasRecipeLines(keep)) return mergedKeepBlock(image, keep.lines, keep.notes);
	const items = 'lines' in keep ? keep.lines.map((l) => ({ aspect: l.aspect, detail: l.detail })) : keep.items;
	return image > 0 && items.length > 0 ? keepBlock(image, items) : null;
}

/** A workspace's rules, each on one line; empty ones are left out. */
function ruleLines(rules: readonly string[]): string[] {
	return rules.map((r) => r.trim().replace(/\s+/g, ' ')).filter((r) => r !== '');
}

/** The block of a workspace's rules that every image request in it carries, or null when it has none. */
export function rulesBlock(rules: readonly string[]): string | null {
	const lines = ruleLines(rules);
	return lines.length ? ['Rules for every image in this workspace:', ...lines.map((r) => `- ${r}`)].join('\n') : null;
}

/**
 * What a helper model (Clean up, Plan image) is told about the workspace: what it is for, and the rules the
 * image request adds after the prompt. Empty when the workspace has neither.
 */
export function workspaceContext(details: WorkspaceDetails): string {
	const description = details.description.trim();
	const rules = ruleLines(details.rules);
	if (!description && rules.length === 0) return '';
	return [
		'This workspace:',
		...(description ? [`What it is for, in the person's words: ${description}`] : []),
		...(rules.length
			? [
					'Every image in it is sent with these rules after the prompt, word for word:',
					...rules.map((r) => `- ${r}`),
					'Nothing you write may contradict these rules. Do not repeat them: the image request already has them.'
				]
			: [])
	].join('\n');
}

/**
 * The prompt as sent: the description, the Keep block, the workspace's rules, then one line per reference in request order.
 * With only image lines, the Keep block is keepBlock's; with a recipe line, it is mergedKeepBlock's.
 */
export function composePrompt(
	prompt: string,
	refs: { id?: string; role: RefRole; note: string; label?: string }[],
	keep: Draft['keep'] | KeepPlan | undefined,
	rules: readonly string[]
): string {
	const blocks = [prompt.trim()];
	const block = keep ? keepText(refs, keep) : null;
	if (block) blocks.push(block);
	const ruled = rulesBlock(rules);
	if (ruled) blocks.push(ruled);
	if (refs.length > 0) {
		const lines = refs.map((r, i) => {
			const note = r.note.trim().replace(/[.\s]+$/, '');
			return `Image ${i + 1}${r.label ? ` (${r.label})` : ''} is ${ROLE_LABEL[r.role]}${note ? `: ${note}` : ''}.`;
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
	const refs = input.refs.map((r) => {
		const d = byId.get(r.id);
		const role: RefRole = d && (REF_ROLES as readonly string[]).includes(d.role) ? d.role : 'other';
		return { ...r, role, note: d?.note ?? '', label: d?.label };
	});
	const { sent: kept, dropped } = sendOrder(refs, maxReferences(model));

	const prompt = composePrompt(draft.prompt, kept, input.keep ?? draft.keep, input.rules);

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
