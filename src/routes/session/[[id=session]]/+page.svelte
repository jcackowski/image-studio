<script lang="ts">
	import { page } from '$app/state';
	import SessionView from '#lib/components/Session/index.ts';
</script>

<!-- /session is a new session; /session/<id> an existing one. One route, so a new session gets its address without remounting. -->
<SessionView id={page.params.id ?? null} />
