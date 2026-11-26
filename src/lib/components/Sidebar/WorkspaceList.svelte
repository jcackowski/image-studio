<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import WorkspaceActions from '#lib/components/WorkspaceActions.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { goto } from '$app/navigation';
	import { routes } from '#lib/client/routes.ts';

	/** The sidebar's workspaces: a tile and name per workspace; the current one is marked and has Rename and Delete. */
	interface Props {
		/** Called when a workspace is chosen, so the phone flyout can close. */
		onchose: () => void;
		/** A view that spans all workspaces (Usage, All trash) is showing, so no workspace is marked. */
		global: boolean;
	}

	let { onchose, global }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const busyNote = 'Wait for the Library to finish loading';

	/** One or two letters for a workspace's tile: the first letters of its first two words, or of its one word. */
	function initials(name: string): string {
		const words = name.trim().split(/\s+/);
		if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
		const s = [...words[0]].slice(0, 2).join('');
		return s.charAt(0).toUpperCase() + s.slice(1);
	}
</script>

<section class="workspaces" aria-labelledby={`${uid}-heading`}>
	<!-- "Workspaces" doesn't fit the icon rail; the divider lines mark the section and screen readers still get the heading. -->
	<h2 class="label-sm ws-heading rail-hidden" id={`${uid}-heading`}>Workspaces</h2>
	<ul class="ws-list">
		{#each studio.workspaces as w (w.id)}
			{@const isCurrent = w.id === studio.workspace}
			{@const selected = isCurrent && !global}
			{@const work = studio.working.get(w.id)}
			<li class={['ws-row', { current: selected }]}>
				<button
					class="ws"
					type="button"
					aria-current={selected ? 'true' : undefined}
					aria-label={work ? `${w.name}, ${work}` : undefined}
					disabled={studio.libBusy && !isCurrent}
					title={studio.libBusy && !isCurrent ? busyNote : work ? `${w.name}, ${work}` : w.name}
					onclick={() => {
						onchose();
						if (!isCurrent) studio.switchWorkspace(w.id);
						else if (global) goto(routes.library);
					}}
				>
					<span class="tile" aria-hidden="true">{initials(w.name)}{#if work}<span class="working-dot"></span>{/if}</span><span class="ws-name rail-hidden">{w.name}</span>
				</button>
				{#if selected}
					<span class="ws-actions">
						<WorkspaceActions
							name={w.name}
							isDefault={w.id === 'default'}
							disabled={studio.libBusy}
							onrename={() => (studio.wsDialog = 'rename')}
							ondelete={() => studio.askDeleteWorkspace()}
						/>
					</span>
				{/if}
			</li>
		{/each}
		<li>
			<button class="ws new" type="button" disabled={studio.libBusy} onclick={() => (studio.wsDialog = 'create')} title={studio.libBusy ? busyNote : 'New workspace'}>
				<span class="tile plus" aria-hidden="true"><Icon name="plus" size={14} /></span><span class="rail-hidden">New workspace…</span>
			</button>
		</li>
	</ul>
</section>

<style>
	.workspaces {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--s-1);
		padding-block: var(--s-2);
		border-block: 1px solid var(--grid);
	}
	.label-sm {
		padding: 0 var(--s-2);
		margin-bottom: var(--s-1);
		font-size: var(--step--2);
		font-weight: 500;
		color: var(--text-2);
	}
	.ws-heading {
		margin: 0;
	}
	.ws-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
	}
	.ws-row {
		display: flex;
		align-items: center;
		gap: 2px;
		border-radius: var(--r-control);
	}
	.ws-row.current {
		background: var(--accent-soft);
	}
	/* A wrapper only so the icon rail can drop the buttons; the buttons stay items of the row. */
	.ws-actions {
		display: contents;
	}
	.ws {
		flex: 1;
		display: flex;
		align-items: center;
		gap: var(--s-3);
		min-width: 0;
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		font: 500 var(--step-0) / 1.2 var(--font-ui);
		color: var(--text-2);
		text-align: left;
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.ws:hover:not(:disabled) {
		color: var(--text);
		background: var(--surface-2);
	}
	.ws[aria-current='true'] {
		color: var(--text);
	}
	.ws[aria-current='true']:hover {
		background: transparent;
	}
	.ws:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.ws-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tile {
		position: relative;
		display: grid;
		place-items: center;
		flex: none;
		width: 22px;
		height: 22px;
		font-size: var(--step--2);
		font-weight: 600;
		line-height: 1;
		color: var(--text-2);
		border: 1px solid var(--control);
		border-radius: 5px;
	}
	.ws[aria-current='true'] .tile {
		color: var(--accent-text);
		background: var(--accent);
		border-color: var(--accent);
	}
	.tile.plus {
		border-style: dashed;
	}
	/* A workspace with a cleanup or generation running. */
	.working-dot {
		position: absolute;
		top: -5px;
		right: -5px;
		width: 12px;
		height: 12px;
		background: var(--accent);
		border: 2px solid var(--bg);
		border-radius: 50%;
		animation: working 1.2s ease-in-out infinite alternate;
	}
	@keyframes working {
		to {
			opacity: 0.35;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.working-dot {
			animation: none;
		}
	}

	/* Icon rail: the sidebar column (Studio.svelte) is icon-wide */
	@container sidebar (width < 10rem) {
		.label-sm {
			text-align: center;
			padding: 0;
		}
		/* Rename and Delete stay in the Library heading; in the rail they would stack into a column under the tile. */
		.ws-actions {
			display: none;
		}
		.ws {
			justify-content: center;
			width: 100%;
			padding: 0;
		}
		.tile {
			width: 30px;
			height: 30px;
			font-size: var(--step--1);
		}
	}
</style>
