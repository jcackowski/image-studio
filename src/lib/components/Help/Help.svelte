<script lang="ts">
	import { FAQ, emphasis } from '#lib/faq.ts';
	import { HELP_LABEL } from '#lib/labels.ts';
	import View from '#lib/components/Studio/View.svelte';

	/** Common questions about using the app, by topic, each answer behind its question, then a link to the source code. */
	const uid = $props.id();
</script>

<View heading={HELP_LABEL}>
	{#each FAQ as group, g (group.title)}
		<section class="panel" aria-labelledby="{uid}-g{g}">
			<h2 id="{uid}-g{g}" class="panel-title">{group.title}</h2>
			<div class="items">
				{#each group.items as item (item.q)}
					<details class="item">
						<summary>{item.q}</summary>
						<div class="answer">
							{#each item.a as paragraph, i (i)}
								<p>
									{#each emphasis(paragraph) as run, r (r)}{#if run.strong}<strong>{run.text}</strong>{:else}{run.text}{/if}{/each}
								</p>
							{/each}
						</div>
					</details>
				{/each}
			</div>
		</section>
	{/each}
	<section class="panel" aria-labelledby="{uid}-source">
		<h2 id="{uid}-source" class="panel-title">Source code</h2>
		<p class="source">AI Image Studio is open source, under the AGPL-3.0 license. <a href="https://github.com/jcackowski/image-studio" target="_blank" rel="noopener noreferrer">View the code on GitHub (opens in a new tab)</a></p>
	</section>
</View>

<style>
	.panel-title {
		margin: 0;
		font-size: var(--step-0);
	}
	.items {
		max-width: 70ch;
		border-top: 1px solid var(--grid);
	}
	.item {
		border-bottom: 1px solid var(--grid);
	}
	/* One line and the --s-2 padding make a one-line question exactly --target-main tall; longer ones wrap below the chevron's line. */
	summary {
		display: flex;
		align-items: flex-start;
		gap: var(--s-3);
		min-height: var(--target-main);
		padding: var(--s-2) var(--s-1);
		cursor: pointer;
		font-weight: 500;
		line-height: calc(var(--target-main) - 2 * var(--s-2));
		list-style: none;
		border-radius: var(--r-control);
	}
	summary::-webkit-details-marker {
		display: none;
	}
	/* A chevron that points down when the answer is open, centred in a --s-4 wide box. */
	summary::before {
		content: '';
		flex: none;
		width: 0.45rem;
		height: 0.45rem;
		margin-inline: calc((var(--s-4) - 0.45rem) / 2);
		/* Centred on the question's first line. */
		margin-block-start: calc((1lh - 0.45rem) / 2);
		border-right: 1.5px solid var(--text-2);
		border-bottom: 1.5px solid var(--text-2);
		transform: rotate(-45deg);
	}
	.item[open] summary::before {
		transform: rotate(45deg);
	}
	summary:hover {
		background: var(--surface-2);
	}
	summary:focus-visible {
		outline: var(--focus-ring);
		outline-offset: -2px;
	}
	/* Lined up with the question's text: the summary's --s-1 padding, the chevron's --s-4 box and the --s-3 gap. */
	.answer {
		display: grid;
		gap: var(--s-2);
		padding: 0 var(--s-1) var(--s-4) var(--s-6);
	}
	.answer p {
		margin: 0;
		color: var(--text-2);
		line-height: var(--leading);
	}
	.answer strong {
		color: var(--text);
		font-weight: 600;
	}
	.source {
		margin: 0;
		max-width: 60ch;
		line-height: var(--leading);
	}
	.source a {
		color: var(--accent);
		text-underline-offset: 2px;
	}
	@media (prefers-reduced-motion: no-preference) {
		summary::before {
			transition: transform 120ms ease;
		}
	}
</style>
