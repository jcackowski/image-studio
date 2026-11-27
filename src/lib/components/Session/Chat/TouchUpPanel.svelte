<script lang="ts">
	import { MAX_MARKS, MARK_COLOURS, position, type Mark } from '#lib/touch-up.ts';

	/** Touch up's marked areas in the message box: each one's number, colour and note, with Mark areas or Edit marks, and Clear. */
	interface Props {
		marks: Mark[];
		/** The working image's number. */
		seq: number;
		disabled: boolean;
		/** Opens the Mark areas dialog. */
		onmark: () => void;
		onclear: () => void;
	}

	let { marks, seq, disabled, onmark, onclear }: Props = $props();

	const uid = $props.id();
</script>

<section class="touch" aria-labelledby="{uid}-h">
	<div class="head">
		<h3 class="title" id="{uid}-h">Marked areas <span class="mono hint">{marks.length}/{MAX_MARKS}</span></h3>
		<span class="actions">
			{#if marks.length}<button class="btn small" type="button" {disabled} onclick={onclear}>Clear</button>{/if}
			<button class="btn small" type="button" {disabled} onclick={onmark}>{marks.length ? 'Edit marks' : 'Mark areas…'}</button>
		</span>
	</div>
	{#if marks.length === 0}
		<p class="hint">Mark the areas of #{seq} to change, and say what to change in each. Everything else stays as it is.</p>
	{:else}
		<ol class="list">
			{#each marks as m, i (i)}
				<li>
					<span class="badge" aria-hidden="true" style:background="var(--mark-{i + 1})">{i + 1}</span>
					<span class="text">
						<span class="visually-hidden">Area {i + 1}, {MARK_COLOURS[i]}, {position(m.points)}: </span>
						{#if m.note.trim()}{m.note}{:else}<span class="missing">No note yet</span>{/if}
					</span>
				</li>
			{/each}
		</ol>
	{/if}
</section>

<style>
	.touch {
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-2);
	}
	.title {
		margin: 0;
		font-size: var(--step--1);
		font-weight: 600;
	}
	.actions {
		display: flex;
		gap: var(--s-2);
		margin-left: auto;
	}
	.hint {
		margin: 0;
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.list {
		display: grid;
		gap: var(--s-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: baseline;
		gap: var(--s-2);
		font-size: var(--step--1);
		overflow-wrap: anywhere;
	}
	.badge {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 20px;
		height: 20px;
		font: 700 var(--step--2) / 1 var(--font-ui);
		color: var(--mark-text);
		border-radius: 999px;
		transform: translateY(4px);
	}
	.text {
		min-width: 0;
	}
	.missing {
		color: var(--danger);
		font-weight: 500;
	}
</style>
