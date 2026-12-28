<script lang="ts">
	import { tick } from 'svelte';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { formatUsd, shortModel } from '#lib/client/format.ts';
	import type { CleanupModelInfo } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Popup, { openPopup } from '#lib/components/Popup.svelte';
	import { getStudio, isMarking } from '#lib/components/Studio/studio.svelte.ts';

	/**
	 * Advanced settings for the request: one row with the model, size and estimate, which opens a panel of its own
	 * (above the row; a sheet on phones). What the panel holds is RequestPanel, whose code loads when the row is
	 * pointed at or focused, so it is there by the time the panel opens.
	 */
	interface Props {
		c: Composer;
		maxRefs: number;
		/** Models Clean up can use, free and paid. */
		cleanupOptions: CleanupModelInfo[];
		/** The panel closed after Whole image was chosen in it, so the text box can take focus. */
		onwholechosen?: () => void;
	}

	let { c, maxRefs, cleanupOptions, onwholechosen }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const session = $derived(c.session);

	let open = $state(false);
	/** Whether Whole image was already chosen when the panel opened. */
	let wholeAtOpen = false;
	/** The image the next message works on, or null for a new image. */
	const working = $derived(studio.workingItem(c));

	let Panel = $state.raw<typeof import('./RequestPanel.svelte').default | null>(null);

	async function loadPanel() {
		Panel ??= (await import('./RequestPanel.svelte')).default;
	}

	/** Loads the panel before a press, so it opens at once; a failure is reported when it is opened. */
	const warm = () => void loadPanel().catch(() => {});

	/** Opens the panel once its contents have loaded, so it never shows empty. */
	async function openPanel(): Promise<boolean> {
		try {
			await loadPanel();
		} catch {
			studio.sayError("Couldn't load Advanced. Check the connection, then reload the page and try again.");
			return false;
		}
		openPopup(`${uid}-panel`);
		return true;
	}

	function toggled(o: boolean) {
		open = o;
		if (o) {
			wholeAtOpen = c.wholeImage;
			return;
		}
		if (c.wholeImage && !wholeAtOpen) onwholechosen?.();
	}

	/** Opens the panel to change the image model; `focus` puts the cursor in its search box, which opens a phone's keyboard. */
	export async function openModel(focus: boolean) {
		if (!(await openPanel()) || !focus) return;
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
</script>

<button class="row" type="button" aria-haspopup="dialog" style:anchor-name={anchor} onpointerenter={warm} onfocus={warm} onclick={openPanel}>
	<span class="row-h"><Icon name="gear" size={14} />Advanced</span>
	<span class="row-settings" title={summary}>{summary}</span>
	<span class="mono row-cost">{rowCost}</span>
	<span class="row-chevron" aria-hidden="true"><Icon name={open ? 'down' : 'up'} size={14} /></span>
</button>
<Popup id="{uid}-panel" label="Advanced" {anchor} ontoggle={toggled}>
	{#if open && Panel}<Panel id={uid} {c} {maxRefs} {cleanupOptions} />{/if}
</Popup>

<style>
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
</style>
