<script lang="ts">
	import { page } from '$app/state';
	import Recipes from '#lib/components/Recipes/index.ts';
</script>

<!-- /recipes lists every recipe; /recipes/<id> edits one. -->
<Recipes id={page.params.id ?? null} />
