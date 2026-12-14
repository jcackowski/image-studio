import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { DEV_PORT } from './src/lib/config.ts';

export default defineConfig({
	server: { host: '127.0.0.1', port: DEV_PORT, strictPort: true },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// A single-page app whose shell is index.html, so a static host serves it at /. Nothing is prerendered,
			// so the Kit docs' advice against an index.html fallback (a clash with prerendered pages) doesn't apply.
			adapter: adapter({ fallback: 'index.html' }),
			// The OpenRouter key lives in this page, so scripts may only come from this site and data may only go to it or openrouter.ai,
			// plus Google Tag Manager and Analytics (usage stats; hosts from Google's CSP guide). Without 'unsafe-inline' and
			// 'unsafe-eval', Tag Manager's Custom HTML tags and Custom JavaScript variables can't run: only its built-in tags can.
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'script-src': ['self', 'https://www.googletagmanager.com'],
					// Components set inline style attributes (chart bars, progress); styles can't send data anywhere.
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:', 'https://www.googletagmanager.com', 'https://*.google-analytics.com'],
					'font-src': ['self'],
					'connect-src': ['self', 'https://openrouter.ai', 'https://www.googletagmanager.com', 'https://*.google-analytics.com', 'https://*.google.com'],
					'manifest-src': ['self'],
					'worker-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['none']
				}
			}
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}', 'scripts/**/*.spec.mjs'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
