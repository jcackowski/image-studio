<script lang="ts">
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { formatUsd, settingsLabel, shortModel } from '#lib/client/format.ts';
	import { CLEANUP_CHAIN, PLAN_CHAIN } from '#lib/config.ts';
	import type { CleanupModelInfo, Preview } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { changeAspect, changeResolution, changeTarget, setCleanupModel, setPlanModel } from '#lib/components/Session/session-actions.ts';
	import ModelPicker from './ModelPicker.svelte';

	/** Models and image size for the request: image and cleanup models, aspect and resolution, and what it will cost and send. */
	interface Props {
		c: Composer;
		maxRefs: number;
		/** Models Clean up can use, free and paid. */
		cleanupOptions: CleanupModelInfo[];
		/** Models Plan image can use, free and paid. */
		planOptions: CleanupModelInfo[];
	}

	let { c, maxRefs, cleanupOptions, planOptions }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const busy = $derived(studio.isBusy);
	const session = $derived(c.session);
	const aspectValues = $derived(studio.enumValues('aspect_ratio', session.target));
	const resolutionValues = $derived(studio.enumValues('resolution', session.target));
	const cleanupChoice = $derived(session.cleanupModel || CLEANUP_CHAIN[0]);
	const cleanupInfo = $derived(cleanupOptions.find((m) => m.id === cleanupChoice));
	const cleanupFree = $derived(cleanupInfo ? cleanupInfo.free : cleanupChoice.endsWith(':free'));
	const planChoice = $derived(session.planModel || PLAN_CHAIN[0]);
	const planInfo = $derived(planOptions.find((m) => m.id === planChoice));
	const planFree = $derived(planInfo ? planInfo.free : planChoice.endsWith(':free'));
	const refLabel = (id: string) => [...session.references, ...session.recipes.flatMap((r) => r.references)].find((r) => r.id === id)?.label;

	let open = $state(false);
	/** What the closed row shows, so the settings can be read without opening it. */
	const summary = $derived.by(() => {
		const model = studio.models.find((m) => m.id === session.target)?.name ?? (session.target ? shortModel(session.target) : '');
		const chosen = [session.aspect, session.resolution].filter(Boolean);
		return [model, ...(chosen.length ? chosen : ['auto settings'])].filter(Boolean).join(', ');
	});

	/** Dollars per million tokens, as OpenRouter lists them per token. */
	function priceLabel(m: CleanupModelInfo): string {
		if (m.free) return 'Free';
		const perM = (usd: number) => `$${+(usd * 1e6).toFixed(2)}`;
		return `${perM(m.pricing.prompt)} in, ${perM(m.pricing.completion)} out per million tokens`;
	}

	function estimateHint(p: Preview): string {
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

<details class="details" bind:open>
	<summary>
		<span class="summary-h"><span class="marker" aria-hidden="true"><Icon name="right" size={14} /></span>Models and image size</span>
		{#if !open}<span class="summary-settings">{summary}</span>{/if}
		<span class="mono summary-cost">{c.preview?.estimate ? `~${formatUsd(c.preview.estimate.usd)}` : ''}</span>
	</summary>
	<div class="details-body">
		<div class="field">
			<label for="{uid}-model">Image model</label>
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
				onchange={(id) => changeTarget(studio, c, id)}
			/>
		</div>
		<div class="pair">
			<label class="field" for="{uid}-aspect">
				Aspect
				<span class="select">
					<select id="{uid}-aspect" value={session.aspect} disabled={busy || aspectValues.length === 0} onchange={(e) => changeAspect(studio, c, e.currentTarget.value)}>
						<option value="">{aspectValues.length ? 'Auto' : 'Not offered'}</option>
						{#each aspectValues as v (v)}<option value={v}>{v}</option>{/each}
					</select>
					<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
				</span>
			</label>
			<label class="field" for="{uid}-resolution">
				Resolution
				<span class="select">
					<select id="{uid}-resolution" value={session.resolution} disabled={busy || resolutionValues.length === 0} onchange={(e) => changeResolution(studio, c, e.currentTarget.value)}>
						<option value="">{resolutionValues.length ? 'Auto' : 'Not offered'}</option>
						{#each resolutionValues as v (v)}<option value={v}>{v}</option>{/each}
					</select>
					<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
				</span>
			</label>
		</div>
		<div class="field">
			<label for="{uid}-cleanup-model">Clean up model</label>
			<ModelPicker
				id="{uid}-cleanup-model"
				models={cleanupOptions}
				chain={CLEANUP_CHAIN}
				value={cleanupChoice}
				detail={priceLabel}
				chainHeading="Free chain (fallback when your choice fails)"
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
		{#if session.target && !studio.chain.includes(session.target)}
			<p class="hint">This model isn't one of the usual image models, so it is tried on its own with no automatic fallback.</p>
		{/if}
		{#if c.preview}
			{@const p = c.preview}
			<dl class="fields">
				<dt>Estimate</dt>
				<dd><span class="mono">{p.estimate ? formatUsd(p.estimate.usd) : 'No estimate yet'}</span> <span class="hint">{estimateHint(p)}</span></dd>
				{#if c.cleaned && (c.cleaned.suggested.aspect_ratio || c.cleaned.suggested.resolution)}
					<dt>Suggested</dt>
					<dd><span class="mono">{settingsLabel(c.cleaned.suggested)}</span> <span class="hint">by the cleanup; your own choice wins</span></dd>
				{/if}
				<dt>Sends</dt>
				<dd class="mono">{p.settings.aspect_ratio ?? 'default'}, {p.settings.resolution ?? 'default'}, {p.usedRefIds.length} of {maxRefs} images</dd>
			</dl>
			{#if p.adjustments.length || p.droppedRefIds.length}
				<ul class="adjusted">
					{#each p.adjustments as a (a.param)}
						<li>{a.param === 'aspect_ratio' ? 'Aspect' : 'Resolution'} {a.requested}: {a.reason}{a.used ? ` (${a.used})` : ''}.</li>
					{/each}
					{#if p.droppedRefIds.length}
						<li>Left out, because this model takes {maxRefs}: {p.droppedRefIds.map((id) => refLabel(id) ?? 'the current image').join(', ')}.</li>
					{/if}
				</ul>
			{/if}
		{:else}
			<p class="hint">The estimate shows once there's a message to send.</p>
		{/if}
	</div>
</details>

<style>
	p {
		margin: 0;
	}
	.field .hint {
		font-weight: 400;
	}
	/* A rule above sets Models and image size apart from the send controls; the row's chevron turns down when it opens. */
	.details {
		padding-top: var(--s-2);
		border-top: 1px solid var(--grid);
	}
	.details summary {
		display: flex;
		gap: var(--s-2) var(--s-3);
		min-height: 32px;
		align-items: center;
		font-size: var(--step--1);
		font-weight: 600;
		list-style: none;
		cursor: pointer;
	}
	.details summary::-webkit-details-marker {
		display: none;
	}
	.details summary:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.summary-h {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		flex: none;
	}
	.marker {
		display: grid;
		place-items: center;
		color: var(--text-2);
		transition: rotate 0.15s ease;
	}
	.details[open] .marker {
		rotate: 90deg;
	}
	@media (prefers-reduced-motion: reduce) {
		.marker {
			transition: none;
		}
	}
	/* A zero base width keeps the unwrapped text from widening the rail; it takes the room left and truncates. */
	.summary-settings {
		flex: 1 1 0;
		width: 0;
		overflow: hidden;
		font-weight: 400;
		color: var(--text-2);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.summary-cost {
		margin-left: auto;
		font-weight: 400;
		color: var(--text-2);
	}
	.details summary:hover .summary-h {
		color: var(--accent);
	}
	.details-body {
		display: grid;
		gap: var(--s-3);
		padding-top: var(--s-2);
	}
	.pair {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: var(--s-3);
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
		margin: 0;
		padding-left: 1.1rem;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	/* Selects draw the same chevron, in the same place, as the Image model picker's trigger. */
	.select {
		position: relative;
		display: block;
	}
	.select select {
		appearance: none;
		padding-right: 2.5rem;
		cursor: pointer;
	}
	.select select:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.chevron {
		position: absolute;
		top: 50%;
		right: 4px;
		translate: 0 -50%;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		color: var(--text-2);
		rotate: 90deg;
		pointer-events: none;
	}
	.select:has(select:disabled) .chevron {
		opacity: 0.5;
	}
</style>
