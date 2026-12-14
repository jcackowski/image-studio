<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import { plural } from '#lib/client/format.ts';
	import { routes } from '#lib/client/routes.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Tip from '#lib/components/Tip.svelte';
	import LayoutToggle from '#lib/components/LayoutToggle.svelte';
	import WorkspaceActions from '#lib/components/WorkspaceActions.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { startFromRecipe } from '#lib/components/Session/session-actions.ts';
	import RecipePickDialog from './RecipePickDialog.svelte';
	import SessionCollection from './SessionCollection.svelte';

	/** The current workspace's sessions, most recently changed first, with New session and New session from recipe. */
	const studio = getStudio();

	let pickingRecipe = $state(false);
	const isDefault = $derived(studio.workspace === 'default');
</script>

<View heading="Library" crumb="text" description={studio.currentWorkspace.description}>
	{#snippet actions()}
		<WorkspaceActions
			name={studio.currentWorkspace.name}
			{isDefault}
			disabled={studio.libBusy}
			ondetails={() => (studio.wsDialog = 'details')}
			ondelete={() => studio.askDeleteWorkspace()}
		/>
	{/snippet}
	{#snippet phoneHead()}
		<Tip text="Menu"><button class="bar-button" type="button" data-track="menu" onclick={() => studio.openMenu()}><Icon name="menu" /><span class="visually-hidden">Menu</span></button></Tip>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger class="bar-title" disabled={studio.libBusy}>
				<span class="bar-title-text">{studio.currentWorkspace.name}</span><Icon name="down" size={16} /><span class="visually-hidden">, workspace actions</span>
			</DropdownMenu.Trigger>
			<DropdownMenu.Portal>
				<DropdownMenu.Content class="menu-content" align="start" sideOffset={4} collisionPadding={8}>
					<DropdownMenu.Item class="menu-item" onSelect={() => (studio.wsDialog = 'details')}><Icon name="edit" size={16} /><span class="menu-name">Workspace details</span></DropdownMenu.Item>
					<!-- Default stays selectable so the reason is read, and choosing it says so again. -->
					<DropdownMenu.Item class={isDefault ? 'menu-item unavailable' : 'menu-item'} aria-disabled={isDefault ? 'true' : undefined} onSelect={() => studio.askDeleteWorkspace()}>
						<Icon name="trash" size={16} />
						<span class="menu-name">Delete workspace</span>
						{#if isDefault}<span class="menu-meta">Unavailable: there must always be one workspace</span>{/if}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Portal>
		</DropdownMenu.Root>
	{/snippet}
	<section class="panel" aria-label="Sessions">
		<div class="panel-head">
			<span class="row">
				<a class="btn primary" href={routes.newSession} data-track="new_session"><Icon name="plus" size={16} />New session</a>
				<button class="btn" type="button" data-track="new_session_recipe" disabled={studio.libBusy} onclick={() => (pickingRecipe = true)}><Icon name="recipe" size={16} />New session from recipe…</button>
			</span>
			{#if studio.cards.length}
				<LayoutToggle name="library-layout" value={studio.libraryLayout} onchange={(v) => studio.setLayout('library', v)} />
			{/if}
		</div>
		{#if studio.cards.length}
			<p class="hint">{plural(studio.cards.length, 'session')}, most recently changed first. Open one to keep working on its image.</p>
			<SessionCollection cards={studio.cards} layout={studio.libraryLayout} working={studio.workingSessions} />
		{:else if !studio.libBusy}
			<div class="empty-library">
				<p><strong>No sessions in {studio.currentWorkspace.name} yet.</strong></p>
				<p class="hint">A session is one image you work on: describe it, then refine it message by message. Start one with New session.</p>
			</div>
		{/if}
	</section>
</View>

{#if pickingRecipe}
	<RecipePickDialog recipes={studio.recipes} workspaceName={studio.currentWorkspace.name} onpick={(r) => startFromRecipe(studio, r)} onclose={() => (pickingRecipe = false)} />
{/if}

<style>
	:global(.menu-item.unavailable .menu-name) {
		color: var(--text-2);
	}
	.empty-library {
		display: grid;
		gap: var(--s-2);
		padding: var(--s-5);
		border: 1px dashed var(--control);
		border-radius: 8px;
	}
	.empty-library p {
		margin: 0;
		max-width: 60ch;
	}
</style>
