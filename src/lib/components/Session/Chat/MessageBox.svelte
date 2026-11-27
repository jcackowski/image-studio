<script lang="ts">
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { priceTagged, shortModel } from '#lib/client/format.ts';
	import { libUrl, thumbUrl } from '#lib/client/library-image.ts';
	import { stripReferenceLines } from '#lib/prompt.ts';
	import { touchUpSendable } from '#lib/session-request.ts';
	import { missingNotes, readyToSend } from '#lib/touch-up.ts';
	import { DropdownMenu } from 'bits-ui';
	import { CLEANUP_CHAIN, PLAN_CHAIN, PLAN_THRESHOLD } from '#lib/config.ts';
	import type { CandidateSource } from '#lib/request-plan.ts';
	import { shotGroups } from '#lib/series.ts';
	import type { CleanupModelInfo, SessionItem } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import {
		cleanUp,
		newShot,
		removeKeep,
		removeRecipe,
		useRecipeVersion,
		schedulePreview,
		send,
		setKeep,
		setMarks,
		setTouchUp,
		togglePin,
		toggleRef,
		undoCleanup,
		workOn
	} from '#lib/components/Session/session-actions.ts';
	import FallbackNotice from './FallbackNotice.svelte';
	import KeepControl from './KeepControl.svelte';
	import Plan from './Plan';
	import { startPlan, undoPlan } from './Plan/plan-actions.ts';
	import Progress from './Progress.svelte';
	import RecipeChip from './RecipeChip.svelte';
	import RequestDetails from './RequestDetails.svelte';
	import TouchUpPanel from './TouchUpPanel.svelte';
	import WorkingOn from './WorkingOn.svelte';
	import ApplyRecipeDialog from '#lib/components/Session/ApplyRecipeDialog/index.ts';
	import MarkDialog from '#lib/components/Session/MarkDialog/index.ts';

	/**
	 * The box for the next message. Its heading row says what it works on, with Change, New shot and show/hide; then,
	 * with an image to work on, Revise or Touch up. Revising: recipes, references and Keep, the text, Clean up (or Plan
	 * image) with what it does in a tooltip, and Send. Touching up: those are set aside, and the marked areas, an
	 * optional note and Send take their place. Then the models and image size.
	 */
	interface Props {
		c: Composer;
		current: SessionItem | null;
		/** Seconds the running generation, cleanup or plan step has taken. */
		elapsed: number;
		maxRefs: number;
		/** Models Clean up can use, free and paid. */
		cleanupOptions: CleanupModelInfo[];
		/** Models Plan image can use, free and paid. */
		planOptions: CleanupModelInfo[];
	}

	let { c, current, elapsed, maxRefs, cleanupOptions, planOptions }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	/** The message box can be hidden to give the messages more room; remembered in this browser. */
	const box = new Collapsible('chat-composer-collapsed');

	const busy = $derived(studio.isBusy);
	let applying = $state(false);
	/** The Mark areas dialog is open. */
	let marking = $state(false);
	/** The Clean up and Plan image explanation is showing. */
	let aboutShown = $state(false);
	const canAct = $derived(!busy && c.text.trim() !== '' && c.session.target !== '');
	/**
	 * Before the first image, long text you typed or pasted must be planned rather than sent as it is.
	 * Text that Plan or Clean up wrote is never held back, whatever its length.
	 */
	const locked = $derived(!current && !c.cleaned && !c.planned && c.text.trim().length >= PLAN_THRESHOLD);
	/** Touch up's marked areas, or null while revising. */
	const marks = $derived(c.touchUp);
	/** Touch up needs an image to work on and an image model that takes both it and the guide. */
	const canTouchUp = $derived(current !== null && maxRefs >= 2);
	/** Why a Touch up can't be sent yet, or empty when it can. */
	const touchBlock = $derived.by(() => {
		if (!marks) return '';
		if (!touchUpSendable(next)) return 'This image model takes only one image: choose another to touch up';
		if (marks.length === 0) return 'Mark at least one area to send';
		const missing = missingNotes(marks);
		return missing.length ? `Say what to change in area ${missing.join(', ')}` : '';
	});
	const canSend = $derived(marks ? !busy && c.session.target !== '' && readyToSend(marks) && touchBlock === '' : canAct && !locked);
	const markUrl = $derived(current ? libUrl(current.files[0], current.sha256[0]) : null);
	const cleanupChoice = $derived(c.session.cleanupModel || CLEANUP_CHAIN[0]);
	const cleanupInfo = $derived(cleanupOptions.find((m) => m.id === cleanupChoice));
	const cleanupFree = $derived(cleanupInfo ? cleanupInfo.free : cleanupChoice.endsWith(':free'));
	const planChoice = $derived(c.session.planModel || PLAN_CHAIN[0]);
	const planInfo = $derived(planOptions.find((m) => m.id === planChoice));
	const planFree = $derived(planInfo ? planInfo.free : planChoice.endsWith(':free'));
	/** What Clean up and Plan image do, with the models they use. */
	const about = $derived.by(() => {
		const cleanup = priceTagged(shortName(cleanupChoice), cleanupFree);
		const plan = priceTagged(shortName(planChoice), planFree);
		if (current) return `Clean up rewrites your message with ${cleanup} and sends nothing.`;
		const planning = `Plan image asks about your idea with ${plan} and writes a prompt.`;
		return locked ? `${planning} It sends nothing.` : `Clean up rewrites your message with ${cleanup}. ${planning} Neither sends anything.`;
	});
	/** What the next message works on, keeps and sends, as the request will be built. */
	const next = $derived(studio.messagePlan(c));
	const thumbOf = (item: SessionItem) => thumbUrl(item.files[0], item.sha256[0]) ?? null;
	/** The Change list: grouped by shot, the working image's shot first, once the session has more than one shot. */
	const workGroups = $derived.by(() => {
		const toItem = (i: SessionItem) => ({ uid: i.uid, seq: i.seq, parentSeq: i.parentSeq, thumb: thumbOf(i) });
		const shots = shotGroups(c.items, next.working?.item.uid ?? null);
		if (shots.length < 2) return [{ heading: 'Work on, newest first', items: [...c.items].reverse().map(toItem) }];
		return shots.map((g) => ({ heading: `Shot ${g.number}${g.current ? ' (working on)' : ''}`, items: g.items.map(toItem) }));
	});
	/** Each recipe in the session, with its saved version when that is newer than the session's copy. */
	const recipeChips = $derived(
		c.session.recipes.map((r) => {
			const saved = studio.recipes.find((x) => x.id === r.id);
			return { recipe: r, saved, newer: saved && saved.version > r.version ? saved.version : null };
		})
	);
	/**
	 * The references the next message can send, in send order: each recipe's, named after it, then the board's.
	 * Each is ticked or left out, with its "Image N" number when sent, or over the model's limit.
	 */
	const refPills = $derived.by(() => {
		const fromRecipes = c.session.recipes.flatMap((r) =>
			r.references.map((x) => ({ id: x.id, label: x.label, src: libUrl(x.path), from: r.name, source: { recipe: r.id } as CandidateSource }))
		);
		const fromBoard = c.boardRefs.map((r) => ({ id: r.id, label: r.label, src: r.preview || libUrl(r.path), from: '', source: 'board' as CandidateSource }));
		const same = (a: CandidateSource, b: CandidateSource) => (typeof a === 'object' && typeof b === 'object' ? a.recipe === b.recipe : a === b);
		return [...fromRecipes, ...fromBoard].map((p) => {
			const on = !c.session.refsOff.includes(p.id);
			// An image sent from somewhere earlier in the order, such as the working image, is sent there only.
			const sentAs = next.sent.find((s) => s.id === p.id && same(s.source, p.source)) ?? next.sent.find((s) => s.id === p.id);
			const badge = sentAs?.badge ?? null;
			const dropped = next.dropped.some((d) => d.id === p.id && same(d.source, p.source));
			const tip = !on ? 'Left out of this message' : dropped ? "Not sent: over the model's limit" : badge !== null ? `Sent as Image ${badge}` : 'Not sent';
			return { ...p, key: `${typeof p.source === 'object' ? p.source.recipe : 'board'}:${p.id}`, on, dropped, tip };
		});
	});
	const ticked = $derived(refPills.filter((p) => p.on).length);
	const shortName = (id: string) => [...cleanupOptions, ...planOptions].find((m) => m.id === id)?.name ?? shortModel(id);

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			if (canSend) send(studio, c);
		}
	}
</script>

<div class="composer">
	<div class={['composer-head', { open: !box.hidden }]}>
		<WorkingOn
			working={next.working
				? { seq: next.working.item.seq, thumb: thumbOf(next.working.item), mode: next.touchUp ? 'touching up' : next.working.inPlace ? 'editing' : 'redrawing' }
				: null}
			groups={workGroups}
			current={next.working?.item.uid ?? null}
			disabled={busy}
			collapsed={box.hidden}
			onwork={(id) => {
				const item = c.items.find((i) => i.uid === id);
				if (item) workOn(studio, c, item);
			}}
			onnewshot={next.working ? () => newShot(studio, c) : undefined}
		>
			{#snippet toggle()}
				<IconButton
					icon={box.hidden ? 'up' : 'down'}
					label={box.hidden ? 'Show message box' : 'Hide message box'}
					expanded={!box.hidden}
					controls="{uid}-body"
					onclick={() => box.toggle()}
				/>
			{/snippet}
		</WorkingOn>
	</div>
	<div class="collapsible composer-body" id="{uid}-body" hidden={box.hidden}>
		{#if current}
			<fieldset class="modes" aria-describedby="{uid}-mode-hint">
				<legend class="visually-hidden">How the next message changes #{current.seq}</legend>
				<span class="mode-list">
					<label class="mode">
						<input type="radio" name="{uid}-mode" checked={!marks} disabled={busy} onchange={() => setTouchUp(studio, c, false)} />
						<span>Revise</span>
					</label>
					<label class="mode">
						<input type="radio" name="{uid}-mode" checked={!!marks} disabled={busy || !canTouchUp} onchange={() => setTouchUp(studio, c, true)} />
						<span>Touch up</span>
					</label>
				</span>
				<span class="mode-hint" id="{uid}-mode-hint">
					{#if marks}Changes only the areas you mark.{:else if !canTouchUp}Touch up needs an image model that takes two images.{:else}Changes the image as your message says, with Keep and references.{/if}
				</span>
			</fieldset>
		{/if}
		{#if marks}<p class="aside" id="{uid}-aside">Recipes, references and Keep are set aside while touching up: only the marked areas change.</p>{/if}
		<fieldset class="revise" disabled={!!marks} aria-describedby={marks ? `${uid}-aside` : undefined}>
			<legend class="visually-hidden">Recipes, references and Keep</legend>
		{#if recipeChips.length || studio.recipes.length}
			<div class="chips" role="group" aria-labelledby={recipeChips.length ? `${uid}-recipes-h` : undefined} aria-label={recipeChips.length ? undefined : 'Recipes'}>
				{#if recipeChips.length}<span class="chips-h" id="{uid}-recipes-h">Recipes</span>{/if}
				<span class="chip-list">
					{#each recipeChips as rc (rc.recipe.id)}
						<RecipeChip
							recipe={rc.recipe}
							disabled={busy}
							onremove={() => removeRecipe(studio, c, rc.recipe.id)}
							newer={rc.newer}
							onusenewer={() => rc.saved && useRecipeVersion(studio, c, rc.saved)}
						/>
					{/each}
					{#if studio.recipes.length}
						<button class="btn small apply" type="button" disabled={busy} onclick={() => (applying = true)}><Icon name="recipe" size={14} />Apply recipe…</button>
					{/if}
				</span>
			</div>
		{/if}
		{#if refPills.length}
			<div class="chips" role="group" aria-labelledby="{uid}-refs-h">
				<span class="chips-h" id="{uid}-refs-h">References for this message <span class="mono hint">{ticked}/{refPills.length}</span></span>
				<span class="chip-list">
					{#each refPills as r (r.key)}
						<Tip text={r.tip}>
							<button class="chip ref" type="button" aria-pressed={r.on} disabled={busy} onclick={() => toggleRef(studio, c, r.id)}>
								<img src={r.src} alt="" /><span class="label">{r.label}</span>{#if r.from}<span class="from"><span aria-hidden="true">·</span> {r.from}</span>{/if}{#if r.dropped}<span class="gone" aria-hidden="true"> (not sent)</span>{/if}<span class="visually-hidden">, {r.tip}</span>
							</button>
						</Tip>
					{/each}
				</span>
			</div>
		{/if}
		<KeepControl
			keep={c.session.keep}
			working={current ? { seq: current.seq } : null}
			recipes={c.session.recipes}
			disabled={busy}
			ontoggle={(a) => togglePin(studio, c, a)}
			onset={(a, source) => setKeep(studio, c, a, source)}
			onremove={(a, source) => removeKeep(studio, c, a, source)}
		/>
		</fieldset>
		{#if marks && current}
			<TouchUpPanel {marks} seq={current.seq} disabled={busy || !markUrl} onmark={() => (marking = true)} onclear={() => setMarks(studio, c, [])} />
		{/if}

		{#if c.planning}
			<Plan {c} plan={c.planning} {elapsed} />
			<FallbackNotice {c} />
		{:else}
			<label class="visually-hidden" for="{uid}-message">Message</label>
			<textarea
				id="{uid}-message"
				bind:value={c.text}
				rows="3"
				placeholder={marks
					? 'Optional: a note for all the areas, e.g. keep the painterly style'
					: current
						? `What should change in #${current.seq}?`
						: 'e.g. a red fox curled up in snow at dusk, woodblock print style, or paste a longer story to plan from'}
				aria-describedby="{uid}-send-hint {uid}-cleanup-hint"
				oninput={() => schedulePreview(studio, c)}
				{onkeydown}
			></textarea>
			{#if c.cleaned}
				<p class="cleaned">
					<span>Cleaned up by {shortName(c.cleaned.model)}.</span>
					<button class="link" type="button" disabled={busy} onclick={() => undoCleanup(studio, c)}>Undo cleanup</button>
				</p>
			{:else if c.planned}
				<p class="cleaned">
					<span>Planned with {shortName(c.planned.model)}.</span>
					<button class="link" type="button" disabled={busy} onclick={() => undoPlan(studio, c)}>Undo plan</button>
				</p>
			{/if}
			{#if locked}
				<p class="lock" id="{uid}-lock">
					Long text ({c.text.trim().length.toLocaleString()} characters): plan the image first, so the image model gets a focused prompt.
				</p>
			{/if}
			<FallbackNotice {c} />
			<div class="send-row">
				<span class="hint-row">
					<span class="hint" id="{uid}-send-hint">{touchBlock || (locked ? 'Plan the image to send it' : 'Ctrl+Enter sends')}</span>
					{#if !marks}
					<Tip text={about} wide bind:show={aboutShown}>
						<button
							class="about"
							type="button"
							aria-describedby="{uid}-cleanup-hint"
							onclick={(e) => {
								// A mouse already shows it on hover; a tap, Enter or Space opens and closes it.
								if (!(e instanceof PointerEvent && e.pointerType === 'mouse')) aboutShown = !aboutShown;
							}}
						>
							<Icon name="info" size={16} /><span class="visually-hidden">About {current ? 'Clean up' : locked ? 'Plan image' : 'Clean up and Plan image'}</span>
						</button>
					</Tip>
					{/if}
					<span class="visually-hidden" id="{uid}-cleanup-hint">{marks ? 'Touch up sends the image and a copy with the marked areas outlined.' : about}</span>
				</span>
				<span class="buttons">
					{#if marks}
						<!-- Touch up sends the notes as written: no Clean up or Plan image. -->
					{:else if current}
						<button class="btn" type="button" disabled={!canAct} onclick={() => cleanUp(studio, c)}>
							{#if c.busy === 'cleanup'}<Progress label="Cleaning up" seconds={elapsed} />{:else}Clean up{/if}
						</button>
					{:else if locked}
						<button class="btn" type="button" disabled={!canAct} aria-describedby="{uid}-lock" onclick={() => startPlan(studio, c)}>
							{#if c.busy === 'plan'}<Progress label="Planning" seconds={elapsed} />{:else}Plan image{/if}
						</button>
					{:else}
						<span class="split">
							<button class="btn split-main" type="button" disabled={!canAct} onclick={() => cleanUp(studio, c)}>
								{#if c.busy === 'cleanup'}<Progress label="Cleaning up" seconds={elapsed} />{:else if c.busy === 'plan'}<Progress label="Planning" seconds={elapsed} />{:else}Clean up{/if}
							</button>
							<DropdownMenu.Root>
								<DropdownMenu.Trigger class="btn split-toggle" disabled={!canAct} aria-label="Other ways to write the prompt">
									<Icon name="down" size={16} />
								</DropdownMenu.Trigger>
								<DropdownMenu.Portal>
									<DropdownMenu.Content class="menu-content" align="end" sideOffset={4}>
										<DropdownMenu.Item class="menu-item" onSelect={() => startPlan(studio, c)}>
											<span class="menu-name">Plan image</span>
											<span class="menu-meta">Answer a few questions about your idea or story</span>
										</DropdownMenu.Item>
									</DropdownMenu.Content>
								</DropdownMenu.Portal>
							</DropdownMenu.Root>
						</span>
					{/if}
					<button class="btn primary send" type="button" disabled={!canSend} onclick={() => send(studio, c)}>
						{#if c.busy === 'generate'}<Progress label="Generating" seconds={elapsed} />{:else}Send{/if}
					</button>
				</span>
			</div>
		{/if}

		<RequestDetails {c} {maxRefs} {cleanupOptions} {planOptions} />
	</div>
</div>

{#if applying}
	<ApplyRecipeDialog {c} onclose={() => (applying = false)} />
{/if}

{#if marking && marks && current && markUrl}
	<MarkDialog seq={current.seq} url={markUrl} alt={stripReferenceLines(current.prompt)} {marks} onsave={(m) => setMarks(studio, c, m)} onclose={() => (marking = false)} />
{/if}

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
	/* Open, a hairline across the whole box sets the heading row apart from what it heads. */
	.composer-head.open {
		margin-inline: calc(-1 * var(--s-4));
		padding: 0 var(--s-4) var(--s-3);
		border-bottom: 1px solid var(--grid);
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
	.lock {
		font-size: var(--step--1);
		font-weight: 500;
	}
	/* Clean up and its menu read as one control: two buttons sharing an edge. */
	.split {
		display: inline-flex;
	}
	.split .split-main {
		border-start-end-radius: 0;
		border-end-end-radius: 0;
	}
	.split :global(.split-toggle) {
		padding-inline: var(--s-2);
		border-start-start-radius: 0;
		border-end-start-radius: 0;
		margin-inline-start: -1px;
	}
	/* The menu renders in a portal, so these rules are global. */
	:global(.menu-content) {
		z-index: 50;
		min-width: 14rem;
		max-width: calc(100vw - 2rem);
		padding: var(--s-1);
		background: var(--surface);
		color: var(--text);
		border: 1px solid var(--grid);
		border-radius: 8px;
		box-shadow: 0 12px 32px rgb(5 10 20 / 0.18);
	}
	:global(.menu-item) {
		display: grid;
		gap: 2px;
		padding: var(--s-2);
		border-radius: 4px;
		cursor: pointer;
		user-select: none;
	}
	:global(.menu-item[data-highlighted]) {
		background: var(--accent-soft);
	}
	:global(.menu-name) {
		font-size: var(--step--1);
		font-weight: 600;
	}
	:global(.menu-meta) {
		font-size: var(--step--2);
		color: var(--text-2);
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
	.apply {
		gap: var(--s-1);
		min-height: 28px;
	}
	.hint-row {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
	}
	.about {
		display: inline-grid;
		place-items: center;
		width: 24px;
		height: 24px;
		padding: 0;
		color: var(--text-2);
		background: none;
		border: 0;
		border-radius: 999px;
		cursor: help;
	}
	.about:hover {
		color: var(--text);
	}
	.about:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 1px;
	}
	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.revise {
		display: grid;
		gap: var(--s-3);
	}
	.revise:disabled {
		opacity: 0.5;
	}
	.aside {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.modes {
		display: grid;
		gap: var(--s-1);
	}
	/* Revise and Touch up read as one control: two segments sharing an edge. */
	.mode-list {
		display: inline-flex;
		justify-self: start;
	}
	.mode {
		position: relative;
		display: inline-flex;
	}
	.mode input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	.mode span {
		display: inline-flex;
		align-items: center;
		min-height: 32px;
		padding: 0 var(--s-3);
		font: 500 var(--step--1) / 1.2 var(--font-ui);
		color: var(--text-2);
		background: var(--surface);
		border: 1px solid var(--control);
	}
	.mode:first-child span {
		border-radius: var(--r-control) 0 0 var(--r-control);
	}
	.mode:last-child span {
		margin-left: -1px;
		border-radius: 0 var(--r-control) var(--r-control) 0;
	}
	.mode input:checked + span {
		color: var(--accent-text);
		background: var(--accent);
		border-color: var(--accent);
	}
	.mode input:focus-visible + span {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.mode input:disabled {
		cursor: not-allowed;
	}
	.mode input:disabled + span {
		opacity: 0.6;
	}
	.mode-hint {
		font-size: var(--step--1);
		color: var(--text-2);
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
	.from,
	.gone {
		font-weight: 400;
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
