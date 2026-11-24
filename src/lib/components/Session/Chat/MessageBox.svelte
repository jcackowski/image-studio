<script lang="ts">
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { shortModel } from '#lib/client/format.ts';
	import { libUrl } from '#lib/client/library-image.ts';
	import { ASPECT_INFO, CLEANUP_CHAIN } from '#lib/config.ts';
	import { keepsLayout } from '#lib/prompt.ts';
	import { ASPECTS } from '#lib/types.ts';
	import type { CleanupModelInfo, SessionItem } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { cleanUp, schedulePreview, send, togglePin, toggleRef, undoCleanup } from '#lib/components/Session/session-actions.ts';
	import Progress from './Progress.svelte';
	import RequestDetails from './RequestDetails.svelte';

	/** The box for the next message: its references and pins, the text, Clean up and Send, then the Details. */
	interface Props {
		c: Composer;
		current: SessionItem | null;
		/** Seconds the running generation or cleanup has taken. */
		elapsed: number;
		maxRefs: number;
		/** Models Clean up can use, free and paid. */
		cleanupOptions: CleanupModelInfo[];
	}

	let { c, current, elapsed, maxRefs, cleanupOptions }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	/** The message box can be hidden to give the messages more room; remembered in this browser. */
	const box = new Collapsible('chat-composer-collapsed');

	const busy = $derived(studio.isBusy);
	const ticked = $derived(c.refs.filter((r) => !c.refsOff.includes(r.id)).length);
	const canSend = $derived(!busy && c.text.trim() !== '' && c.target !== '');
	const cleanupChoice = $derived(c.cleanupModel || CLEANUP_CHAIN[0]);
	const cleanupInfo = $derived(cleanupOptions.find((m) => m.id === cleanupChoice));
	const cleanupFree = $derived(cleanupInfo ? cleanupInfo.free : cleanupChoice.endsWith(':free'));
	const shortName = (id: string) => cleanupOptions.find((m) => m.id === id)?.name ?? shortModel(id);

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			if (canSend) send(studio, c);
		}
	}
</script>

<div class="composer">
	<div class="composer-head">
		<span class="chips-h titled"><Icon name="chat" size={16} />{current ? `Change #${current.seq}` : 'Describe a new image'}</span>
		<IconButton
			icon={box.hidden ? 'up' : 'down'}
			label={box.hidden ? 'Show message box' : 'Hide message box'}
			expanded={!box.hidden}
			controls="{uid}-body"
			onclick={() => box.toggle()}
		/>
	</div>
	<div class="collapsible composer-body" id="{uid}-body" hidden={box.hidden}>
		{#if c.refs.length}
			<div class="chips" role="group" aria-labelledby="{uid}-refs-h">
				<span class="chips-h" id="{uid}-refs-h">References for this message <span class="mono hint">{ticked}/{c.refs.length}</span></span>
				<span class="chip-list">
					{#each c.refs as r (r.id)}
						{@const on = !c.refsOff.includes(r.id)}
						<button class="chip ref" type="button" aria-pressed={on} disabled={busy} onclick={() => toggleRef(studio, c, r.id)}>
							<img src={r.preview || libUrl(r.path)} alt="" />{r.label}
						</button>
					{/each}
				</span>
			</div>
		{/if}
		{#if current}
			<div class="chips" role="group" aria-labelledby="{uid}-pins-h" aria-describedby="{uid}-pins-mode">
				<span class="chips-h" id="{uid}-pins-h">Keep from #{current.seq}</span>
				<span class="chip-list">
					{#each ASPECTS as a (a)}
						<button class="chip" type="button" aria-pressed={c.pins.includes(a)} title={ASPECT_INFO[a].hint} disabled={busy} onclick={() => togglePin(studio, c, a)}>
							{#if c.pins.includes(a)}<Icon name="pin" size={14} />{/if}{ASPECT_INFO[a].label}
						</button>
					{/each}
				</span>
				<span class="hint" id="{uid}-pins-mode">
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

		<label class="visually-hidden" for="{uid}-message">Message</label>
		<textarea
			id="{uid}-message"
			bind:value={c.text}
			rows="3"
			placeholder={current ? `What should change in #${current.seq}?` : 'e.g. a red fox curled up in snow at dusk, woodblock print style'}
			aria-describedby="{uid}-send-hint {uid}-cleanup-hint"
			oninput={() => schedulePreview(studio, c)}
			{onkeydown}
		></textarea>
		{#if c.cleaned}
			<p class="cleaned">
				<span>Cleaned up by {shortName(c.cleaned.model)}.</span>
				<button class="link" type="button" disabled={busy} onclick={() => undoCleanup(studio, c)}>Undo cleanup</button>
			</p>
		{/if}
		<div class="send-row">
			<span class="hint" id="{uid}-send-hint">Ctrl+Enter sends</span>
			<span class="buttons">
				<button class="btn" type="button" disabled={!canSend} onclick={() => cleanUp(studio, c)}>
					{#if c.busy === 'cleanup'}<Progress label="Cleaning up" seconds={elapsed} />{:else}Clean up{/if}
				</button>
				<button class="btn primary send" type="button" disabled={!canSend} onclick={() => send(studio, c)}>
					{#if c.busy === 'generate'}<Progress label="Generating" seconds={elapsed} />{:else}Send{/if}
				</button>
			</span>
		</div>
		<p class="hint" id="{uid}-cleanup-hint">
			Clean up rewrites your message with {shortName(cleanupChoice)} ({cleanupFree ? 'free' : 'paid'}) and sends nothing.
		</p>

		<RequestDetails {c} {maxRefs} {cleanupOptions} />
	</div>
</div>

<style>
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
	p {
		margin: 0;
	}
	textarea {
		resize: vertical;
	}
	.send-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-3);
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
</style>
