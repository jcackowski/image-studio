<script lang="ts">
	import { formatUsd } from '../client/api';
	import type { Draft, Preview } from '../types';

	interface Props {
		draft: Draft;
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
		draft,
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

	function saveEdit() {
		onsaveedit(editText.trim() ? editText : null);
		mode = 'view';
	}

	function submitRevise() {
		if (!reviseText.trim()) return;
		onrevise(reviseText);
		mode = 'view';
	}

	function estimateText(p: Preview): string {
		if (p.estimate) return formatUsd(p.estimate.usd);
		return 'No estimate yet';
	}

	function estimateHint(p: Preview): string {
		if (p.estimate) return p.estimate.basis;
		if (p.price.kind === 'per-token') return `priced at ${formatUsd(p.price.usdPerToken)} per output token; the real cost shows after it runs`;
		return 'price not listed';
	}
</script>

<article class="ticket" aria-labelledby="ticket-h">
	<div class="ticket-head">
		<h2 id="ticket-h">Work ticket</h2>
		<span class="ticket-no">No. {String(ticketNo).padStart(4, '0')}</span>
	</div>

	{#if mode === 'edit'}
		<label class="field" for="edit-prompt">
			Edit the prompt <span class="hint">Send will use exactly this text.</span>
			<textarea id="edit-prompt" class="typed-input" bind:this={editArea} bind:value={editText} rows="10"></textarea>
		</label>
		<div class="ticket-actions">
			<button class="quiet" type="button" onclick={saveEdit}>Save prompt</button>
			<button class="quiet" type="button" onclick={() => (mode = 'view')}>Cancel</button>
		</div>
	{:else}
		<p class="typed">{shownPrompt}</p>
		{#if override !== null}
			<p class="note">You edited this prompt. Send uses it word for word. <button class="link" type="button" onclick={() => onsaveedit(null)}>Undo edit</button></p>
		{/if}
	{/if}

	{#if draft.questions.length > 0 && mode !== 'edit'}
		<div class="questions">
			<h3>The cleanup model asks</h3>
			<ul>
				{#each draft.questions as q, i (i)}<li>{q}</li>{/each}
			</ul>
			<p class="note">Answer with Revise, or Send as is.</p>
		</div>
	{/if}

	{#if preview}
		<dl class="fields">
			<dt>Model</dt>
			<dd>{preview.modelName}</dd>
			<dt>Aspect</dt>
			<dd>{preview.settings.aspect_ratio ?? 'Model default'}</dd>
			<dt>Resolution</dt>
			<dd>{preview.settings.resolution ?? 'Model default'}</dd>
			<dt>References</dt>
			<dd>{preview.usedRefIds.length} of {maxRefs}</dd>
			<dt>Estimate</dt>
			<dd>{estimateText(preview)} <span class="hint-t">{estimateHint(preview)}</span></dd>
			{#if cleanupModel}
				<dt>Cleaned by</dt>
				<dd class="small">{cleanupModel}</dd>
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
		<p class="note">Working out the exact request…</p>
	{/if}

	{#if mode === 'revise'}
		<label class="field" for="revise">
			What should change?
			<textarea id="revise" bind:this={reviseArea} bind:value={reviseText} rows="3"></textarea>
		</label>
		<div class="ticket-actions">
			<button class="quiet" type="button" disabled={busy || !reviseText.trim()} onclick={submitRevise}>Revise prompt</button>
			<button class="quiet" type="button" onclick={() => (mode = 'view')}>Cancel</button>
		</div>
	{:else if mode === 'view'}
		<div class="ticket-actions">
			<button class="send" type="button" bind:this={sendButton} disabled={busy || !preview} onclick={onsend}>Send</button>
			<button class="quiet" type="button" disabled={busy} onclick={startEdit}>Edit</button>
			<button class="quiet" type="button" disabled={busy} onclick={startRevise}>Revise</button>
		</div>
	{/if}
</article>

<style>
	.ticket {
		background: var(--ticket);
		color: var(--ticket-ink);
		padding: var(--s-6) var(--s-5) var(--s-5);
		display: grid;
		gap: var(--s-4);
		background-image: radial-gradient(circle at 8px 0, var(--table) 5px, transparent 5.5px);
		background-size: 16px 10px;
		background-repeat: repeat-x;
		box-shadow: var(--shadow-mount);
		min-width: 0;
	}
	.ticket-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--s-3);
		flex-wrap: wrap;
		border-bottom: 2px solid var(--ticket-rule);
		padding-bottom: var(--s-2);
	}
	h2 {
		font-family: var(--font-ticket);
		font-size: var(--step-2);
	}
	h3 {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.ticket-no {
		font-family: var(--font-ticket);
		font-variant-numeric: tabular-nums;
	}
	.typed {
		font-family: var(--font-ticket);
		font-size: 1.0625rem;
		line-height: var(--leading-ticket);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.typed-input {
		font-family: var(--font-ticket);
		line-height: var(--leading-ticket);
		background: var(--ticket);
		color: var(--ticket-ink);
		border-color: var(--ticket-rule);
	}
	textarea {
		background: var(--ticket);
		color: var(--ticket-ink);
		border-color: var(--ticket-rule);
	}
	.field .hint {
		color: var(--ticket-ink);
	}
	.note,
	.hint-t {
		font-size: var(--step--1);
	}
	.fields {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		margin: 0;
		border-top: 1px solid var(--ticket-rule);
	}
	.fields dt,
	.fields dd {
		margin: 0;
		padding: var(--s-2) 0;
		border-bottom: 1px solid var(--ticket-rule);
	}
	.fields dt {
		padding-right: var(--s-4);
		font-weight: 600;
		font-size: var(--step--1);
		align-self: center;
	}
	.fields dd {
		font-family: var(--font-ticket);
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.hint-t {
		font-family: var(--font-ui);
		display: block;
	}
	.small {
		font-size: var(--step--1);
	}
	.adjusted {
		margin: 0;
		padding-left: 1.1rem;
		color: var(--pencil);
		font-size: var(--step--1);
		font-weight: 600;
		display: grid;
		gap: var(--s-1);
	}
	.questions ul {
		margin: var(--s-1) 0;
		padding-left: 1.1rem;
	}
	.ticket-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
		align-items: center;
	}
	.send {
		min-height: var(--target-main);
		padding: 0 var(--s-5);
		font: 700 var(--step-1) / 1 var(--font-ui);
		letter-spacing: 0.02em;
		color: var(--pencil-ink);
		background: var(--pencil);
		border: 2px solid var(--pencil);
		border-radius: var(--r-control);
		cursor: pointer;
		transform: rotate(-1.5deg);
	}
	.quiet {
		min-height: var(--target-main);
		padding: 0 var(--s-4);
		font: 600 var(--step-0) / 1 var(--font-ui);
		color: var(--ticket-ink);
		background: transparent;
		border: 1px solid var(--ticket-rule);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.send:disabled,
	.quiet:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.link {
		min-height: var(--target-min);
		padding: 0;
		font: inherit;
		color: var(--ticket-ink);
		background: none;
		border: 0;
		text-decoration: underline;
		cursor: pointer;
	}
	@media (prefers-reduced-motion: no-preference) {
		.send:active:not(:disabled) {
			transform: rotate(-1.5deg) scale(0.97);
		}
	}
</style>
