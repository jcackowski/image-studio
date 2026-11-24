<script lang="ts">
	import { tick } from 'svelte';
	import { formatUsd } from '../client/api';
	import { libUrl, thumbUrl } from '../client/library-image';
	import type { Composer } from '../client/composer.svelte';
	import { ASPECT_INFO, CLEANUP_CHAIN } from '../config';
	import { keepsLayout } from '../prompt';
	import { resultKey } from '../series';
	import { ASPECTS } from '../types';
	import type { Aspect, ChatMessage, CleanupModelInfo, ModelInfo, Preview, SessionItem } from '../types';
	import Icon from './Icon.svelte';
	import IconButton from './IconButton.svelte';
	import ModelPicker from './ModelPicker.svelte';
	import Progress from './Progress.svelte';

	/**
	 * A session's chat: its messages, oldest first, and a text box that is always there. Above the box are
	 * the references and pins for the next message; under it, Clean up, Send and the request Details.
	 */
	interface Props {
		c: Composer;
		current: SessionItem | null;
		models: ModelInfo[];
		chain: string[];
		busy: boolean;
		/** Seconds the running generation has taken. */
		elapsed: number;
		maxRefs: number;
		aspectValues: string[];
		resolutionValues: string[];
		/** Models Clean up can use, free and paid. */
		cleanupOptions: CleanupModelInfo[];
		onsend: () => void;
		/** Rewrites the message in the text box; nothing is sent to the image model. */
		oncleanup: () => void;
		onundo: () => void;
		oncleanupmodel: (id: string) => void;
		ontoggleref: (id: string) => void;
		ontogglepin: (aspect: Aspect) => void;
		ontargetchange: () => void;
		onsettingchange: () => void;
		/** Moves focus to an image's frame in the refinement history. */
		onshowframe: (uid: string) => void;
	}

	let { c, current, models, chain, busy, elapsed, maxRefs, aspectValues, resolutionValues, cleanupOptions, onsend, oncleanup, onundo, oncleanupmodel, ontoggleref, ontogglepin, ontargetchange, onsettingchange, onshowframe }: Props = $props();

	let list = $state<HTMLOListElement>();

	/** The message box can be hidden to give the messages more room; remembered in this browser. */
	const COLLAPSED_KEY = 'chat-composer-collapsed';
	let collapsed = $state(readCollapsed());

	function readCollapsed(): boolean {
		try {
			return localStorage.getItem(COLLAPSED_KEY) === '1';
		} catch {
			return false;
		}
	}

	function toggleCollapsed() {
		collapsed = !collapsed;
		try {
			localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
		} catch {
			// Storage can be unavailable; the choice then lasts until the page closes.
		}
	}
	const byKey = $derived(new Map(c.items.map((i) => [resultKey(i), i])));
	const refLabel = (id: string) => c.refs.find((r) => r.id === id)?.label;
	const ticked = $derived(c.refs.filter((r) => !c.refsOff.includes(r.id)).length);
	const canSend = $derived(!busy && c.text.trim() !== '' && c.target !== '');
	const cleanupChoice = $derived(c.cleanupModel || CLEANUP_CHAIN[0]);
	const cleanupInfo = $derived(cleanupOptions.find((m) => m.id === cleanupChoice));
	const cleanupFree = $derived(cleanupInfo ? cleanupInfo.free : cleanupChoice.endsWith(':free'));
	const shortName = (id: string) => cleanupOptions.find((m) => m.id === id)?.name ?? id.split('/').pop() ?? id;

	/** Dollars per million tokens, as OpenRouter lists them per token. */
	function priceLabel(m: CleanupModelInfo): string {
		if (m.free) return 'Free';
		const perM = (usd: number) => `$${+(usd * 1e6).toFixed(2)}`;
		return `${perM(m.pricing.prompt)} in, ${perM(m.pricing.completion)} out per million tokens`;
	}

	// New messages scroll into view.
	$effect(() => {
		c.messages.length;
		c.pending;
		tick().then(() => list?.lastElementChild?.scrollIntoView({ block: 'nearest' }));
	});

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			if (canSend) onsend();
		}
	}

	function estimateHint(p: Preview): string {
		if (p.estimate) return p.estimate.basis;
		if (p.price.kind === 'per-token') return `${formatUsd(p.price.usdPerToken)} per output token; actual cost shows after it runs`;
		return 'price not listed';
	}

	/** Which references and pins a message used. Pins are only stored when there was a current image. */
	function used(m: { refIds: string[]; pins: Aspect[] }): string {
		const parts = [];
		const names = m.refIds.map((id) => refLabel(id) ?? 'a removed reference');
		if (names.length) parts.push(`With ${names.join(', ')}`);
		if (m.pins.length) parts.push(`Kept ${m.pins.map((p) => ASPECT_INFO[p].label.toLowerCase()).join(', ')}`);
		return parts.join('. ');
	}

	function resultOf(m: ChatMessage): SessionItem | undefined {
		return m.result ? byKey.get(m.result) : undefined;
	}
</script>

<section class="chat" aria-labelledby="chat-h">
	<h2 id="chat-h" class="visually-hidden">Chat</h2>
	<ol class="messages" bind:this={list}>
		{#each c.messages as m (m.id)}
			{@const item = resultOf(m)}
			{@const note = used(m)}
			<li class="message">
				<p class="text">{m.text}</p>
				{#if note || m.cleanedBy}<p class="meta">{#if m.cleanedBy}Cleaned up by {shortName(m.cleanedBy)}.{/if} {note ? `${note}.` : ''}</p>{/if}
				{#if item}
					{@const url = thumbUrl(item.files[0], item.sha256?.[0])}
					<button class="result" type="button" onclick={() => onshowframe(resultKey(item))}>
						<span class="mini">{#if url}<img src={url} alt="" />{/if}</span>
						<span>
							<span class="seq">Image #{item.seq}</span>
							<span class="mono cost">{item.costUsd === null ? 'cost n/a' : formatUsd(item.costUsd)}</span>
						</span>
						<span class="visually-hidden">, show it in the refinement history</span>
					</button>
				{:else if m.result}
					<p class="meta">Its image is no longer in this session.</p>
				{:else if m.error}
					<p class="error-line">{m.error}</p>
				{/if}
			</li>
		{/each}
		{#if c.pending}
			<li class="message pending">
				<p class="text">{c.pending.text}</p>
				{#if c.busy === 'generate'}<p class="meta"><Progress label="Generating" seconds={elapsed} /></p>{:else}<p class="meta">Not sent yet: choose another model or close the dialog.</p>{/if}
			</li>
		{/if}
		{#if c.messages.length === 0 && !c.pending}
			<li class="intro">
				<p>Describe the image you want. It's sent word for word, with the references you tick below.</p>
				<p>After that, each message says what to change in the current image.</p>
			</li>
		{/if}
	</ol>

	<div class="composer">
		<div class="composer-head">
			<span class="chips-h">{collapsed ? 'Message box hidden' : 'New message'}</span>
			<IconButton icon={collapsed ? 'up' : 'down'} label={collapsed ? 'Show message box' : 'Hide message box'} expanded={!collapsed} controls="composer-body" onclick={toggleCollapsed} />
		</div>
		<div class="composer-body" id="composer-body" hidden={collapsed}>
			{#if c.refs.length}
				<div class="chips" role="group" aria-labelledby="send-refs-h">
					<span class="chips-h" id="send-refs-h">References for this message <span class="mono hint">{ticked}/{c.refs.length}</span></span>
					<span class="chip-list">
						{#each c.refs as r (r.id)}
							{@const on = !c.refsOff.includes(r.id)}
							<button class="chip ref" type="button" aria-pressed={on} disabled={busy} onclick={() => ontoggleref(r.id)}>
								<img src={r.preview || libUrl(r.path)} alt="" />{r.label}
							</button>
						{/each}
					</span>
				</div>
			{/if}
			{#if current}
				<div class="chips" role="group" aria-labelledby="pins-h" aria-describedby="pins-mode">
					<span class="chips-h" id="pins-h">Keep from #{current.seq}</span>
					<span class="chip-list">
						{#each ASPECTS as a (a)}
							<button class="chip" type="button" aria-pressed={c.pins.includes(a)} title={ASPECT_INFO[a].hint} disabled={busy} onclick={() => ontogglepin(a)}>
								{#if c.pins.includes(a)}<Icon name="pin" size={14} />{/if}{ASPECT_INFO[a].label}
							</button>
						{/each}
					</span>
					<span class="hint" id="pins-mode">
						{#if keepsLayout(c.pins)}
							Composition, camera and setting are pinned, so #{current.seq} is edited in place.
						{:else if c.pins.length}
							A new picture that keeps the pinned parts; everything else follows your message.
						{:else}
							Nothing pinned: #{current.seq} is only a loose reference.
						{/if}
					</span>
				</div>
			{/if}

			<label class="visually-hidden" for="message">Message</label>
			<textarea
				id="message"
				bind:value={c.text}
				rows="3"
				placeholder={current ? `What should change in #${current.seq}?` : 'e.g. a red fox curled up in snow at dusk, woodblock print style'}
				aria-describedby="send-hint cleanup-hint"
				{onkeydown}
			></textarea>
			{#if c.cleaned}
				<p class="cleaned">
					<span>Cleaned up by {shortName(c.cleaned.model)}.</span>
					<button class="link" type="button" disabled={busy} onclick={onundo}>Undo cleanup</button>
				</p>
			{/if}
			<div class="send-row">
				<span class="hint" id="send-hint">Ctrl+Enter sends</span>
				<span class="buttons">
					<button class="btn" type="button" disabled={!canSend} onclick={oncleanup}>
						{#if c.busy === 'cleanup'}<Progress label="Cleaning up" seconds={elapsed} />{:else}Clean up{/if}
					</button>
					<button class="btn primary send" type="button" disabled={!canSend} onclick={onsend}>
						{#if c.busy === 'generate'}<Progress label="Generating" seconds={elapsed} />{:else}Send{/if}
					</button>
				</span>
			</div>
			<p class="hint" id="cleanup-hint">
				Clean up rewrites your message with {shortName(cleanupChoice)} ({cleanupFree ? 'free' : 'paid'}) and sends nothing.
			</p>

			<details class="details">
				<summary>
					<span>Details</span>
					<span class="mono summary-cost">{c.preview?.estimate ? `~${formatUsd(c.preview.estimate.usd)}` : ''}</span>
				</summary>
				<div class="details-body">
					<div class="field">
						<label for="model">Image model</label>
						<ModelPicker
							id="model"
							{models}
							{chain}
							bind:value={c.target}
							detail={(m) => {
								const spec = m.supported_parameters.input_references;
								const max = spec?.type === 'range' ? spec.max : 0;
								return max ? `${max} refs` : 'no refs';
							}}
							chainHeading="Nano Banana chain (auto fallback)"
							placeholder="Search 70+ image models"
							listLabel="Show all image models"
							disabled={busy || models.length === 0}
							onchange={ontargetchange}
						/>
					</div>
					<div class="pair">
						<label class="field" for="aspect">
							Aspect
							<span class="select">
								<select id="aspect" bind:value={c.aspect} disabled={busy || aspectValues.length === 0} onchange={onsettingchange}>
									<option value="">{aspectValues.length ? 'Auto' : 'Not offered'}</option>
									{#each aspectValues as v (v)}<option value={v}>{v}</option>{/each}
								</select>
								<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
							</span>
						</label>
						<label class="field" for="resolution">
							Resolution
							<span class="select">
								<select id="resolution" bind:value={c.resolution} disabled={busy || resolutionValues.length === 0} onchange={onsettingchange}>
									<option value="">{resolutionValues.length ? 'Auto' : 'Not offered'}</option>
									{#each resolutionValues as v (v)}<option value={v}>{v}</option>{/each}
								</select>
								<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
							</span>
						</label>
					</div>
					<div class="field">
						<label for="cleanup-model">Clean up model</label>
						<ModelPicker
							id="cleanup-model"
							models={cleanupOptions}
							chain={CLEANUP_CHAIN}
							value={cleanupChoice}
							detail={priceLabel}
							chainHeading="Free chain (fallback when your choice fails)"
							placeholder="Search models that read images"
							listLabel="Show all prompt cleanup models"
							disabled={busy}
							onchange={oncleanupmodel}
						/>
						<span class="hint">
							{#if cleanupFree}Free. The free chain takes over if it fails.{:else}Paid: {cleanupInfo ? priceLabel(cleanupInfo) : 'price unknown'}. Each cleanup is logged in Usage; the free chain takes over if it fails.{/if}
						</span>
					</div>
					{#if c.target && !chain.includes(c.target)}
						<p class="hint">This model is outside the Nano Banana chain, so it is tried on its own with no automatic fallback.</p>
					{/if}
					{#if c.preview}
						{@const p = c.preview}
						<dl class="fields">
							<dt>Estimate</dt>
							<dd><span class="mono">{p.estimate ? formatUsd(p.estimate.usd) : 'No estimate yet'}</span> <span class="hint">{estimateHint(p)}</span></dd>
							{#if c.cleaned && (c.cleaned.suggested.aspect_ratio || c.cleaned.suggested.resolution)}
								<dt>Suggested</dt>
								<dd><span class="mono">{[c.cleaned.suggested.aspect_ratio, c.cleaned.suggested.resolution].filter(Boolean).join(', ')}</span> <span class="hint">by the cleanup; your own choice wins</span></dd>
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
		</div>
	</div>
</section>

<style>
	.chat {
		display: flex;
		flex-direction: column;
		gap: var(--s-3);
		min-height: 100%;
	}
	.messages {
		flex: 1 1 auto;
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s-3);
	}
	.message {
		display: grid;
		gap: var(--s-2);
		padding: var(--s-3);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
	}
	.pending {
		border-style: dashed;
	}
	p {
		margin: 0;
	}
	.text {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.meta {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.error-line {
		font-size: var(--step--1);
		color: var(--danger);
		overflow-wrap: anywhere;
	}
	.intro {
		display: grid;
		gap: var(--s-2);
		margin-top: auto;
		padding: var(--s-3);
		color: var(--text-2);
		font-size: var(--step--1);
	}
	.result {
		display: flex;
		align-items: center;
		gap: var(--s-3);
		width: fit-content;
		min-height: 44px;
		padding: var(--s-1) var(--s-3) var(--s-1) var(--s-1);
		font: inherit;
		font-size: var(--step--1);
		color: var(--text);
		text-align: left;
		background: var(--bg);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.result:hover {
		border-color: var(--accent);
	}
	.result:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.result > span:not(.mini) {
		display: grid;
	}
	.mini {
		display: block;
		width: 3rem;
		height: 3rem;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.mini img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.seq {
		font-weight: 600;
	}
	.cost {
		color: var(--text-2);
	}

	/* Stays at the bottom of the rail on wide screens; on phones it would cover the messages, so it scrolls with them. */
	.composer {
		display: grid;
		gap: var(--s-3);
		margin: 0 calc(-1 * var(--s-4)) calc(-1 * var(--s-4));
		padding: var(--s-3) var(--s-4) var(--s-4);
		background: var(--ticket);
		border-top: 1px solid var(--grid);
	}
	@media (min-width: 50.01rem) {
		.composer {
			position: sticky;
			bottom: calc(-1 * var(--s-4));
		}
	}
	.composer-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-3);
	}
	.composer-body {
		display: grid;
		gap: var(--s-3);
	}
	.composer-body[hidden] {
		display: none;
	}
	textarea {
		resize: vertical;
	}
	.send-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-3);
	}
	.send-row {
		flex-wrap: wrap;
	}
	.buttons {
		display: flex;
		gap: var(--s-2);
		margin-left: auto;
	}
	.buttons .btn {
		justify-content: center;
	}
	.send {
		min-width: 6.5rem;
	}
	.cleaned {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--s-1) var(--s-3);
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.link {
		padding: 0;
		font: inherit;
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		background: none;
		border: 0;
		cursor: pointer;
	}
	.link:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.link:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.field .hint {
		font-weight: 400;
	}
	.chips {
		display: grid;
		gap: var(--s-1);
		min-width: 0;
	}
	.chips-h {
		font-size: var(--step--1);
		font-weight: 600;
	}
	.chip-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 28px;
		max-width: 100%;
		padding: 0 var(--s-2);
		font: 500 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text-2);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: 999px;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.chip.ref {
		padding-left: 2px;
	}
	.chip img {
		width: 22px;
		height: 22px;
		object-fit: cover;
		border-radius: 999px;
		flex: none;
	}
	.chip[aria-pressed='true'] {
		color: var(--accent-text);
		background: var(--accent);
		border-color: var(--accent);
	}
	.chip:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.chip:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}

	.details summary {
		display: flex;
		justify-content: space-between;
		gap: var(--s-3);
		min-height: 32px;
		align-items: center;
		font-size: var(--step--1);
		font-weight: 600;
		cursor: pointer;
	}
	.details summary:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.summary-cost {
		font-weight: 400;
		color: var(--text-2);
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
