<script lang="ts">
	import { tick } from 'svelte';
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { formatUsd, plural, priceTagged, shortModel } from '#lib/client/format.ts';
	import { thumbUrl } from '#lib/client/library-image.ts';
	import { mentionedImages } from '#lib/image-mentions.ts';
	import { markedSendable } from '#lib/session-request.ts';
	import { REDRAW_WARN, redraws } from '#lib/redraws.ts';
	import { missingNotes, readyToSend } from '#lib/marks.ts';
	import { DropdownMenu } from 'bits-ui';
	import { PLAN_CHAIN, PLAN_THRESHOLD } from '#lib/config.ts';
	import type { CandidateSource } from '#lib/request-plan.ts';
	import { shotGroups } from '#lib/series.ts';
	import type { CleanupModelInfo, SessionItem } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import {
		newShot,
		removeRecipe,
		useRecipeVersion,
		schedulePreview,
		send,
		setMarks,
		toggleRef,
		undoTryAgain,
		workOn
	} from '#lib/components/Session/session-actions.ts';
	import ContextLine, { type ContextSection } from './ContextLine.svelte';
	import CleanupQuestions from './CleanupQuestions';
	import CleanupChoiceNotice from './CleanupQuestions/CleanupChoiceNotice.svelte';
	import { chooseCleanup, cleanUp, settle, undoCleanup, type CleanupEnd } from './CleanupQuestions/cleanup-actions.ts';
	import FallbackNotice from './FallbackNotice.svelte';
	import ImageKey from './ImageKey.svelte';
	import Plan from './Plan';
	import { startPlan, undoPlan } from './Plan/plan-actions.ts';
	import Progress from './Progress.svelte';
	import RecipeChip from './RecipeChip.svelte';
	import RequestDetails from './RequestDetails.svelte';
	import MarksPanel from './MarksPanel.svelte';
	import WorkingOn from './WorkingOn.svelte';
	import NewImageShapeDialog from './NewImageShapeDialog.svelte';
	import ApplyRecipeDialog from '#lib/components/Session/ApplyRecipeDialog/index.ts';

	/**
	 * The box for the next message. Its heading row says what it works on, with Change, New shot and show/hide; then
	 * one line saying which recipes and references it uses, each opening its group; the text, Clean up (or Plan
	 * image) with what it does in a tooltip, and Send; then the models and image size, which open in their own panel.
	 * After the first image it asks for marked changes (Mark changes), since each whole-image redraw costs quality:
	 * typing a change to the whole image is one message at a time, chosen in Advanced, or a recipe's
	 * restyle, and either shows how often the image has been redrawn. While areas are marked, the marked changes take
	 * the place of the text, with their own Clean up and Send: the area notes are sent with the image, its outlined
	 * copy and the references switched on, but no recipe lines. Clean up's questions take the place of either, and of
	 * the settings they depend on, until they are answered, sent or stopped.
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
		/** Shows the References board, from the line's references chip; without it (phones, where the bar does it) there is no chip. */
		onshowrefs?: () => void;
		/**
		 * Docked at the foot of a phone's screen: it starts collapsed, and while it is open the page above it is dimmed,
		 * and a tap there (or Escape) collapses it rather than reaching what is underneath.
		 */
		docked?: boolean;
	}

	let { c, current, elapsed, maxRefs, cleanupOptions, planOptions, onshowrefs, docked = false }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	/** The message box can be hidden to give the messages more room; remembered in this browser. */
	const box = new Collapsible('message-box-collapsed');
	/** Docked (phones), it is open only while you use it, so the image is clear when you arrive. */
	let dockOpen = $state(false);
	const hidden = $derived(docked ? !dockOpen : box.hidden);

	function setOpen(open: boolean) {
		if (docked) dockOpen = open;
		else if (box.hidden === open) box.toggle();
	}

	/** Opens the box from its collapsed bar, with the cursor in the text box. */
	async function expand() {
		setOpen(true);
		await tick();
		document.getElementById(`${uid}-message`)?.focus();
	}

	/**
	 * Shows a message Try again put back from its start, with the cursor in the text box. A docked box puts focus on Change model
	 * instead, so a phone's keyboard doesn't cover it.
	 */
	export async function showRetried() {
		setOpen(true);
		await tick();
		const el = document.getElementById(docked ? `${uid}-change-model` : `${uid}-message`);
		el?.focus();
		if (el instanceof HTMLTextAreaElement) {
			el.setSelectionRange(0, 0);
			el.scrollTop = 0;
		}
	}
	let details = $state<{ openModel: (focus: boolean) => Promise<void> }>();

	const busy = $derived(studio.isBusy);
	/** Also while Clean up's questions are open: what they are about can't change under them. */
	const fixed = $derived(studio.isLocked);
	/** The marked changes, or null when nothing is marked. */
	const marks = $derived(c.marks.length ? c.marks : null);
	/** What the next message works on, keeps and sends, as the request will be built. */
	const next = $derived(studio.messagePlan(c));
	/** After the first image, with nothing marked, no restyle and no whole-image change chosen: the box asks for marks. */
	const gated = $derived(next.marked && !marks);
	/** How many times the working image has been redrawn whole, said on the whole-image path. */
	const redrawn = $derived(current ? redraws(current, c.items) : 0);

	/** Puts the cursor in the text box when it appears because a whole-image change was chosen (in Advanced). */
	const focusWhenChosen = (el: HTMLTextAreaElement) => {
		if (c.wholeImage) el.focus();
	};

	/** Sends; a docked box closes when paid answers are held, so the Not saved yet panel above it can be used. */
	async function sendNow() {
		await send(studio, c);
		if (docked && c.held) setOpen(false);
	}

	/** The Shape of the new image dialog is open, asked before a new image is sent. */
	let askingShape = $state(false);

	/**
	 * Send: a new image (no image to work on, nothing waiting to be tried again) first asks its shape, unless it was
	 * chosen in Advanced or the model offers no aspect or resolution to choose.
	 */
	function sendOrAsk() {
		if (!next.working && !c.pending && !studio.shapeSettled(c)) askingShape = true;
		else sendNow();
	}

	/** Send during Clean up's questions: settles what is open, then sends as usual. */
	async function settleAndSend() {
		if (await settle(studio, c)) sendOrAsk();
	}

	/** A finished cleanup moves focus to the line that says so, since the button or question that had it may be gone. */
	async function cleanupEnded(end: CleanupEnd) {
		if (end !== 'done') return;
		await tick();
		document.getElementById(`${uid}-cleaned`)?.focus();
	}

	/** Back to your own words: focus goes to Clean up, as the button that was pressed is gone. */
	async function focusCleanup() {
		await tick();
		document.getElementById(`${uid}-cleanup`)?.focus();
	}

	/** Opens Mark changes; a docked box closes first so the image is clear. */
	function startMarking() {
		if (docked) setOpen(false);
		c.marking = true;
	}

	let applying = $state(false);
	/** The Clean up and Plan image explanation is showing. */
	let aboutShown = $state(false);
	const canAct = $derived(!busy && c.text.trim() !== '' && c.session.target !== '');
	/** The box asks for marks or holds marked changes: nothing to type, so the collapsed bar is a status line, not a text box. */
	const barStatus = $derived(c.cleaning !== null || (current !== null && (marks !== null || gated)));
	/**
	 * What the collapsed bar reads: the marked changes or what to mark (marked changes never send the text), else your
	 * unsent text or what the text box asks.
	 */
	const barText = $derived(
		c.cleaning
			? `Clean up has ${plural(c.cleaning.reply.questions.length, 'question')} for you`
			: current && marks
			? `${plural(marks.length, 'marked change')} on #${current.seq}`
			: current && gated
				? `Mark what to change on #${current.seq}`
				: c.text.trim() || (current ? `Say what to change in the whole of #${current.seq}` : 'Describe the image you want')
	);
	/**
	 * Before the first image, long text you typed or pasted must be planned rather than sent as it is.
	 * Text that Plan or Clean up wrote, or that was sent before, is never held back, whatever its length.
	 */
	const locked = $derived(!current && !c.cleaned && !c.planned && !c.retried && c.text.trim().length >= PLAN_THRESHOLD);
	/** Why marked changes can't be sent yet, or empty when they can. */
	const touchBlock = $derived.by(() => {
		if (!marks) return '';
		if (!markedSendable(next)) return 'This image model takes only one image: choose another to send marked changes';
		const missing = missingNotes(marks);
		return missing.length ? `Say what to change in area ${missing.join(', ')}` : '';
	});
	const canSend = $derived(marks ? !busy && c.session.target !== '' && readyToSend(marks) && touchBlock === '' : canAct && !locked && !gated);
	/** The first-use question about Clean up's model is open; its answer is then the primary action. */
	const choosingCleanup = $derived(c.choosingCleanup && studio.asksCleanupModel(c));
	const cleanupChoice = $derived(studio.cleanupModelOf(c));
	const cleanupInfo = $derived(cleanupOptions.find((m) => m.id === cleanupChoice));
	const cleanupFree = $derived(cleanupInfo ? cleanupInfo.free : cleanupChoice.endsWith(':free'));
	const planChoice = $derived(c.session.planModel || PLAN_CHAIN[0]);
	const planInfo = $derived(planOptions.find((m) => m.id === planChoice));
	const planFree = $derived(planInfo ? planInfo.free : planChoice.endsWith(':free'));
	/** What Clean up and Plan image do, with the models they use. */
	const about = $derived.by(() => {
		const cleanup = priceTagged(shortName(cleanupChoice), cleanupFree);
		const plan = priceTagged(shortName(planChoice), planFree);
		if (current) return `Clean up rewrites your message with ${cleanup}, asking about anything unclear first. It sends nothing.`;
		const planning = `Plan image asks about your idea with ${plan} and writes a prompt.`;
		return locked ? `${planning} It sends nothing.` : `Clean up rewrites your message with ${cleanup}, asking about anything unclear first. ${planning} Neither sends anything.`;
	});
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
			r.references.map((x) => ({ id: x.id, label: x.label, src: thumbUrl(x.path, x.id), from: r.name, source: { recipe: r.id } as CandidateSource }))
		);
		// A reference's id is the checksum of its file, which its thumbnail is stored under.
		const fromBoard = c.boardRefs.map((r) => ({ id: r.id, label: r.label, src: r.preview || thumbUrl(r.path, r.id), from: '', source: 'board' as CandidateSource }));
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
	/** Which picture each image number in the text or the marks' notes is, in the order they are sent. */
	const imageKey = $derived(
		mentionedImages(marks ? marks.map((m) => m.note) : [c.text]).map((n) => {
			const s = next.sent.find((x) => x.badge === n);
			if (!s) return { n, label: 'not attached', src: null };
			const seq = next.working?.item.seq;
			const thumb = next.working ? thumbOf(next.working.item) : null;
			if (s.source === 'working') return { n, label: `#${seq}, being changed`, src: thumb };
			if (s.source === 'guide') return { n, label: `#${seq} with your marks`, src: thumb };
			return { n, label: s.label || 'reference', src: refPills.find((p) => p.id === s.id)?.src ?? null };
		})
	);
	/** The recipes' references, switched on and off in the Recipes group (the board holds only images you added). */
	const recipeRefs = $derived(refPills.filter((p) => p.source !== 'board'));
	/** The line's groups: empty ones are left out. */
	const sections = $derived.by(() => {
		const list: ContextSection[] = [];
		const rs = c.session.recipes;
		if (rs.length) list.push({ key: 'recipes', title: 'Recipes', icon: 'recipe', label: plural(rs.length, 'recipe'), content: recipesGroup });
		const board = refPills.filter((p) => p.source === 'board');
		if (board.length && onshowrefs) {
			// The board's references, as the board shows them: the first few sent as small thumbnails, then the count.
			const on = board.filter((p) => p.on);
			list.push({ key: 'refs', title: 'References', label: `${on.length} of ${board.length} references`, on: on.length > 0, thumbs: on.slice(0, 3).map((p) => p.src), go: onshowrefs });
		}
		return list;
	});
	const shortName = (id: string) => [...cleanupOptions, ...planOptions].find((m) => m.id === id)?.name ?? shortModel(id);

	/** Stops the cleanup, unless it started a moment ago: then the press is the second half of a double-click on Clean up. */
	function stopCleanup() {
		if (Date.now() - (c.startedAt ?? 0) >= 500) c.stop();
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			if (canSend) sendOrAsk();
		}
	}
</script>

<!-- Escape collapses a docked box; the dimmed page above it does the same on a tap (see .scrim). -->
<div class="composer" role="presentation" onkeydown={(e) => docked && !hidden && e.key === 'Escape' && !e.defaultPrevented && setOpen(false)}>
	{#if docked && !hidden}
		<!-- The dimmed page above the open box: a tap here only collapses the box. Keyboard users have Escape and the box's own Hide. -->
		<div class="scrim" aria-hidden="true" onclick={() => setOpen(false)}></div>
	{/if}
	{#if hidden}
		<!--
			Collapsed, the whole bar opens the box. Where you type, it looks like the text box it opens, with Stop beside it
			while Clean up runs; where the box asks for marks or holds marked changes, it reads as a status line.
		-->
		<div class="bar-row">
			<button class={['bar', barStatus && 'status']} type="button" aria-expanded="false" aria-controls="{uid}-body" onclick={expand}>
				<span class="bar-thumb">{#if next.working}{@const t = thumbOf(next.working.item)}{#if t}<img src={t} alt="" />{/if}{:else}<Icon name="plus" size={14} />{/if}</span>
				<span class="bar-field">
					{#if barStatus}<Icon name="edit" size={16} />{/if}
					<span class="bar-text">{barText}</span>
				</span>
				<span class="bar-toggle"><Icon name="up" size={16} /></span>
				<span class="visually-hidden">, show message box</span>
			</button>
			{#if c.busy === 'cleanup'}{@render cleanupButton(false, true)}{/if}
		</div>
	{:else}
	<div class={['composer-head', 'open']}>
		<WorkingOn
			working={next.working
				? { seq: next.working.item.seq, thumb: thumbOf(next.working.item), mode: marks ? 'marked edits' : gated ? 'mark changes' : next.restyle ? `restyling with ${next.restyle.name}` : 'whole image' }
				: null}
			groups={workGroups}
			current={next.working?.item.uid ?? null}
			disabled={fixed}
			onwork={(id) => {
				const item = c.items.find((i) => i.uid === id);
				if (item) workOn(studio, c, item);
			}}
			onnewshot={next.working ? () => newShot(studio, c) : undefined}
		>
			{#snippet toggle()}
				<IconButton icon="down" label="Hide message box" expanded={true} controls="{uid}-body" onclick={() => setOpen(false)} />
			{/snippet}
		</WorkingOn>
	</div>
	{/if}
	<div class="collapsible composer-body" id="{uid}-body" hidden={hidden}>
		<!-- Marked changes send the references switched on here; a recipe applied now would restyle, which marks can't. -->
		<ContextLine
			label="What the next message uses"
			{sections}
			action={!marks && !c.session.recipes.length && studio.recipes.length ? { label: 'Apply recipe…', onclick: () => (applying = true) } : undefined}
			closeKey={c.chat.length}
			disabled={fixed}
		/>
		{#if marks && current && !c.cleaning}
			<MarksPanel
				{marks}
				seq={current.seq}
				disabled={busy}
				onmark={() => (c.marking = true)}
				onclear={() => setMarks(studio, c, [])}
				onsend={sendNow}
				cansend={canSend}
				block={touchBlock}
				refs={next.sent.filter((r) => r.source !== 'working' && r.source !== 'guide').length}
				generating={c.busy === 'generate' ? elapsed : null}
				held={c.held !== null}
				choosing={choosingCleanup}
				cleaned={cleanedLine}
				key={marksKey}
				notice={choiceNotice}
				cleanup={marksCleanup}
			/>
		{/if}

		{#if c.cleaning}
			<CleanupQuestions {c} cleaning={c.cleaning} {elapsed} onsend={settleAndSend} onnext={cleanupEnded} onstop={focusCleanup} />
			<FallbackNotice {c} />
		{:else if c.planning}
			<Plan {c} plan={c.planning} {elapsed} />
			<FallbackNotice {c} />
		{:else if marks}
			<FallbackNotice {c} />
		{:else if gated && current}
			<div class="ask-wrap">
				<div class="ask-row">
					<p class="ask">Mark the areas to change on #{current.seq}. For the whole image, see Advanced.</p>
					<button class="btn primary ask-btn" type="button" data-track="mark_changes" disabled={busy} onclick={startMarking}><Icon name="edit" size={16} />Mark changes</button>
				</div>
			</div>
			<FallbackNotice {c} />
		{:else}
			<label class="visually-hidden" for="{uid}-message">Message</label>
			<textarea
				id="{uid}-message"
				bind:value={c.text}
				rows="3"
				placeholder={current
					? `Say what to change in the whole of #${current.seq}`
					: 'e.g. a red fox curled up in snow at dusk, woodblock print style, or paste a longer story to plan from'}
				aria-describedby="{current ? `${uid}-redraws ` : ''}{uid}-send-hint {uid}-cleanup-hint"
				{@attach focusWhenChosen}
				oninput={() => schedulePreview(studio, c)}
				{onkeydown}
			></textarea>
			<ImageKey images={imageKey} />
			{#if current}
				{@const warn = redrawn >= REDRAW_WARN}
				<p class="redraws">
					<span class={{ warn }} id="{uid}-redraws">
						{#if warn}
							#{current.seq} has been redrawn {plural(redrawn, 'time')}; quality is dropping. Mark changes keeps the rest exactly.
						{:else}
							Redraws the whole picture. #{current.seq} {redrawn ? `has been redrawn ${plural(redrawn, 'time')}` : "hasn't been redrawn yet"}.
						{/if}
					</span>
				</p>
			{/if}
			{#if c.cleaned}
				{@render cleanedLine()}
			{:else if c.planned}
				<p class="cleaned">
					<span>Planned with {shortName(c.planned.model)}.</span>
					<button class="link" type="button" data-track="undo_plan" disabled={busy} onclick={() => undoPlan(studio, c)}>Undo plan</button>
				</p>
			{/if}
			{#if c.retried}
				{@const r = c.retried}
				<p class="cleaned">
					<span>From {r.seq ? `#${r.seq}, made with` : 'an earlier message, sent to'} {studio.models.find((m) => m.id === r.model)?.name ?? shortModel(r.model)}.</span>
					<button class="link" id="{uid}-change-model" type="button" data-track="change_model" disabled={busy} onclick={() => details?.openModel(!docked)}>Change model</button>
					<button class="link" type="button" data-track="undo_try_again" disabled={busy} onclick={() => undoTryAgain(studio, c)}>Undo</button>
				</p>
			{/if}
			{#if locked}
				<p class="lock" id="{uid}-lock">
					Long text ({c.text.trim().length.toLocaleString()} characters): plan the image first, so the image model gets a focused prompt.
				</p>
			{/if}
			{@render choiceNotice()}
			<FallbackNotice {c} />
			<div class="send-row">
				<span class="hint-row">
					<span class="hint" id="{uid}-send-hint">{locked ? 'Plan the image to send it' : 'Ctrl+Enter sends'}</span>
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
					<span class="visually-hidden" id="{uid}-cleanup-hint">{about}</span>
				</span>
				<span class="buttons">
					{#if current}
						{@render cleanupButton(false)}
					{:else if locked}
						<button class="btn" type="button" data-track="plan_prompt" disabled={!canAct} aria-describedby="{uid}-lock" onclick={() => startPlan(studio, c)}>
							{#if c.busy === 'plan'}<Progress label="Planning" seconds={elapsed} />{:else}Plan image{/if}
						</button>
					{:else}
						<span class="split">
							{@render cleanupButton(true)}
							<DropdownMenu.Root>
								<DropdownMenu.Trigger disabled={!canAct}>
									{#snippet child({ props })}
										<Tip text="Other ways to write the prompt"><button {...props} data-track="prompt_options" class="btn split-toggle" aria-label="Other ways to write the prompt"><Icon name="down" size={16} /></button></Tip>
									{/snippet}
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
					<button class={['btn send', { primary: !c.held && !choosingCleanup }]} type="button" data-track="send" disabled={!canSend} onclick={sendOrAsk}>
						{#if c.busy === 'generate'}<Progress label="Generating" seconds={elapsed} />{:else}Send{/if}
					</button>
				</span>
			</div>
		{/if}

		{#if !c.cleaning}
			<RequestDetails bind:this={details} {c} {maxRefs} {cleanupOptions} {planOptions} onwholechosen={() => document.getElementById(`${uid}-message`)?.focus()} />
		{/if}
	</div>
</div>

{#if applying}
	<ApplyRecipeDialog {c} onclose={() => (applying = false)} />
{/if}
{#if askingShape}
	<NewImageShapeDialog {c} onsend={sendNow} onclose={() => (askingShape = false)} />
{/if}

<!--
	Clean up, which reads Stop while a cleanup runs; the split version also shows Plan image's progress. One element
	for both, so keyboard focus stays on it after Stop.
-->
{#snippet cleanupButton(split: boolean, inBar = false)}
	{@const running = c.busy === 'cleanup'}
	<button
		class={['btn', split && 'split-main']}
		type="button"
		id={inBar ? undefined : `${uid}-cleanup`}
		data-track="clean_up"
		aria-label={running ? 'Stop clean up' : undefined}
		disabled={!running && !(marks ? canSend : canAct)}
		onclick={async () => (running ? stopCleanup() : cleanupEnded(await cleanUp(studio, c)))}
	>
		{#if running}<Progress label="Stop" seconds={elapsed} />{:else if split && c.busy === 'plan'}<Progress label="Planning" seconds={elapsed} />{:else}Clean up{/if}
	</button>
{/snippet}

{#snippet marksCleanup()}{@render cleanupButton(false)}{/snippet}

{#snippet marksKey()}<ImageKey images={imageKey} />{/snippet}

{#snippet choiceNotice()}
	<CleanupChoiceNotice {c} onchoose={async (choice) => cleanupEnded(await chooseCleanup(studio, c, choice))} />
{/snippet}

<!-- Who cleaned up the text or the notes, for how much, and the way back. -->
{#snippet cleanedLine()}
	{#if c.cleaned}
		<p class="cleaned">
			<span id="{uid}-cleaned" tabindex="-1">
				Cleaned up by {shortName(c.cleaned.model)}{c.cleaned.costUsd ? `, ${formatUsd(c.cleaned.costUsd)}` : ''}.
				{#if c.cleaned.shape}Shape set to {c.cleaned.shape}.{/if}
			</span>
			<button class="link" type="button" data-track="undo_cleanup" disabled={busy} onclick={() => (undoCleanup(studio, c), focusCleanup())}>Undo cleanup</button>
		</p>
	{/if}
{/snippet}

{#snippet recipesGroup()}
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
		{#if studio.recipes.length && !marks}
			<button class="btn small apply" type="button" data-track="apply_recipe" disabled={busy} onclick={() => (applying = true)}><Icon name="recipe" size={14} />Apply recipe…</button>
		{/if}
	</span>
	{#if recipeRefs.length}
		<ul class="recipe-refs" aria-label="The recipes' references">
			{#each recipeRefs as r (r.key)}
				<li class={{ unsent: !r.on }}>
					<img src={r.src} alt="" />
					<span class="rr-name"><span class="label">{r.label}</span> <span class="from">{r.from}</span></span>
					<span class="rr-state">{!r.on ? 'Not sent' : r.dropped ? 'Not sent: over the limit' : r.tip.replace('Sent as ', '')}</span>
					<label class="rr-send"><input type="checkbox" checked={r.on} disabled={busy} onchange={() => toggleRef(studio, c, r.id)} />Send<span class="visually-hidden"> {r.label} with messages</span></label>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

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
	/* A grid item: without min-width its bar's full text length sets its least width, and a long one pushes past the window. */
	.bar-row {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-width: 0;
	}
	.bar-row > .btn {
		flex: none;
	}
	/* Collapsed: one button the width of the box, shaped like the text box it opens. */
	.bar {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		width: 100%;
		/* A grid item: without this its text's full length sets its least width, and a long one pushes past the window. */
		min-width: 0;
		min-height: 48px;
		padding: 0;
		font: inherit;
		color: var(--text-2);
		text-align: left;
		background: none;
		border: 0;
		cursor: text;
	}
	.bar:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.bar-thumb {
		display: grid;
		place-items: center;
		flex: none;
		width: 32px;
		height: 32px;
		overflow: hidden;
		color: var(--text-2);
		background: var(--surface-2);
		border-radius: var(--r-thumb);
	}
	.bar-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.bar-field {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		flex: 1;
		min-width: 0;
		padding: var(--s-2) var(--s-3);
		background: var(--surface);
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
	.bar-text {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* Drawn like the open box's Hide button (IconButton), so the toggle looks the same both ways; the whole bar is the button. */
	.bar-toggle {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 32px;
		height: 32px;
		color: var(--text-2);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
	}
	.bar:hover .bar-toggle {
		color: var(--text);
		border-color: var(--control);
	}
	.bar:not(.status):hover .bar-field {
		border-color: var(--accent);
	}
	/* Nothing to type: a status line rather than a text box, up to two lines. */
	.bar.status {
		cursor: pointer;
	}
	.status .bar-field {
		padding-inline: 0;
		color: var(--text);
		background: none;
		border: 0;
	}
	.status .bar-text {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		white-space: normal;
	}
	.bar.status:hover .bar-text {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	/* The page above a docked box while it is open: dimmed, and a tap on it collapses the box. It sits under the
	   dock's own contents (the dock raises itself over the session bar while this is there). */
	.scrim {
		position: fixed;
		inset: 0;
		z-index: -1;
		background: var(--backdrop);
		animation: fade-in 150ms ease-out;
	}
	@media (prefers-reduced-motion: reduce) {
		.scrim {
			animation: none;
		}
	}
	@keyframes fade-in {
		from {
			opacity: 0;
		}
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
	/* A recipe's references, one row each: picture, name and recipe, what it is sent as, and Send. */
	.recipe-refs {
		display: grid;
		gap: var(--s-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.recipe-refs li {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr) auto auto;
		align-items: center;
		gap: var(--s-2);
		font-size: var(--step--1);
	}
	.recipe-refs img {
		width: 28px;
		height: 28px;
		object-fit: cover;
		border-radius: var(--r-thumb);
	}
	.recipe-refs .unsent img {
		opacity: 0.45;
	}
	.rr-name {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.rr-name .from,
	.rr-state {
		color: var(--text-2);
	}
	.rr-state {
		font-family: var(--font-mono);
		font-size: var(--step--2);
	}
	.rr-send {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		min-height: var(--target-min);
		cursor: pointer;
	}
	.rr-send input {
		margin: 0;
	}
	.hint {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	/* The line and Mark changes: side by side when the box is wide enough, stacked with a full-width button when not.
	   It follows the box's own width, which is a rail on wide screens and the whole screen on phones. */
	.ask-wrap {
		container-type: inline-size;
	}
	.ask-row {
		display: flex;
		flex-direction: column;
		gap: var(--s-3);
	}
	.ask {
		color: var(--text-2);
	}
	.ask-btn {
		justify-content: center;
	}
	@container (min-width: 24rem) {
		.ask-row {
			flex-direction: row;
			align-items: center;
		}
		.ask {
			flex: 1;
			min-width: 0;
		}
		.ask-btn {
			flex: none;
		}
	}
	.redraws {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--s-1) var(--s-3);
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.warn {
		color: var(--danger);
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
		min-height: var(--target-min);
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
	.chip-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1);
	}
	.from {
		font-weight: 400;
	}
</style>
