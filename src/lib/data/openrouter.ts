const API = 'https://openrouter.ai/api/v1';

export type ErrorKind = 'transient' | 'terminal';

const TRANSIENT = new Set([408, 429, 500, 502, 503, 504, 524, 529]);

/** Transient errors are worth retrying with the next model; terminal ones stop the chain. */
export function classifyStatus(status: number): ErrorKind {
	if (TRANSIENT.has(status) || status >= 500) return 'transient';
	return 'terminal';
}

const PLAIN: Record<number, string> = {
	400: 'OpenRouter rejected the request as invalid.',
	401: 'The OpenRouter API key is missing or invalid.',
	402: 'Your OpenRouter account or key is out of credits. Add credits at openrouter.ai/credits.',
	403: "OpenRouter refused the request: this key's spending limit was reached, or moderation blocked it. Raise the limit at openrouter.ai/settings/keys.",
	413: 'The request is too large (try fewer or smaller references).',
	429: 'Rate limited by OpenRouter.',
	502: 'The model failed to generate (not billed).'
};

export class OpenRouterError extends Error {
	constructor(
		readonly status: number,
		readonly kind: ErrorKind,
		message: string,
		readonly detail = ''
	) {
		super(message);
	}
}

export async function openrouter<T>(
	path: string,
	opts: { method?: 'GET' | 'POST'; body?: unknown; key?: string; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<T> {
	const headers: Record<string, string> = { 'X-Title': 'AI Image Studio' };
	if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
	if (opts.key) headers.Authorization = `Bearer ${opts.key}`;

	let res: Response;
	try {
		res = await fetch(API + path, {
			method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
			headers,
			body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
			signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(opts.timeoutMs ?? 300_000)]) : AbortSignal.timeout(opts.timeoutMs ?? 300_000)
		});
	} catch (e) {
		if (opts.signal?.aborted) throw new OpenRouterError(0, 'terminal', 'Stopped.');
		throw new OpenRouterError(0, 'transient', `Network error: ${(e as Error).message}`);
	}

	const text = await res.text();
	if (!res.ok) {
		const kind = classifyStatus(res.status);
		const message = PLAIN[res.status] ?? `OpenRouter returned HTTP ${res.status}.`;
		throw new OpenRouterError(res.status, kind, message, text.slice(0, 1500));
	}
	try {
		return JSON.parse(text) as T;
	} catch {
		throw new OpenRouterError(res.status, 'transient', 'OpenRouter sent a response that is not JSON.', text.slice(0, 500));
	}
}
