<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { goto } from '$app/navigation';
	import { routes } from '#lib/client/routes.ts';

	/** The sidebar's workspaces: a tile and name per workspace, the current one marked. Its actions are in the Library heading. */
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

	/** The workspace's tile letter: the first character of its name, in capitals. One letter always fits the tile. */
	function initial(name: string): string {
		return ([...name.trim()][0] ?? '').toUpperCase();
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
					data-track="switch_workspace"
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
					<span class="tile" aria-hidden="true">{initial(w.name)}{#if work}<span class="working-dot"></span>{/if}</span><span class="ws-name rail-hidden">{w.name}</span>
				</button>
			</li>
		{/each}
		<li class="ws-row">
			<Tip text={studio.libBusy ? busyNote : 'New workspace'} class="rail-tip">
				<button class="ws new" type="button" data-track="create_workspace" disabled={studio.libBusy} onclick={() => (studio.wsDialog = 'create')}>
					<span class="tile plus" aria-hidden="true"><Icon name="plus" size={14} /></span><span class="rail-hidden">New workspace…</span>
				</button>
			</Tip>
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
