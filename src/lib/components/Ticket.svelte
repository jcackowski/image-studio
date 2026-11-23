<script lang="ts">
	import { formatUsd } from '../client/api';
	import Progress from './Progress.svelte';
	import type { Draft, Preview } from '../types';

	interface Props {
		/** Shown in place of the Send label while a revision or generation runs. */
		progress: { label: string; seconds: number } | null;
		/** Change this number to open "What should change?" (used by Refine). */
		reviseSignal: number;
		draft: Draft;
		/** Cost of the series so far when refining; null otherwise. */
		seriesCost: number | null;
		preview: Preview | null;
		ticketNo: number;
		cleanupModel: string | null;
		busy: boolean;
		maxRefs: number;
		refCount: number;
		/** Set when you edited the prompt; Send uses it word for word. */
		override: string | null;
		sendButton?: HTMLButtonElement;
		onsend: () => void;
		onsaveedit: (text: string | null) => void;
		onrevise: (instructions: string) => void;
	}

	let {
		progress,
		reviseSignal,
		draft,
		seriesCost,
		preview,
		ticketNo,
		cleanupModel,
		busy,
		maxRefs,
		refCount,
		override,
		sendButton = $bindable(),
		onsend,
		onsaveedit,
		onrevise
	}: Props = $props();

	let mode = $state<'view' | 'edit' | 'revise'>('view');
	let editText = $state('');
	let reviseText = $state('');
	let editArea = $state<HTMLTextAreaElement>();
	let reviseArea = $state<HTMLTextAreaElement>();

	const shownPrompt = $derived(override ?? preview?.prompt ?? draft.prompt);
	const dropped = $derived(preview?.droppedRefIds.length ?? 0);

	function startEdit() {
		editText = shownPrompt;
		mode = 'edit';
		queueMicrotask(() => editArea?.focus());
	}

	function startRevise() {
		reviseText = '';
		mode = 'revise';
		queueMicrotask(() => reviseArea?.focus());
	}

	$effect(() => {
		if (reviseSignal > 0) startRevise();
	});

	function saveEdit() {
		onsaveedit(editText.trim() ? editText : null);
		mode = 'view';
	}

	function submitRevise() {
		if (!reviseText.trim()) return;
		onrevise(reviseText);
		mode = 'view';
	}

	function estimateHint(p: Preview): string {
		if (p.estimate) return p.estimate.basis;
		if (p.price.kind === 'per-token') return `${formatUsd(p.price.usdPerToken)} per output token; actual cost shows after it runs`;
		return 'Price not listed';
	}
</script>

<article class="ticket" aria-labelledby="ticket-h">
	<header class="head">
		<h2 id="ticket-h">{draft.title || 'Work ticket'}</h2>
		<span class="mono no">#{String(ticketNo).padStart(4, '0')}</span>
	</header>

	<section class="block" aria-label="Prompt">
		{#if mode === 'edit'}
			<label class="field" for="edit-prompt">
				Edit the prompt <span class="hint">Send uses exactly this text.</span>
				<textarea id="edit-prompt" bind:this={editArea} bind:value={editText} rows="12"></textarea>
			</label>
			<div class="row-actions">
				<button class="btn" type="button" onclick={saveEdit}>Save prompt</button>
				<button class="btn" type="button" onclick={() => (mode = 'view')}>Cancel</button>
			</div>
		{:else}
			<p class="prompt">{shownPrompt}</p>
			{#if override !== null}
				<p class="hint">Edited by you; sent word for word. <button class="link" type="button" onclick={() => onsaveedit(null)}>Undo edit</button></p>
			{/if}
		{/if}
	</section>

	{#if draft.questions.length > 0 && mode !== 'edit'}
		<section class="block questions" aria-labelledby="q-h">
			<h3 id="q-h">The cleanup model asks</h3>
			<ul>
				{#each draft.questions as q, i (i)}<li>{q}</li>{/each}
			</ul>
			<p class="hint">Answer with Revise, or send as is.</p>
		</section>
	{/if}

	<section class="block" aria-label="Request">
		{#if preview}
			<dl class="fields">
				<dt>Model</dt>
				<dd class="mono">{preview.model}</dd>
				<dt>Aspect</dt>
				<dd class="mono">{preview.settings.aspect_ratio ?? 'default'}</dd>
				<dt>Resolution</dt>
				<dd class="mono">{preview.settings.resolution ?? 'default'}</dd>
				<dt>References</dt>
				<dd class="mono">{preview.usedRefIds.length} of {maxRefs}</dd>
				{#if cleanupModel}
					<dt>Cleaned by</dt>
					<dd class="mono">{cleanupModel}</dd>
				{/if}
			</dl>
			{#if preview.adjustments.length > 0 || dropped > 0}
				<ul class="adjusted">
					{#each preview.adjustments as a (a.param)}
						<li>{a.param === 'aspect_ratio' ? 'Aspect' : 'Resolution'} {a.requested}: {a.reason}{a.used ? ` (${a.used})` : ''}.</li>
					{/each}
					{#if dropped > 0}
						<li>{dropped} of your {refCount} references will be left out; this model takes {maxRefs}.</li>
					{/if}
				</ul>
			{/if}
		{:else}
			<p class="hint">Working out the exact request…</p>
		{/if}
	</section>

	<footer class="block foot">
		{#if preview}
			<div class="estimate">
				<span class="hint">Estimate</span>
				<span class="mono amount">{preview.estimate ? formatUsd(preview.estimate.usd) : 'No estimate yet'}</span>
				<span class="hint">{estimateHint(preview)}</span>
				{#if seriesCost !== null}
					<span class="hint">Series total after this</span>
					<span class="mono series">{preview.estimate ? `~${formatUsd(seriesCost + preview.estimate.usd)}` : `${formatUsd(seriesCost)} + this image`}</span>
				{/if}
			</div>
		{/if}

		{#if mode === 'revise'}
			<label class="field" for="revise">
				What should change?
				<textarea id="revise" bind:this={reviseArea} bind:value={reviseText} rows="3"></textarea>
			</label>
			<div class="row-actions">
				<button class="btn primary" type="button" disabled={busy || !reviseText.trim()} onclick={submitRevise}>Revise prompt</button>
				<button class="btn" type="button" onclick={() => (mode = 'view')}>Cancel</button>
			</div>
		{:else if mode === 'view'}
			<button class="btn primary send" type="button" bind:this={sendButton} disabled={busy || !preview} onclick={onsend}>
				{#if progress}<Progress label={progress.label} seconds={progress.seconds} />{:else}Send{/if}
			</button>
			<div class="row-actions">
				<button class="btn" type="button" disabled={busy} onclick={startEdit}>Edit</button>
				<button class="btn" type="button" disabled={busy} onclick={startRevise}>Revise</button>
			</div>
		{/if}
	</footer>
</article>

<style>
	.ticket {
		display: grid;
		background: var(--ticket);
		border: 1px solid var(--grid);
		border-radius: 8px;
		min-width: 0;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--s-3);
		padding: var(--s-4);
		border-bottom: 1px solid var(--grid);
	}
	h2 {
		font-size: var(--step-0);
		font-weight: 600;
	}
	h3 {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.no {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.block {
		display: grid;
		gap: var(--s-3);
		padding: var(--s-4);
		border-bottom: 1px solid var(--grid);
		min-width: 0;
	}
	.foot {
		border-bottom: 0;
	}
	.prompt {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		line-height: 1.6;
	}
	.fields {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--s-2) var(--s-4);
		margin: 0;
		font-size: var(--step--1);
	}
	.fields dt {
		color: var(--text-2);
	}
	.fields dd {
		margin: 0;
		text-align: right;
		overflow-wrap: anywhere;
	}
	.adjusted {
		margin: 0;
		padding-left: 1.1rem;
		color: var(--danger);
		font-size: var(--step--1);
		display: grid;
		gap: var(--s-1);
	}
	.questions ul {
		margin: 0;
		padding-left: 1.1rem;
	}
	.estimate {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0 var(--s-3);
		align-items: baseline;
	}
	.estimate .amount {
		justify-self: end;
		font-size: var(--step-1);
		font-weight: 500;
	}
	.estimate .hint:nth-child(3) {
		grid-column: 1 / -1;
	}
	.estimate .series {
		justify-self: end;
	}
	.send {
		width: 100%;
		min-height: 44px;
		font-size: var(--step-1);
	}
	/* While working, the button stays legible instead of fading like a plain disabled control. */
	.send:disabled:has(:global(.progress)) {
		opacity: 1;
		font-size: var(--step-0);
	}
	.row-actions {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s-2);
	}
	.link {
		min-height: var(--target-min);
		padding: 0;
		font: inherit;
		color: var(--accent);
		background: none;
		border: 0;
		text-decoration: underline;
		cursor: pointer;
	}
</style>
