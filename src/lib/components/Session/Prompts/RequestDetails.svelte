<script lang="ts">
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { formatUsd, priceLabel, shortModel } from '#lib/client/format.ts';
	import { CHEAP_CLEANUP_MODEL, CLEANUP_CHAIN, DEFAULT_CLEANUP_MODEL, PLAN_CHAIN } from '#lib/config.ts';
	import type { CleanupModelInfo, Preview, Shape } from '#lib/types.ts';
	import { RadioGroup } from 'bits-ui';
	import { tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Popup, { openPopup } from '#lib/components/Popup.svelte';
	import { getStudio, isMarking } from '#lib/components/Studio/studio.svelte.ts';
	import { changeNewImage, changeReshape, changeTarget, previewFor, setCleanupModel, setPlanModel } from '#lib/components/Session/session-actions.ts';
	import ModelPicker from './ModelPicker.svelte';
	import ShapeFields from './ShapeFields.svelte';

	/**
	 * Advanced settings for the request: one row with the model, size and estimate, which opens a panel of its own
	 * (above the row; a sheet on phones) with, while there is an image to work on, how the next message changes it
	 * (marked areas, or the whole image for one message); the image and cleanup models; the aspect and resolution (a
	 * new image's, starting at Choose… so Send asks them unless both are chosen here; for a whole-image change, any
	 * it asks for instead of the image's own; none for marked changes); and what it will cost and send. Picking an
	 * image model with no automatic fallback, or one that would change the request, asks first in the panel.
	 */
	interface Props {
		c: Composer;
		maxRefs: number;
		/** Models Clean up can use, free and paid. */
		cleanupOptions: CleanupModelInfo[];
		/** Models Plan image can use, free and paid. */
		planOptions: CleanupModelInfo[];
		/** The panel closed after Whole image was chosen in it, so the text box can take focus. */
		onwholechosen?: () => void;
	}

	let { c, maxRefs, cleanupOptions, planOptions, onwholechosen }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const busy = $derived(studio.isBusy);
	const session = $derived(c.session);
	const aspectValues = $derived(studio.enumValues('aspect_ratio', session.target));
	const resolutionValues = $derived(studio.enumValues('resolution', session.target));
	const cleanupChoice = $derived(studio.cleanupModelOf(c));
	const cleanupInfo = $derived(cleanupOptions.find((m) => m.id === cleanupChoice));
	const cleanupFree = $derived(cleanupInfo ? cleanupInfo.free : cleanupChoice.endsWith(':free'));
	const planChoice = $derived(session.planModel || PLAN_CHAIN[0]);
	const planInfo = $derived(planOptions.find((m) => m.id === planChoice));
	const planFree = $derived(planInfo ? planInfo.free : planChoice.endsWith(':free'));
	const refLabel = (id: string) => [...session.references, ...session.recipes.flatMap((r) => r.references)].find((r) => r.id === id)?.label;

	let open = $state(false);
	/** Whether Whole image was already chosen when the panel opened. */
	let wholeAtOpen = false;
	/** The image the next message works on, or null for a new image. */
	const working = $derived(studio.workingItem(c));

	function toggled(o: boolean) {
		open = o;
		if (o) {
			wholeAtOpen = c.wholeImage;
			return;
		}
		pending = null;
		if (c.wholeImage && !wholeAtOpen) onwholechosen?.();
	}

	/** An image model picked but not yet used: it has no automatic fallback or would change the request. */
	let pending = $state<{ id: string; name: string; offChain: boolean; preview: Preview | null } | null>(null);
	/** Bumped to rebuild the picker, which keeps its own value, so it shows the session's model again. */
	let pickerKey = $state(0);

	async function pickTarget(id: string) {
		if (id === session.target) return;
		const preview = await previewFor(studio, c, id);
		const offChain = !studio.chain.includes(id);
		if (offChain || (preview && (preview.adjustments.length || preview.droppedRefIds.length))) {
			pending = { id, name: studio.models.find((m) => m.id === id)?.name ?? shortModel(id), offChain, preview };
		} else {
			await changeTarget(studio, c, id);
		}
	}

	/** Leaves the confirmation, using the picked model or not, and puts focus back on the picker. */
	async function settlePending(use: boolean) {
		const p = pending;
		pending = null;
		if (p && use) await changeTarget(studio, c, p.id);
		else pickerKey++;
		await tick();
		document.getElementById(`${uid}-model`)?.focus();
	}

	/** What a preview changes in the request, one line each. */
	function adjustedLines(p: Preview): string[] {
		const lines = p.adjustments.map(
			(a) => `${a.param === 'aspect_ratio' ? 'Aspect' : 'Resolution'} ${a.requested}: ${a.reason}${a.used ? ` (${a.used})` : ''}.`
		);
		if (p.droppedRefIds.length) {
			const names = [...new Set(p.droppedRefIds.map((id) => refLabel(id) ?? 'the current image'))];
			lines.push(`Left out, because this model takes ${studio.maxRefs(p.model)}: ${names.join(', ')}.`);
		}
		return lines;
	}

	/** Marked areas, or the whole image for the next message only. */
	function setChange(whole: boolean) {
		c.wholeImage = whole;
	}
	/** Opens the panel to change the image model; `focus` puts the cursor in its search box, which opens a phone's keyboard. */
	export async function openModel(focus: boolean) {
		openPopup(`${uid}-panel`);
		if (!focus) return;
		await tick();
		document.getElementById(`${uid}-model`)?.focus();
	}

	/** The row's anchor name, which places the panel above it. */
	const anchor = `--${uid}-settings`;
	/** What the row shows, so the settings can be read without opening them. */
	const summary = $derived.by(() => {
		const model = studio.models.find((m) => m.id === session.target)?.name ?? (session.target ? shortModel(session.target) : '');
		return [model, shapeLabel].filter(Boolean).join(', ');
	});
	/** A new image's shape was chosen here, so Send won't ask it. */
	const settled = $derived(studio.shapeSettled(c));

	/** A field of a new image's shape chosen here: kept as the session's, and marked chosen; "Choose…" only unmarks it. */
	function chooseNewImage(shape: Partial<Shape>) {
		const field = shape.aspect !== undefined ? 'aspect' : 'resolution';
		const value = shape[field] ?? '';
		c.shapeChosen = { ...c.shapeChosen, [field]: value !== '' };
		if (value) changeNewImage(studio, c, { [field]: value });
	}

	/** The next message is marked changes, which ask for no shape of their own. */
	const marking = $derived(isMarking(c));
	/** The shape the next image comes out at: a new image's, or the working image's with any reshape. */
	const shapeLabel = $derived.by(() => {
		if (!working) return settled ? [session.newImage.aspect, session.newImage.resolution].filter(Boolean).join(', ') : 'shape asked at Send';
		const kept = { aspect: working.settings.aspect_ratio ?? '', resolution: working.settings.resolution ?? '' };
		const out = marking ? kept : { aspect: c.reshape.aspect || kept.aspect, resolution: c.reshape.resolution || kept.resolution };
		return [out.aspect, out.resolution].filter(Boolean).join(', ');
	});

	/** The estimate on the row: the total, with how many images it is for when marked changes send several. */
	const rowCost = $derived.by(() => {
		const e = c.preview?.estimate;
		if (!e) return '';
		return e.images > 1 ? `~${formatUsd(e.usd)} ×${e.images}` : `~${formatUsd(e.usd)}`;
	});

	/** Dollars per million tokens, as OpenRouter lists them per token. */
	function estimateHint(p: Preview): string {
		if (p.estimate && p.estimate.images > 1) return `for ${p.estimate.images} images, one per marked area; ${p.estimate.basis}`;
		if (p.estimate) return p.estimate.basis;
		if (p.price.kind === 'per-token') return `${formatUsd(p.price.usdPerToken)} per output token; actual cost shows after it runs`;
		return 'price not listed';
	}

	function pickCleanupModel(id: string) {
		setCleanupModel(studio, c, id, cleanupOptions.find((m) => m.id === id)?.name ?? id);
	}

	function pickPlanModel(id: string) {
		setPlanModel(studio, c, id, planOptions.find((m) => m.id === id)?.name ?? id);
	}
</script>

<button class="row" type="button" aria-haspopup="dialog" style:anchor-name={anchor} onclick={() => openPopup(`${uid}-panel`)}>
	<span class="row-h"><Icon name="gear" size={14} />Advanced</span>
	<span class="row-settings" title={summary}>{summary}</span>
	<span class="mono row-cost">{rowCost}</span>
	<span class="row-chevron" aria-hidden="true"><Icon name={open ? 'down' : 'up'} size={14} /></span>
</button>
<Popup id="{uid}-panel" label="Advanced" {anchor} ontoggle={toggled}>
	{#if pending}
		<div class="confirm" role="group" aria-labelledby="{uid}-confirm-h">
			<h4 id="{uid}-confirm-h" tabindex="-1" {@attach (el) => el.focus()}>Use {pending.name}?</h4>
			<ul class="adjusted">
				{#if pending.offChain}
					<li>Not one of the usual image models, so it is tried on its own with no automatic fallback.</li>
				{/if}
				{#if pending.preview}
					{#each adjustedLines(pending.preview) as line (line)}<li>{line}</li>{/each}
				{/if}
			</ul>
			<div class="row-actions">
				<button class="btn primary" type="button" disabled={busy} onclick={() => settlePending(true)}>Use this model</button>
				<button class="btn" type="button" onclick={() => settlePending(false)}>Cancel</button>
			</div>
		</div>
	{:else}
		{#if working && session.restyle === null}
			<div class="change">
				<span class="change-h" id="{uid}-change-h">Change #{working.seq}</span>
				<!-- One of two ways to change the image: a segmented control with radio semantics, so one is always chosen. -->
				<RadioGroup.Root
					class="segments"
					orientation="horizontal"
					value={c.wholeImage ? 'whole' : 'marked'}
					onValueChange={(v) => setChange(v === 'whole')}
					disabled={busy}
					aria-labelledby="{uid}-change-h"
					aria-describedby="{uid}-change-hint"
				>
					<RadioGroup.Item class="segment" value="marked">Marked areas</RadioGroup.Item>
					<RadioGroup.Item class="segment" value="whole" disabled={c.marks.length > 0}>Whole image</RadioGroup.Item>
				</RadioGroup.Root>
				<p class="hint" id="{uid}-change-hint">
					{#if c.marks.length}
						Clear the marks to change the whole image.
					{:else if c.wholeImage}
						Redraws the whole picture from your message, for one message. Each redraw loses a little quality.
					{:else}
						Changes only the areas you mark; the rest of the picture stays exactly as it is.
					{/if}
				</p>
			</div>
		{/if}
		<div class="field">
			<label for="{uid}-model">Image model</label>
			{#key pickerKey}
				<ModelPicker
					id="{uid}-model"
					models={studio.models}
					chain={studio.chain}
					value={session.target}
					detail={(m) => {
						const spec = m.supported_parameters.input_references;
						const max = spec?.type === 'range' ? spec.max : 0;
						return max ? `${max} refs` : 'no refs';
					}}
					chainHeading="Usual image models (auto fallback)"
					placeholder="Search 70+ image models"
					listLabel="Show all image models"
					disabled={busy || studio.models.length === 0}
					onchange={pickTarget}
				/>
			{/key}
		</div>
		{#if !working}
			<ShapeFields
				value={{ aspect: c.shapeChosen.aspect ? session.newImage.aspect : '', resolution: c.shapeChosen.resolution ? session.newImage.resolution : '' }}
				aspects={aspectValues}
				resolutions={resolutionValues}
				disabled={busy}
				empty={{ aspect: 'Choose…', resolution: 'Choose…' }}
				onchange={chooseNewImage}
			/>
			{#if !settled}<p class="hint">Choose both here to skip the question at Send.</p>{/if}
		{:else if !marking}
			<ShapeFields
				value={c.reshape}
				aspects={aspectValues}
				resolutions={resolutionValues}
				disabled={busy}
				empty={{ aspect: `Keep ${working.settings.aspect_ratio ?? 'default'}`, resolution: `Keep ${working.settings.resolution ?? 'default'}` }}
				onchange={(shape) => changeReshape(studio, c, shape)}
			/>
		{/if}
		<div class="field">
			<label for="{uid}-cleanup-model">Clean up model</label>
			<ModelPicker
				id="{uid}-cleanup-model"
				models={cleanupOptions}
				chain={[DEFAULT_CLEANUP_MODEL, CHEAP_CLEANUP_MODEL, ...CLEANUP_CHAIN]}
				value={cleanupChoice}
				detail={priceLabel}
				chainHeading="Default, then the free fallbacks"
				placeholder="Search models that read images"
				listLabel="Show all prompt cleanup models"
				disabled={busy}
				onchange={pickCleanupModel}
			/>
			<span class="hint">
				{#if cleanupFree}Free. The free chain takes over if it fails.{:else}Paid: {cleanupInfo ? priceLabel(cleanupInfo) : 'price unknown'}. Each cleanup is logged in Usage; the free chain takes over if it fails.{/if}
			</span>
		</div>
		{#if c.items.length === 0}
			<div class="field">
				<label for="{uid}-plan-model">Plan image model</label>
				<ModelPicker
					id="{uid}-plan-model"
					models={planOptions}
					chain={PLAN_CHAIN}
					value={planChoice}
					detail={priceLabel}
					chainHeading="Free chain (fallback when your choice fails)"
					placeholder="Search models"
					listLabel="Show all image planning models"
					disabled={busy}
					onchange={pickPlanModel}
				/>
				<span class="hint">
					{#if planFree}Free. The free chain takes over if it fails.{:else}Paid: {planInfo ? priceLabel(planInfo) : 'price unknown'}. Each planning call is logged in Usage; the free chain takes over if it fails.{/if}
				</span>
			</div>
		{/if}
		{#if c.preview}
			{@const p = c.preview}
			<dl class="fields">
				<dt>Estimate</dt>
				<dd><span class="mono">{p.estimate ? formatUsd(p.estimate.usd) : 'No estimate yet'}</span> <span class="hint">{estimateHint(p)}</span></dd>
				<dt>Sends</dt>
				<dd class="mono">{p.settings.aspect_ratio ?? 'default'}, {p.settings.resolution ?? 'default'}, {p.usedRefIds.length} of {maxRefs} images</dd>
			</dl>
			{#if p.adjustments.length || p.droppedRefIds.length}
				<ul class="adjusted">
					{#each adjustedLines(p) as line (line)}<li>{line}</li>{/each}
				</ul>
			{/if}
		{:else}
			<p class="hint">The estimate shows once there's a message to send.</p>
		{/if}
	{/if}
</Popup>

<style>
	p {
		margin: 0;
	}
	.field .hint {
		font-weight: 400;
	}
	/* A rule above sets the row apart from the send controls. It opens the panel; the chevron at the end, like the
	   message box's, points the way it opens. */
	.row {
		display: flex;
		align-items: center;
		gap: var(--s-2) var(--s-3);
		width: 100%;
		min-height: 40px;
		margin: 0;
		padding: var(--s-2) 0 0;
		font: 600 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text);
		text-align: left;
		background: none;
		border: 0;
		border-top: 1px solid var(--grid);
		cursor: pointer;
	}
	.row:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.row-h {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		flex: none;
	}
	.row:hover .row-h {
		color: var(--accent);
	}
	/* A zero base width keeps the unwrapped text from widening the rail; it takes the room left and truncates. */
	.row-settings {
		flex: 1 1 0;
		width: 0;
		overflow: hidden;
		font-weight: 400;
		color: var(--text-2);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* At the narrowest widths there is no room left for it; the panel says the same in full. */
	@media (max-width: 24rem) {
		.row-settings {
			display: none;
		}
		.row-cost {
			margin-left: auto;
		}
	}
	.row-cost {
		font-weight: 400;
		color: var(--text-2);
	}
	.row-chevron {
		display: grid;
		place-items: center;
		width: var(--target-min);
		height: var(--target-min);
		color: var(--text-2);
	}
	.change {
		display: grid;
		gap: var(--s-1);
		min-width: 0;
	}
	.change-h {
		font: 600 var(--step--1) / 1.2 var(--font-ui);
	}
	.change .hint {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.fields {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--s-1) var(--s-3);
		margin: 0;
		font-size: var(--step--1);
	}
	.fields dt {
		color: var(--text-2);
	}
	.fields dd {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.adjusted {
		display: grid;
		gap: var(--s-1);
		margin: 0;
		padding-left: var(--s-4);
		font-size: var(--step--1);
		color: var(--text-2);
	}
	/* Asks before an image model that would change the request is used; it takes the panel's place until answered. */
	.confirm {
		display: grid;
		gap: var(--s-3);
	}
	.confirm h4 {
		margin: 0;
		font: 600 var(--step-0) / 1.3 var(--font-ui);
		overflow-wrap: anywhere;
	}
	.confirm .adjusted {
		color: var(--text);
	}
	.row-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
</style>
