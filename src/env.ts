import { defineEnvVars } from '@sveltejs/kit/env';
import { building } from '$app/env';

const optional = (value: string | undefined) => (value ? value : undefined);

export const variables = defineEnvVars({
	OPENROUTER_API_KEY: {
		description: 'OpenRouter API key. Server-only; never sent to the browser.',
		schema: (value) => {
			if (!value && !building) throw new Error('OPENROUTER_API_KEY must be set in .env');
			return value ?? '';
		}
	},
	LIBRARY_DIR: {
		description: 'Where references and outputs are stored. Defaults to ./library',
		schema: optional
	},
	SOURCE_DIR: {
		description: 'Folder of source artwork listed in the app. Defaults to <library>/source',
		schema: optional
	},
	PORT: {
		description: 'Production port (adapter-node also reads it). Defaults to 3000',
		schema: (value) => {
			if (!value) return 3000;
			const port = Number(value);
			if (!Number.isInteger(port)) throw new Error('PORT must be an integer');
			return port;
		}
	}
});
