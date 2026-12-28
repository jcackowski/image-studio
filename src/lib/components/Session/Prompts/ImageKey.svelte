<script lang="ts">
	/** Says which picture each image number in the message is, since the image model gets its images by number. */
	interface Props {
		images: { n: number; label: string; src: string | null }[];
	}

	let { images }: Props = $props();
</script>

{#if images.length}
	<ul class="key" aria-label="Images the message mentions">
		{#each images as i (i.n)}
			<li>
				{#if i.src}<img src={i.src} alt="" />{/if}
				<span class="text"><span class="n">Image {i.n}</span> {i.label}</span>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.key {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-1) var(--s-3);
		min-width: 0;
		margin: 0;
		padding: 0;
		font-size: var(--step--1);
		color: var(--text-2);
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-width: 0;
	}
	img {
		flex: none;
		width: 24px;
		height: 24px;
		object-fit: cover;
		border-radius: var(--r-thumb);
	}
	.text {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.n {
		font-weight: 600;
		color: var(--text);
	}
</style>
