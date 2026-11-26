<script lang="ts">
	import { tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import { MAX_RULE_LENGTH, MAX_RULES, tidyRule } from '#lib/data/workspaces.ts';

	/**
	 * A workspace's rules, one row each: Add a rule adds an empty one, × removes one, and Enter in a rule starts
	 * a new one after it, since each rule is one line. A rule over the length limit says so under its row.
	 */
	interface Props {
		rules: string[];
		disabled: boolean;
		/** The id of the text that explains the rules, read with each one. */
		describedby: string;
	}

	let { rules = $bindable(), disabled, describedby }: Props = $props();

	const uid = $props.id();
	let list = $state<HTMLElement>();
	let addButton = $state<HTMLButtonElement>();

	const full = $derived(rules.length >= MAX_RULES);

	const fields = () => list?.querySelectorAll<HTMLTextAreaElement>('textarea');

	async function insert(at: number) {
		if (full) return;
		rules.splice(at, 0, '');
		await tick();
		fields()?.[at]?.focus();
	}

	async function remove(i: number) {
		rules.splice(i, 1);
		await tick();
		// Focus goes to the rule that took its place, else the one before, else Add a rule.
		(fields()?.[Math.min(i, rules.length - 1)] ?? addButton)?.focus();
	}

	function onkeydown(e: KeyboardEvent, i: number) {
		if (e.key !== 'Enter' || e.isComposing) return;
		e.preventDefault();
		insert(i + 1);
	}
</script>

<div class="rules">
	{#if rules.length}
		<ol class="lines" bind:this={list}>
			{#each rules as _, i (i)}
				{@const length = tidyRule(rules[i]).length}
				{@const over = length > MAX_RULE_LENGTH}
				<li class="line">
					<label class="visually-hidden" for="{uid}-rule-{i}">Rule {i + 1}</label>
					<textarea
						id="{uid}-rule-{i}"
						rows="1"
						bind:value={rules[i]}
						{disabled}
						aria-invalid={over ? 'true' : undefined}
						aria-describedby={over ? `${uid}-rule-${i}-error ${describedby}` : describedby}
						onkeydown={(e) => onkeydown(e, i)}
					></textarea>
					<span class="remove">
						<IconButton icon="close" label="Remove rule" detail={String(i + 1)} tone="danger" {disabled} onclick={() => remove(i)} />
					</span>
					{#if over}
						<p class="error" id="{uid}-rule-{i}-error">
							Rule {i + 1} is {length} characters. Use at most {MAX_RULE_LENGTH}.
						</p>
					{/if}
				</li>
			{/each}
		</ol>
	{:else}
		<p class="hint">No rules yet. Add one for each thing every image here must follow, such as "white background" or "no text".</p>
	{/if}
	<div class="row">
		<button class="btn small" type="button" bind:this={addButton} disabled={disabled || full} onclick={() => insert(rules.length)}>
			<Icon name="plus" size={14} />Add a rule
		</button>
		{#if full}<span class="hint">At most {MAX_RULES} rules.</span>{/if}
	</div>
</div>

<style>
	.rules {
		display: grid;
		gap: var(--s-3);
	}
	.lines {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--s-2);
	}
	.line {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: start;
		gap: var(--s-1) var(--s-2);
	}
	/* One line high, growing with its text up to a limit, so a long rule can be read whole. */
	.line textarea {
		min-height: var(--target-main);
		max-height: 10rem;
		padding-block: var(--s-2);
		resize: none;
		field-sizing: content;
	}
	.line textarea[aria-invalid='true'] {
		border-color: var(--danger);
	}
	/* Centred on the rule's first line, which is one field high. */
	.remove {
		display: flex;
		align-items: center;
		min-height: var(--target-main);
	}
	.line .error {
		grid-column: 1 / -1;
		margin: 0;
		font-size: var(--step--1);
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
