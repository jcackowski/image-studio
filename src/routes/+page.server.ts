import { dev } from '$app/env';
import { SHUTDOWN_TOKEN } from '#lib/server/runtime.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	shutdownToken: dev ? null : SHUTDOWN_TOKEN
});
