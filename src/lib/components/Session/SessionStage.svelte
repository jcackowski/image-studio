<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { DropdownMenu } from 'bits-ui';
	import { costLabel, plural, settingsLabel, shortModel } from '#lib/client/format.ts';
	import { RESULT_DRAG_TYPE } from '#lib/client/drag.ts';
	import { isDamaged, libUrl, openImage, thumbUrl } from '#lib/client/library-image.ts';
	import { resultAlt } from '#lib/prompt.ts';
	import { getPortal } from '#lib/client/portal.ts';
	import { Collapsible } from '#lib/client/collapse.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import { shotGroups, shotOpen } from '#lib/series.ts';
	import { Zoom } from '#lib/client/zoom.svelte.ts';
	import type { Spend } from '#lib/client/session-spend.svelte.ts';
	import type { SessionItem } from '#lib/types.ts';
	import WorkOnButton from './WorkOnButton.svelte';
	import DownloadDialog from './DownloadDialog/index.ts';

	/**
	 * A session's shown image, large; then its outputs as numbered frames, newest first, in a tray for each
	 * shot (the working image's shot first); then `children` (the references board). Once there is more than one, each
	 * shot opens and closes: unless the user chose, only the shots with the working and the shown image are open.
	 *
	 * The stage shows the working image (the one the next message changes: accent edge, and Working on) unless
	 * another is being viewed, which has Work on this instead. The stage's own width sets the layout (container
	 * queries, so it looks the same at the same width on any screen): a roomy stage has Work on this and the buttons
	 * (Mark changes, Open in new tab, Download, Zoom out and in, Delete) in a bar above the image, labelled once there
	 * is room, and the caption with Previous and Next under it; a compact one has one bar under the image with a menu
	 * (Open in new tab, Download…, Zoom in and out, Delete), Mark changes, the number, its position and Previous and Next,
	 * and Work on this on the image's top left corner (a blue check on the working image). Delete asks first
	 * (`ondelete`). Previous and Next, the left and right arrow keys while focus is on the stage, and a sideways swipe
	 * on the image at fit (touch or pen) step through the outputs' order without changing the working image, looping
	 * from the last image back to the first and the other way. Clicking anywhere on the stage focuses it, so the arrow
	 * keys step from there. The image zooms: pinch, double-tap, Ctrl+wheel, or Zoom in and Zoom out; once zoomed in, a
	 * drag moves it. `part` 'image' (phones) makes the image fill the space it is given.
	 */
	interface Props {
		items: SessionItem[];
		/** The image the next message works on. */
		current: SessionItem | null;
		/** The image on the stage: the one being viewed, else `current`. */
		shown: SessionItem | null;
		busy: boolean;
		/** Makes an image the one the next message works on. */
		onworkon: (item: SessionItem) => void;
		/** Puts an image on a references board: this session's, another's or a new one's. */
		onuseelsewhere: (item: SessionItem) => void;
		/** Moves an image to the trash, after asking. */
		ondelete: (item: SessionItem) => void;
		/** Shows an image on the stage; null goes back to the working image. */
		onview: (item: SessionItem | null) => void;
		/** The shots the user opened (true) or closed (false), by shot id; the others follow the shown image. */
		shotChoices: Readonly<Record<string, boolean>>;
		/** Opens or closes a shot. */
		onshot: (shot: string, open: boolean) => void;
		/** How many areas are marked on the current image for the next message. */
		marked: number;
		/** Opens Mark changes for the current image. */
		onmark: () => void;
		/** Image files picked or dropped on the empty stage, to start from as the session's next image. */
		onimport: (files: File[]) => void;
		/** What the session has cost (see spendOf), shown with the outputs; undefined until read. */
		spent?: Spend;
		/**
		 * What to show: everything (the image, the outputs, then `children`), the image alone filling its space (phones),
		 * or the outputs alone, without their heading (a phone sheet).
		 */
		part?: 'all' | 'image' | 'outputs';
		children?: Snippet;
	}

	let { items, current, shown, busy, onworkon, onuseelsewhere, ondelete, onview, shotChoices, onshot, marked, onmark, onimport, spent, part = 'all', children }: Props = $props();

	const outputs = new Collapsible('outputs-collapsed');
	const uid = $props.id();
	/** The phone sheet the outputs are in, if any, so a card's menu opens in front of it. */
	const portal = getPortal();

	/** Newest first within each shot, so the latest image is leftmost. */
	const shots = $derived(shotGroups(items, current?.uid ?? null));
	/** Every image in the outputs' order, for stepping. */
	const order = $derived(shots.flatMap((s) => s.items));
	const index = $derived(shown ? order.findIndex((x) => x.uid === shown.uid) : -1);
	const stepping = $derived(order.length > 1 && index >= 0);
	/** The stage shows the working image (rather than one only being viewed). */
	const working = $derived(shown !== null && shown.uid === current?.uid);

	function dragStart(e: DragEvent, item: SessionItem) {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData(RESULT_DRAG_TYPE, item.uid);
		e.dataTransfer.effectAllowed = 'copy';
	}

	/** The image `by` steps from the shown one, looping from the last back to the first and the other way. */
	function neighbour(by: -1 | 1): SessionItem | null {
		return index < 0 || order.length < 2 ? null : order[(index + by + order.length) % order.length];
	}

	function step(by: -1 | 1) {
		const to = neighbour(by);
		if (to) onview(to);
	}

	/** What the session has cost, in words: "at least" when some calls reported no cost. */
	const spentText = $derived(spent ? `${spent.unpriced ? 'at least ' : ''}${costLabel(spent.usd)} spent` : '');
	const SPENT_TIP = 'Every image made in this session, deleted ones too, and the calls made for it behind the scenes (Clean up, Plan, naming)';

	/** The last image the stage finished loading, shown while the next one is still being read, so paging never blanks. */
	let held = $state<string | undefined>();

	/** The last loaded image's measured width over height; not state, only read when the next image's zoom starts. */
	let lastAspect: number | undefined;

	/**
	 * The shape to start an image at before it loads: the one it was made at (its settings' "16:9"), or the last
	 * image's measured shape when that is within a few percent of it, since models round sizes (16:9 comes back as
	 * 1376 by 768), so stepping between images of one shape doesn't move the page by a pixel or two.
	 */
	function startAspect(item: SessionItem): number | undefined {
		const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(item.settings.aspect_ratio ?? '');
		const made = m ? Number(m[1]) / Number(m[2]) : undefined;
		if (made === undefined) return lastAspect;
		return lastAspect !== undefined && Math.abs(lastAspect / made - 1) < 0.03 ? lastAspect : made;
	}

	let fileInput = $state<HTMLInputElement>();
	let dropZone = $state<HTMLElement>();
	/** Image files are being dragged over the empty stage. */
	let dragging = $state(false);

	const hasFiles = (e: DragEvent) => !busy && (e.dataTransfer?.types ?? []).includes('Files');

	function dragOver(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
		dragging = true;
	}

	function dropFiles(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		dragging = false;
		const files = [...(e.dataTransfer?.files ?? [])];
		if (files.length) onimport(files);
	}

	function pickFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		if (input.files?.length) onimport([...input.files]);
		input.value = '';
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		step(e.key === 'ArrowLeft' ? -1 : 1);
	}

	/** Zoom for the shown image; another image starts again at fit, in the shape it was made at. */
	const zoom = $derived(new Zoom({ doubleTap: true, pan: 'drag', aspect: shown ? startAspect(shown) : undefined }));

	/** The image fills the space it is given (phones), instead of keeping its own shape. */
	const fill = $derived(part === 'image');

	/**
	 * A sideways swipe on the image at fit with a finger or pen steps: towards the left for the next image, as in the
	 * outputs. A zoomed image pans instead, and a second finger makes it a pinch.
	 */
	function swipe(el: HTMLElement) {
		let start: { id: number; x: number; y: number } | null = null;
		const down = (e: PointerEvent) => {
			start = e.pointerType !== 'mouse' && e.isPrimary && !zoom.zoomed ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
		};
		const up = (e: PointerEvent) => {
			if (!start || e.pointerId !== start.id) return;
			const dx = e.clientX - start.x;
			const dy = e.clientY - start.y;
			start = null;
			if (zoom.zoomed || zoom.pinching) return;
			if (Math.abs(dx) >= 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
		};
		const cancel = () => (start = null);
		el.addEventListener('pointerdown', down);
		el.addEventListener('pointerup', up);
		el.addEventListener('pointercancel', cancel);
		return () => {
			el.removeEventListener('pointerdown', down);
			el.removeEventListener('pointerup', up);
			el.removeEventListener('pointercancel', cancel);
		};
	}

	function measure(e: Event, z: Zoom) {
		const img = e.currentTarget as HTMLImageElement;
		held = img.src;
		lastAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
		z.aspect = lastAspect;
	}

	/** Work on this on the image's corner: the button goes once pressed, so focus moves to the stage. */
	async function workOnFromCorner(item: SessionItem) {
		onworkon(item);
		await tick();
		document.getElementById(`${uid}-stage`)?.focus();
	}

	/** Work on this on a card: its shot moves to the top, which can drop focus, so it goes back to the card. */
	async function workOnFromCard(item: SessionItem) {
		onworkon(item);
		await tick();
		if (document.activeElement === document.body) document.getElementById(`frame-${item.uid}`)?.focus();
	}

	function open(item: SessionItem) {
		openImage(item.files[0], item.sha256[0]).catch(() => {});
	}

	/** The image whose Download dialog is open. */
	let downloading = $state<SessionItem | null>(null);
</script>

{#if part !== 'outputs'}
<!-- The arrow keys step while focus is anywhere on the stage. It takes focus from a click (tabindex -1) but isn't a
     tab stop: keyboard users reach it through its buttons. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class={['panel', 'stage', { fill }]} id="{uid}-stage" aria-labelledby="{uid}-stage-h" tabindex="-1" data-stage aria-keyshortcuts={stepping ? 'ArrowLeft ArrowRight' : undefined} {onkeydown}>
	<h2 id="{uid}-stage-h" class="visually-hidden">{working || !shown ? 'Current image' : `Viewing image #${shown.seq}`}</h2>
	{#if shown}
		{@const url = libUrl(shown.files[0], shown.sha256[0])}
		{@const src = url ?? held}
		{@const damaged = isDamaged(shown.files[0])}
		<!-- The images either side start loading now, so stepping to them shows them straight away. -->
		{#each [neighbour(-1), neighbour(1)] as near, i (i)}{#if near}{void libUrl(near.files[0], near.sha256[0])}{/if}{/each}
		<!-- Both arrangements are here; the stage's own width picks one (see the container queries below). -->
		<div class="stage-bar roomy">
			{@render workOn(damaged)}
			<div class="bar-actions">
				{#if working && !damaged}{@render markButton()}{/if}
				{#if !damaged}
					<Tip text="Open in new tab" class="labelled"><button class="btn small bar-btn" type="button" data-track="open_image_tab" onclick={() => open(shown)}><Icon name="external" size={16} /><span class="bar-label">Open in new tab</span></button></Tip>
					{#if url}
						<Tip text="Download" class="labelled"><button class="btn small bar-btn" type="button" data-track="download_image" onclick={() => (downloading = shown)}><Icon name="download" size={16} /><span class="bar-label">Download</span></button></Tip>
						<span class="zoom-tools">
							<Tip text="Zoom out"><button class="btn small bar-btn" type="button" data-track="zoom_out" disabled={!zoom.zoomed} onclick={() => zoom.zoomOut()}><Icon name="zoom-out" size={16} /><span class="visually-hidden">Zoom out</span></button></Tip>
							<Tip text="Zoom in"><button class="btn small bar-btn" type="button" data-track="zoom_in" disabled={!zoom.canZoomIn} onclick={() => zoom.zoomIn()}><Icon name="zoom-in" size={16} /><span class="visually-hidden">Zoom in</span></button></Tip>
						</span>
					{/if}
				{/if}
				<span class="delete">
					<Tip text="Delete image #{shown.seq}">
						<button class="btn small bar-btn remove" type="button" data-track="delete_image" disabled={busy} onclick={() => ondelete(shown)}><Icon name="trash" size={16} /><span class="visually-hidden">Delete image #{shown.seq}</span></button>
					</Tip>
				</span>
			</div>
		</div>
		<div class={['big-wrap', { working }]} {@attach swipe}>
			{#if damaged}
				<div class="big damaged" role="img" aria-label="Image #{shown.seq}: damaged or incomplete"><p aria-hidden="true">This image is damaged or incomplete</p></div>
			{:else}
				{#if src}
					<div class={['big', 'zoom', { zoomed: zoom.zoomed, grabbing: zoom.grabbing }]} style:aspect-ratio={fill ? undefined : zoom.aspect} {@attach zoom.viewport}>
						<div class="zoom-box" style:width="{zoom.width}px" style:height="{zoom.height}px">
							<img
								{src}
								alt={resultAlt(shown)}
								draggable="false"
								onload={(e) => measure(e, zoom)}
							/>
						</div>
					</div>
				{:else}
					<div class="big"><span class="loading" role="img" aria-label={resultAlt(shown)}></span></div>
				{/if}
				<span class="visually-hidden">Image #{shown.seq}{working ? ', working on' : ''}</span>
				{#if !working}
					<div class="stage-corner compact">
						<WorkOnButton seq={shown.seq} current={false} disabled={busy} onclick={() => workOnFromCorner(shown)} />
					</div>
				{:else}
					<span class="stage-check compact"><Icon name="check-circle" size={22} /><span class="visually-hidden">Working on #{shown.seq}</span></span>
				{/if}
			{/if}
		</div>
		<div class="stage-bar compact">
			<div class="bar-actions">
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Tip text="More"><button {...props} class="btn small bar-btn" type="button" data-track="image_more"><Icon name="more" size={16} /><span class="visually-hidden">More for image #{shown.seq}</span></button></Tip>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<DropdownMenu.Content class="menu-content" align="start" sideOffset={4} collisionPadding={8}>
							{#if !damaged}
								<DropdownMenu.Item class="menu-item" onSelect={() => open(shown)}><Icon name="external" size={16} /><span class="menu-name">Open in new tab</span></DropdownMenu.Item>
								{#if url}
									<DropdownMenu.Item class="menu-item" onSelect={() => (downloading = shown)}><Icon name="download" size={16} /><span class="menu-name">Download…</span></DropdownMenu.Item>
									<DropdownMenu.Item class="menu-item" disabled={!zoom.canZoomIn} onSelect={() => zoom.zoomIn()}><Icon name="zoom-in" size={16} /><span class="menu-name">Zoom in</span></DropdownMenu.Item>
									<DropdownMenu.Item class="menu-item" disabled={!zoom.zoomed} onSelect={() => zoom.zoomOut()}><Icon name="zoom-out" size={16} /><span class="menu-name">Zoom out</span></DropdownMenu.Item>
								{/if}
							{/if}
							<DropdownMenu.Item class="menu-item menu-danger" disabled={busy} onSelect={() => ondelete(shown)}><Icon name="trash" size={16} /><span class="menu-name">Delete…</span></DropdownMenu.Item>
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
				<!-- After the menu, so the menu keeps its place whether or not this image has Mark changes. -->
				{#if working && !damaged}{@render markButton()}{/if}
			</div>
			<div class="nav">
				<p class="nav-pos"><strong>#{shown.seq}</strong>{#if stepping}<span class="pos" aria-live="polite"><span class="visually-hidden">Image #{shown.seq}, </span>{index + 1} of {order.length}</span>{/if}</p>
				{#if stepping}<span class="arrows">{@render stepButton(-1)}{@render stepButton(1)}</span>{/if}
			</div>
		</div>
		<div class="caption-row roomy">
			<p class="caption">
				<strong>#{shown.seq}{#if shown.parentSeq}<span class="from">, from #{shown.parentSeq}</span>{/if}</strong>
				{#if shown.imported}
					<span class="mono" title={shown.imported.name}>Imported</span>
				{:else}
					<span class="mono">{shortModel(shown.model)}</span>
					<span class="mono">{settingsLabel(shown.settings)}</span>
					<span class="mono">{costLabel(shown.costUsd)}</span>
				{/if}
			</p>
			{#if stepping}
				<div class="pager">
					<span class="pos"><span class="visually-hidden">Image #{shown.seq}, </span>{index + 1} of {order.length}</span>
					<span class="arrows">{@render stepButton(-1)}{@render stepButton(1)}</span>
				</div>
			{/if}
		</div>
	{:else}
		<!-- A drop target for image files; the button inside is the way in for keyboards and phones. -->
		<div
			class={['big', 'empty', { dragging }]}
			role="group"
			aria-label="Start the image"
			bind:this={dropZone}
			data-drop-zone
			ondragenter={dragOver}
			ondragover={dragOver}
			ondragleave={(e) => {
				if (!dropZone?.contains(e.relatedTarget as Node)) dragging = false;
			}}
			ondrop={dropFiles}
		>
			{#if items.length}
				<p>New shot: the next image starts afresh. Describe it in the message box, pick an image from Outputs, or start from an image of your own: drop it here or choose one.</p>
			{:else}
				<p>Your first image appears here. Describe it in the message box, or start from an image of your own: drop it here or choose one.</p>
			{/if}
			<button class="btn" type="button" data-track="start_from_image" disabled={busy} onclick={() => fileInput?.click()}>Start from an image…</button>
			<input bind:this={fileInput} class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" tabindex="-1" aria-hidden="true" onchange={pickFile} />
		</div>
	{/if}
</section>

{/if}

{#if downloading}
	<DownloadDialog path={downloading.files[0]} sha256={downloading.sha256[0]} seq={downloading.seq} onclose={() => (downloading = null)} />
{/if}

{#if part === 'all' && items.length}
	<section class="panel" aria-labelledby="{uid}-outputs-h">
		<div class="panel-head">
			<h2 id="{uid}-outputs-h" class="panel-title titled"><Icon name="history" size={16} />Outputs <span class="hint mono">{items.length}</span>{#if spentText}<span class="hint spent" title={SPENT_TIP}><span aria-hidden="true">·</span> {spentText}</span>{/if}</h2>
			<IconButton icon={outputs.hidden ? 'down' : 'up'} label={outputs.hidden ? 'Show Outputs' : 'Hide Outputs'} expanded={!outputs.hidden} controls="{uid}-outputs-body" onclick={() => outputs.toggle()} />
		</div>
		<div class="collapsible outputs-body" id="{uid}-outputs-body" hidden={outputs.hidden}>
			<span class="hint">Newest first, by shot. Click an image to view it above. The next message works on the image marked Working on; press Work on this to choose another. Drag an image to References below to add it.</span>
			{@render outputsList()}
		</div>
	</section>
{/if}

{#if part === 'outputs'}
	<div class="outputs-body">
		{#if spentText}<p class="spent-line"><strong>{spentText}</strong> on this session, including deleted images and the calls made for it behind the scenes.</p>{/if}
		<span class="hint">Newest first, by shot. Tap an image to view it. Work on this picks the image the next message changes; ⋯ has Use as reference and Delete.</span>
		{@render outputsList()}
	</div>
{/if}

<!-- After the position: at the end of the caption line on a roomy stage, and of the bar under the image on a compact one. -->
{#snippet stepButton(by: -1 | 1)}
	<Tip text={by < 0 ? 'Previous image (←)' : 'Next image (→)'}>
		<button class="btn small step" type="button" data-track="step_image" data-step={by} aria-keyshortcuts={by < 0 ? 'ArrowLeft' : 'ArrowRight'} onclick={() => step(by)}>
			<Icon name={by < 0 ? 'left' : 'right'} size={18} /><span class="visually-hidden">{by < 0 ? 'Previous image' : 'Next image'}</span>
		</button>
	</Tip>
{/snippet}

{#snippet workOn(damaged: boolean)}
	{#if shown}
		<WorkOnButton seq={shown.seq} current={working} disabled={!working && (busy || damaged)} onclick={() => working || onworkon(shown)} />
	{/if}
{/snippet}

{#snippet markButton()}
	{@const label = marked ? `Edit marks (${marked})` : 'Mark changes'}
	<Tip text={label} class="labelled">
		<button class="btn small bar-btn" type="button" data-track="mark_image" disabled={busy} onclick={onmark}>
			<Icon name="edit" size={16} /><span class="bar-label">{label}</span>{#if marked}<span class="bar-count mono" aria-hidden="true">{marked}</span>{/if}
		</button>
	</Tip>
{/snippet}

{#snippet outputsList()}
	{#each shots as shot (shot.shot)}
		{@const only = shots.length === 1}
		{@const isOpen = only || shotOpen(shot, shown?.uid ?? null, shotChoices[shot.shot])}
		{@const newest = shot.items[0]}
		{@const thumb = isOpen ? undefined : thumbUrl(newest.files[0], newest.sha256[0])}
		{@const viewing = !isOpen && !working && shot.items.some((i) => i.uid === shown?.uid)}
		<section class="shot" aria-labelledby="{uid}-{shot.shot}">
			<h3 class="shot-h" id="{uid}-{shot.shot}">
				{#snippet name()}
					<span class="shot-name">Shot {shot.number} <span class="hint">{plural(shot.items.length, 'image')}{shot.current ? ', working on' : ''}{viewing ? ', viewing' : ''}</span></span>
				{/snippet}
				{#if only}
					<span class="shot-row">{@render name()}</span>
				{:else}
					<button class="shot-row shot-toggle" type="button" data-track="toggle_shot" aria-expanded={isOpen} aria-controls="{uid}-{shot.shot}-images" onclick={() => onshot(shot.shot, !isOpen)}>
						{#if !isOpen}<span class="shot-thumb">{#if thumb}<img src={thumb} alt="" draggable="false" />{/if}</span>{/if}
						{@render name()}
						<Icon name={isOpen ? 'up' : 'down'} size={16} />
					</button>
				{/if}
			</h3>
			<!-- Only an open shot's cards are drawn, so a closed one doesn't read every thumbnail. -->
			<div class="shot-images" id="{uid}-{shot.shot}-images" hidden={!isOpen}>{#if isOpen}{@render frames(shot.items)}{/if}</div>
		</section>
	{/each}
{/snippet}

{#snippet frames(list: SessionItem[])}
	<ol class="frames">
		{#each list as item (item.id)}
			{@const isCurrent = current !== null && item.uid === current.uid}
			{@const isViewed = !working && shown !== null && item.uid === shown.uid}
			{@const url = thumbUrl(item.files[0], item.sha256[0])}
			{@const damaged = isDamaged(item.files[0])}
			<li class={['frame', { selected: isCurrent, viewed: isViewed }]} draggable={!damaged} ondragstart={(e) => dragStart(e, item)}>
				{#if isCurrent}<span class="glint" aria-hidden="true"></span>{/if}
				<button class="thumb" data-track="view_thumb" id={`frame-${item.uid}`} type="button" draggable="false" aria-current={isViewed || (working && isCurrent) ? 'true' : undefined} onclick={() => onview(item)}>
					{#if url}<img src={url} alt="" draggable="false" />{:else}<span class="loading"></span>{/if}
					<span class="visually-hidden">Image #{item.seq}{isCurrent ? ', working on' : ''}{isViewed ? ', viewing' : ''}, show it large</span>
				</button>
				<div class="card-head">
					<p class="label">
						<span class="mono">#{item.seq}</span>{#if item.parentSeq}<span class="hint">from #{item.parentSeq}</span>{/if}{#if isViewed}<span class="tag">Viewing</span>{/if}
					</p>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Tip text="More"><button {...props} class="card-more" type="button" data-track="card_more"><Icon name="more" size={16} /><span class="visually-hidden">More for image #{item.seq}</span></button></Tip>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal to={portal?.el ?? 'body'}>
							<DropdownMenu.Content class="menu-content" align="end" sideOffset={4} collisionPadding={8}>
								<DropdownMenu.Item class="menu-item" data-track="use_as_reference" disabled={busy || damaged} onSelect={() => onuseelsewhere(item)}><Icon name="arrow" size={16} /><span class="menu-name">Use as reference in…</span></DropdownMenu.Item>
								<DropdownMenu.Separator class="menu-sep" />
								<DropdownMenu.Item class="menu-item menu-danger" data-track="delete_image" disabled={busy} onSelect={() => ondelete(item)}><Icon name="trash" size={16} /><span class="menu-name">Delete…</span></DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Portal>
					</DropdownMenu.Root>
				</div>
				<div class="work">
					<WorkOnButton seq={item.seq} current={isCurrent} disabled={busy || damaged} onclick={() => isCurrent || workOnFromCard(item)} />
				</div>
			</li>
		{/each}
	</ol>
{/snippet}

{#if part === 'all'}{@render children?.()}{/if}

<style>
	.stage {
		gap: var(--s-3);
	}
	/* Phones: the image takes the room between the session bar and the dock, at any shape. */
	.stage.fill {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	/* The session's spend after the image count: secondary, and set in the body text's weight, not the heading's. */
	.spent {
		font-weight: 400;
		white-space: nowrap;
	}
	.spent-line {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.spent-line strong {
		color: var(--text);
		font-weight: 600;
	}
	.big-wrap {
		/* A grid item: without this a zoomed image's full size sets its least width, and it pushes past the stage. */
		min-width: 0;
		position: relative;
	}
	/* The box takes only the room left over (a zero base), and the image fits inside it at any shape. */
	.stage.fill .big-wrap {
		display: flex;
		flex: 1 1 0;
		min-height: 10rem;
	}
	.stage.fill .big {
		flex: 1;
		min-height: 0;
		max-height: none;
	}
	.big {
		display: grid;
		place-items: center;
		width: 100%;
		min-height: 16rem;
		max-height: min(70vh, 48rem);
		padding: 0;
		background: var(--surface-2);
		border: 0;
		border-radius: var(--r-control);
		overflow: hidden;
	}
	/* The working image has the accent edge, as its card in Outputs does. */
	.big-wrap.working .big {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.thumb:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	/* Shown when focus comes to the stage from the keyboard (choosing an image), not from a click on it. */
	.stage:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.big img {
		display: block;
		max-width: 100%;
		max-height: min(70vh, 48rem);
		object-fit: contain;
	}
	/*
	 * The image zooms inside its box, which scrolls once it is zoomed in. Its box is sized by Zoom and centred while
	 * it is the smaller (auto margins, so a larger one can still scroll to its top and left). One finger scrolls;
	 * two pinch, which Zoom handles, so the browser doesn't zoom the page.
	 */
	.big.zoom {
		place-items: normal;
		touch-action: pan-x pan-y;
	}
	/*
	 * At fit there is nothing to pan, so a sideways drag stays with the page as a swipe (see swipe); wide screens keep
	 * vertical drags for scrolling the page, phones (where the page doesn't scroll) keep everything.
	 */
	.big.zoom:not(.zoomed) {
		touch-action: pan-y;
	}
	.stage.fill .big.zoom:not(.zoomed) {
		touch-action: none;
	}
	/*
	 * On wide screens the wheel goes on to the page at fit, and past a zoomed image's end. Phones keep it on the image,
	 * where the page doesn't scroll and a pan past its top would pull to refresh.
	 */
	.stage.fill .big.zoom {
		overscroll-behavior: contain;
	}
	.big.zoom.zoomed {
		overflow: auto;
		cursor: grab;
	}
	.big.zoom.grabbing {
		cursor: grabbing;
	}
	/* Compact: Work on this on the image's top left corner, lifted off it. */
	.stage-corner {
		position: absolute;
		top: var(--s-2);
		left: var(--s-2);
		display: flex;
	}
	.stage-corner :global(.work-on) {
		min-height: var(--target-main);
		box-shadow: 0 2px 8px rgb(5 10 20 / 0.25);
	}
	.stage-corner :global(.work-on.current) {
		box-shadow:
			inset 0 0 0 1px var(--accent),
			0 2px 8px rgb(5 10 20 / 0.25);
	}
	.zoom-box {
		position: relative;
		margin: auto;
	}
	.zoom-box img {
		width: 100%;
		height: 100%;
		max-height: none;
		user-select: none;
	}
	.zoom-tools {
		display: flex;
		gap: var(--s-1);
		margin-left: var(--s-2);
	}
	.big .loading {
		display: block;
		width: 100%;
		aspect-ratio: 1;
	}
	.empty {
		aspect-ratio: 16 / 9;
		min-height: 12rem;
		padding: var(--s-5);
		border: 1px dashed var(--control);
		background: transparent;
	}
	.empty {
		place-content: center;
		gap: var(--s-4);
	}
	.empty.dragging {
		border: 2px solid var(--accent);
		background: var(--accent-soft);
	}
	.empty p {
		max-width: 36ch;
		margin: 0;
		color: var(--text-2);
		text-align: center;
	}
	.damaged {
		border: 1px dashed var(--danger);
	}
	/* The stage's own width, not the window's, sets how its buttons and caption are laid out. */
	.stage {
		container: stage / inline-size;
	}
	/*
	 * The image's buttons, off the image so they never cover it. A compact stage (under 36rem) has one bar under the
	 * image (the menu and Mark changes, then the number and Previous and Next) and Work on this on the image's corner;
	 * a roomy one has Work on this and every button in a bar above, and the caption with Previous and Next under it.
	 */
	.stage-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2);
	}
	.bar-actions,
	.nav {
		display: flex;
		align-items: center;
		gap: var(--s-1);
	}
	/* Roomy: the buttons at the bar's end. Compact: the buttons first, then the position and arrows at the end. */
	.bar-actions {
		margin-left: auto;
	}
	.stage-bar.compact .bar-actions {
		margin-left: 0;
	}
	/* Delete stands a little apart from the rest, at the end. */
	.delete {
		display: flex;
		margin-left: var(--s-2);
	}
	.bar-btn.remove:hover:not(:disabled) {
		color: var(--danger);
		border-color: var(--danger);
	}
	.nav {
		margin-left: auto;
	}
	.arrows {
		display: flex;
		gap: var(--s-2);
	}
	/*
	 * Compact: the working image's sign on its top left corner, where Work on this is on other images; a status rather
	 * than a button. A disc behind it keeps it clear on any image.
	 */
	.stage-check {
		position: absolute;
		top: var(--s-2);
		left: var(--s-2);
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		color: var(--accent);
		background: var(--surface);
		border-radius: 50%;
		box-shadow: 0 2px 8px rgb(5 10 20 / 0.25);
		pointer-events: none;
	}
	/* The number of marked areas is a badge on Mark changes' corner, so the button keeps its size. */
	.bar-btn {
		position: relative;
	}
	.bar-count {
		position: absolute;
		top: -6px;
		right: -6px;
		display: grid;
		place-items: center;
		min-width: 18px;
		height: 18px;
		padding: 0 4px;
		font-size: var(--step--2);
		font-weight: 700;
		color: var(--accent-text);
		background: var(--accent);
		border-radius: 999px;
	}
	.stage-bar :global(.work-on) {
		min-height: var(--target-main);
	}
	.bar-btn {
		gap: var(--s-1);
		min-width: var(--target-main);
		min-height: var(--target-main);
		padding: 0 var(--s-2);
	}
	.bar-label {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.stage .roomy {
		display: none;
	}
	/* Roomy: the bar above the image and the caption under it, the buttons at the height of Work on this. */
	@container stage (min-width: 36rem) {
		.stage .roomy {
			display: flex;
		}
		.stage .compact {
			display: none;
		}
		.stage-bar.roomy .bar-btn,
		.stage-bar.roomy :global(.work-on) {
			min-width: 0;
			min-height: 32px;
		}
		.caption-row .step {
			width: 32px;
			height: 32px;
		}
	}
	/* Room for every label: they show, so the count and the tooltips that repeat them go. */
	@container stage (min-width: 44rem) {
		.stage-bar.roomy .bar-label {
			position: static;
			width: auto;
			height: auto;
			overflow: visible;
			clip-path: none;
		}
		.stage-bar.roomy .bar-count,
		.stage-bar.roomy :global(.labelled .tip) {
			display: none;
		}
	}
	.nav-pos {
		display: flex;
		align-items: baseline;
		gap: var(--s-2);
		margin: 0;
		padding: 0 var(--s-1);
		font-size: var(--step--1);
		color: var(--text-2);
		white-space: nowrap;
	}
	.nav-pos strong {
		color: var(--text);
	}
	/* Previous and Next: tool buttons like the bar's, so they are easy to spot. */
	.step {
		flex: none;
		width: var(--target-main);
		height: var(--target-main);
		padding: 0;
	}
	.step:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.pager {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		margin-left: auto;
	}
	.caption-row {
		display: flex;
		align-items: center;
		gap: var(--s-2);
	}
	.caption {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1) var(--s-3);
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.caption strong {
		color: var(--text);
	}
	.caption .from {
		font-weight: 400;
		color: var(--text-2);
	}
	.pos {
		font-size: var(--step--1);
		color: var(--text-2);
		white-space: nowrap;
	}
	.outputs-body {
		display: grid;
		gap: var(--s-3);
	}
	.titled .hint {
		font-weight: 400;
	}
	/* A shot is a tray: its heading is the top row, and closed it folds to that row. */
	.shot {
		min-width: 0;
		background: var(--bg);
		border-radius: 8px;
	}
	/* With a card's own border and padding, this puts the images on the heading's left edge. */
	.shot-images {
		padding: 0 var(--s-1) var(--s-1);
	}
	.shot-h {
		margin: 0;
		font-size: var(--step--1);
		font-weight: 600;
	}
	.shot-h .hint {
		font-weight: 400;
	}
	/* The same row open, closed or alone, so the headings and chevrons line up; closed, it adds the newest image. */
	.shot-row {
		display: flex;
		align-items: center;
		gap: var(--s-3);
		width: 100%;
		min-height: var(--target-main);
		padding: var(--s-1) var(--s-3) var(--s-1) var(--s-2);
		border: 1px solid transparent;
	}
	.shot-toggle {
		font: inherit;
		color: var(--text);
		text-align: left;
		background: none;
		border-radius: 8px;
		cursor: pointer;
	}
	.shot-toggle:hover {
		background: var(--surface-2);
	}
	.shot-toggle :global(svg) {
		flex: none;
		color: var(--text-2);
	}
	.shot-name {
		flex: 1;
		min-width: 0;
	}
	.shot-thumb {
		flex: none;
		width: 40px;
		height: 40px;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.shot-thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	/* Never fewer than two in a row, so narrow phones don't get one large card at a time. */
	.frames {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(9rem, calc(50% - var(--s-2) / 2)), 1fr));
		gap: var(--s-2);
	}
	.frame {
		position: relative;
		display: grid;
		gap: var(--s-1);
		/* The number's row takes any spare height, so the buttons line up when one card's number wraps. */
		grid-template-rows: auto 1fr auto;
		padding: var(--s-1);
		border: 1px solid transparent;
		border-radius: var(--r-control);
		min-width: 0;
	}
	/* Only the working image and the one being viewed have an edge, so they stand out from the rest. */
	.frame.selected,
	.frame.viewed {
		background: var(--surface);
	}
	.frame[draggable='true'] {
		cursor: grab;
	}
	.frame.selected {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	/*
	 * Light glinting off the working image's edge: two slanted streaks cross the card, then rest. The mask leaves only a
	 * ring as wide as the edge, which stays solid under them.
	 */
	.glint {
		display: none;
		position: absolute;
		inset: -1px;
		padding: 2px;
		border-radius: var(--r-control);
		overflow: hidden;
		pointer-events: none;
		mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
	}
	/* As wide as the card, so the sweep's percentages clear it at any size; the streaks are at its left end. */
	.glint::before {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, #fff 0 26px, transparent 26px 34px, #fff 34px 40px, transparent 40px);
		opacity: 0.5;
		transform: translateX(-110%) skewX(-24deg);
		animation: glint 6s cubic-bezier(0.77, 0, 0.175, 1) infinite;
	}
	@media (prefers-reduced-motion: no-preference) {
		.glint {
			display: block;
		}
	}
	/* The sweep takes 0.8 s; the rest of the loop is still. */
	@keyframes glint {
		13.33%,
		100% {
			transform: translateX(150%) skewX(-24deg);
		}
	}
	/* The image on the stage while it is only being viewed: a quiet grey edge, so the working image's accent stands out. */
	.frame.viewed {
		border-color: var(--control);
		box-shadow: inset 0 0 0 1px var(--control);
	}
	.thumb {
		display: block;
		width: 100%;
		padding: 0;
		background: var(--surface-2);
		border: 0;
		border-radius: var(--r-thumb);
		cursor: pointer;
	}
	/* A square for every image, which fits inside it whole: cards are one size, and an image's shape shows at a glance. */
	.thumb img,
	.thumb .loading {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
		border-radius: var(--r-thumb);
	}
	/* The number, wrapping when it needs to, and the card's menu, which keeps its place at the end. */
	.card-head {
		display: flex;
		align-items: center;
		gap: var(--s-1);
	}
	.label {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--s-1);
		min-width: 0;
		margin: 0;
		font-size: var(--step--1);
		white-space: nowrap;
	}
	.card-more {
		display: grid;
		place-items: center;
		flex: none;
		width: 32px;
		height: 32px;
		padding: 0;
		color: var(--text-2);
		background: none;
		border: 1px solid transparent;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.card-more:hover,
	.card-more[data-state='open'] {
		color: var(--text);
		border-color: var(--control);
	}
	.tag {
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text);
	}
	/* Its own row, the full width of the card, so every card's buttons line up the same way. */
	.work {
		display: grid;
	}
</style>
