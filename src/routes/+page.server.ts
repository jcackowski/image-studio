import { dev } from '$app/env';
import { SHUTDOWN_TOKEN } from '#lib/server/runtime.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	shutdownToken: SHUTDOWN_TOKEN,
	restartHint: dev ? 'Run npm run dev to start it again.' : 'Use the Start shortcut to run it again.'
});
