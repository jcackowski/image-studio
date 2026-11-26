<script lang="ts">
	import { tick } from 'svelte';
	import { ASPECT_INFO } from '#lib/config.ts';
	import IconButton from '#lib/components/IconButton.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { ASPECTS } from '#lib/types.ts';
	import type { Aspect, KeepItem } from '#lib/types.ts';

	/**
	 * A recipe's Always lines: one row per aspect, its aspect and what must hold for it in every image.
	 * Add a line takes the first aspect not used yet; each row's aspect can be changed to any unused one.
	 */
	interface Props {
		lines: KeepItem[];
		disabled: boolean;
	}

	let { lines = $bindable(), disabled }: Props = $props();

	const uid = $props.id();
	let list = $state<HTMLElement>();
	let addButton = $state<HTMLButtonElement>();

	const used = $derived(new Set(lines.map((l) => l.aspect)));
	const free = $derived(ASPECTS.filter((a) => !used.has(a)));

	async function add() {
		const aspect = free[0];
		if (!aspect) return;
		lines.push({ aspect, detail: '' });
		await tick();
		list?.querySelectorAll<HTMLTextAreaElement>('textarea')[lines.length - 1]?.focus();
	}

	async function remove(i: number) {
		lines.splice(i, 1);
		await tick();
		// Focus goes to the row that took its place, else the one before, else Add a line.
		const fields = list?.querySelectorAll<HTMLTextAreaElement>('textarea');
		(fields?.[Math.min(i, lines.length - 1)] ?? addButton)?.focus();
	}

	function setAspect(i: number, value: string) {
		const aspect = ASPECTS.find((a) => a === value);
		if (aspect) lines[i].aspect = aspect as Aspect;
	}
</script>

<div class="always">
	{#if lines.length}
		<ul class="lines" bind:this={list}>
			{#each lines as line, i (i)}
				<li class="line">
					<label class="visually-hidden" for="{uid}-aspect-{i}">Aspect of line {i + 1}</label>
					<select id="{uid}-aspect-{i}" value={line.aspect} {disabled} onchange={(e) => setAspect(i, e.currentTarget.value)}>
						{#each ASPECTS as a (a)}
							<option value={a} disabled={a !== line.aspect && used.has(a)}>{ASPECT_INFO[a].label}</option>
						{/each}
					</select>
					<label class="visually-hidden" for="{uid}-detail-{i}">{ASPECT_INFO[line.aspect].label}: what must hold in every image</label>
					<textarea
						id="{uid}-detail-{i}"
						rows="2"
						bind:value={line.detail}
						{disabled}
						placeholder={ASPECT_INFO[line.aspect].hint}
						aria-invalid={line.detail.trim() ? undefined : 'true'}
					></textarea>
					<span class="remove">
						<IconButton icon="close" label="Remove line" detail={ASPECT_INFO[line.aspect].label} tone="danger" {disabled} onclick={() => remove(i)} />
					</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="hint">No lines yet. Add one for each part that must stay the same, such as the subject of a character or the style of a look.</p>
	{/if}
	<div class="row">
		<button class="btn small" type="button" bind:this={addButton} disabled={disabled || free.length === 0} onclick={add}>
			<Icon name="plus" size={14} />Add a line
		</button>
		{#if free.length === 0}<span class="hint">Every aspect has a line.</span>{/if}
	</div>
</div>

<style>
	/* Lines stack by the space they get (a side-by-side column, a phone), not by the window. */
	.always {
		display: grid;
		gap: var(--s-3);
		container-type: inline-size;
	}
	.lines {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--s-2);
	}
	/* The aspect in a narrow left column, so the lines read down like a spec sheet. */
	.line {
		display: grid;
		grid-template-columns: 9.5rem minmax(0, 1fr) auto;
		align-items: start;
		gap: var(--s-2);
	}
	.line select {
		font-weight: 600;
	}
	/* Grows with its text up to a limit, so a long line can be read whole. */
	.line textarea {
		min-height: var(--target-main);
		max-height: 14rem;
		padding-block: var(--s-2);
		field-sizing: content;
	}
	.line textarea[aria-invalid='true']:not(:focus) {
		border-style: dashed;
	}
	/* The remove button's top lines up with the aspect menu's and the text's. */
	.remove {
		display: flex;
	}
	@container (max-width: 30rem) {
		.line {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.line textarea {
			grid-column: 1 / -1;
			grid-row: 2;
		}
		.remove {
			grid-column: 2;
			grid-row: 1;
		}
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-2) var(--s-3);
	}
	.row .btn {
		gap: var(--s-1);
	}
</style>
