<script lang="ts">
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { shortModel } from '#lib/client/format.ts';
	import { libUrl, thumbUrl } from '#lib/client/library-image.ts';
	import { DropdownMenu } from 'bits-ui';
	import { CLEANUP_CHAIN, PLAN_CHAIN, PLAN_THRESHOLD } from '#lib/config.ts';
	import type { CandidateSource } from '#lib/request-plan.ts';
	import { shotGroups } from '#lib/series.ts';
	import type { CleanupModelInfo, Recipe, SessionItem } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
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
		setRecipeOn,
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
	import WorkingOn from './WorkingOn.svelte';
	import ApplyRecipeDialog from '#lib/components/Session/ApplyRecipeDialog/index.ts';
	import UpdateRecipeDialog from '#lib/components/Session/UpdateRecipeDialog/index.ts';

	/** The box for the next message: its recipes, references and Keep, the text, Clean up (or Plan image) and Send, then the Details. */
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
	/** The saved recipe being updated from this session. */
	let updating = $state<Recipe | null>(null);
	const refs = $derived(c.boardRefs);
	const ticked = $derived(refs.filter((r) => !c.session.refsOff.includes(r.id)).length);
	const canAct = $derived(!busy && c.text.trim() !== '' && c.session.target !== '');
	/**
	 * Before the first image, long text you typed or pasted must be planned rather than sent as it is.
	 * Text that Plan or Clean up wrote is never held back, whatever its length.
	 */
	const locked = $derived(!current && !c.cleaned && !c.planned && c.text.trim().length >= PLAN_THRESHOLD);
	const canSend = $derived(canAct && !locked);
	const cleanupChoice = $derived(c.session.cleanupModel || CLEANUP_CHAIN[0]);
	const cleanupInfo = $derived(cleanupOptions.find((m) => m.id === cleanupChoice));
	const cleanupFree = $derived(cleanupInfo ? cleanupInfo.free : cleanupChoice.endsWith(':free'));
	const planChoice = $derived(c.session.planModel || PLAN_CHAIN[0]);
	const planInfo = $derived(planOptions.find((m) => m.id === planChoice));
	const planFree = $derived(planInfo ? planInfo.free : planChoice.endsWith(':free'));
	/** What the next message works on, keeps and sends, as the request will be built. */
	const next = $derived(studio.nextMessage(c));
	const thumbOf = (item: SessionItem) => thumbUrl(item.files[0], item.sha256[0]) ?? null;
	/** The Change list: grouped by shot, the working image's shot first, once the session has more than one shot. */
	const workGroups = $derived.by(() => {
		const toItem = (i: SessionItem) => ({ uid: i.uid, seq: i.seq, parentSeq: i.parentSeq, thumb: thumbOf(i) });
		const shots = shotGroups(c.items, next.working?.item.uid ?? null);
		if (shots.length < 2) return [{ heading: 'Work on, newest first', items: [...c.items].reverse().map(toItem) }];
		return shots.map((g) => ({ heading: `Shot ${g.number}${g.current ? ' (working on)' : ''}`, items: g.items.map(toItem) }));
	});
	/** Each recipe in the session with its references as the next message treats them: ticked, numbered, or over the limit. */
	const recipeChips = $derived(
		c.session.recipes.map((r) => {
			const mine = (x: { source: CandidateSource }) => typeof x.source === 'object' && x.source.recipe === r.id;
			return {
				recipe: r,
				/** The recipe as saved in the library, or undefined when it is gone or in the trash. */
				saved: studio.recipes.find((x) => x.id === r.id),
				refs: r.references.map((x) => ({
					id: x.id,
					label: x.label,
					path: x.path,
					on: !c.session.refsOff.includes(x.id),
					badge: next.sent.find((s) => s.id === x.id && mine(s))?.badge ?? null,
					dropped: next.dropped.some((d) => d.id === x.id && mine(d))
				}))
			};
		})
	);
	const shortName = (id: string) => [...cleanupOptions, ...planOptions].find((m) => m.id === id)?.name ?? shortModel(id);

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
		{#if c.items.length}
			<WorkingOn
				working={next.working ? { seq: next.working.item.seq, thumb: thumbOf(next.working.item), mode: next.working.inPlace ? 'editing' : 'redrawing' } : null}
				groups={workGroups}
				current={next.working?.item.uid ?? null}
				keep={next.lines.map((l) => ({ label: l.label, source: l.sourceName }))}
				refs={next.sent.map((r) => ({ badge: r.badge, label: r.name }))}
				dropped={next.dropped.map((r) => ({ label: r.name }))}
				disabled={busy}
				onwork={(id) => {
					const item = c.items.find((i) => i.uid === id);
					if (item) workOn(studio, c, item);
				}}
				onnewshot={next.working ? () => newShot(studio, c) : undefined}
			/>
		{/if}
		{#if recipeChips.length || studio.recipes.length}
			<div class="recipes" role="group" aria-label="Recipes in this session">
				{#each recipeChips as rc (rc.recipe.id)}
					<RecipeChip
						recipe={rc.recipe}
						refs={rc.refs}
						max={maxRefs}
						disabled={busy}
						ontoggle={(on) => setRecipeOn(studio, c, rc.recipe.id, on)}
						onremove={() => removeRecipe(studio, c, rc.recipe.id)}
						onref={(id) => toggleRef(studio, c, id)}
						newer={rc.saved && rc.saved.version > rc.recipe.version ? rc.saved.version : null}
						onusenewer={() => rc.saved && useRecipeVersion(studio, c, rc.saved)}
						onupdate={rc.saved && c.saved ? () => (updating = rc.saved ?? null) : null}
					/>
				{/each}
				{#if studio.recipes.length}
					<button class="btn small apply" type="button" disabled={busy} onclick={() => (applying = true)}><Icon name="recipe" size={14} />Apply recipe…</button>
				{/if}
			</div>
		{/if}
		{#if refs.length}
			<div class="chips" role="group" aria-labelledby="{uid}-refs-h">
				<span class="chips-h" id="{uid}-refs-h">References for this message <span class="mono hint">{ticked}/{refs.length}</span></span>
				<span class="chip-list">
					{#each refs as r (r.id)}
						{@const on = !c.session.refsOff.includes(r.id)}
						<button class="chip ref" type="button" aria-pressed={on} disabled={busy} onclick={() => toggleRef(studio, c, r.id)}>
							<img src={r.preview || libUrl(r.path)} alt="" />{r.label}
						</button>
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

		{#if c.planning}
			<Plan {c} plan={c.planning} {elapsed} />
			<FallbackNotice {c} />
		{:else}
			<label class="visually-hidden" for="{uid}-message">Message</label>
			<textarea
				id="{uid}-message"
				bind:value={c.text}
				rows="3"
				placeholder={current ? `What should change in #${current.seq}?` : 'e.g. a red fox curled up in snow at dusk, woodblock print style, or paste a longer story to plan from'}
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
				<span class="hint" id="{uid}-send-hint">{locked ? 'Plan the image to send it' : 'Ctrl+Enter sends'}</span>
				<span class="buttons">
					{#if current}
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
			<p class="hint" id="{uid}-cleanup-hint">
				{#if current}
					Clean up rewrites your message with {shortName(cleanupChoice)} ({cleanupFree ? 'free' : 'paid'}) and sends nothing.
				{:else}
					{#if !locked}Clean up rewrites your message with {shortName(cleanupChoice)} ({cleanupFree ? 'free' : 'paid'}).{/if}
					Plan image asks about your idea with {shortName(planChoice)} ({planFree ? 'free' : 'paid'}) and writes a prompt. Neither sends anything.
				{/if}
			</p>
		{/if}

		<RequestDetails {c} {maxRefs} {cleanupOptions} {planOptions} />
	</div>
</div>

{#if applying}
	<ApplyRecipeDialog {c} onclose={() => (applying = false)} />
{/if}
{#if updating}
	<UpdateRecipeDialog {c} recipe={updating} onclose={() => (updating = null)} />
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
		justify-self: start;
		gap: var(--s-1);
	}
	.recipes {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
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
