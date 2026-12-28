import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { model: string; body: Record<string, unknown> }[] = [];
let reply: (model: string, signal?: AbortSignal) => Promise<unknown>;

vi.mock('#lib/data/openrouter.ts', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/data/openrouter.ts')>();
	return {
		...real,
		openrouter: (_path: string, opts: { body: Record<string, unknown>; signal?: AbortSignal }) => {
			calls.push({ model: opts.body.model as string, body: opts.body });
			return reply(opts.body.model as string, opts.signal);
		}
	};
});
vi.mock('#lib/data/catalog.ts', () => ({ chatParams: async (id: string) => (id === 'paid/model' ? ['seed'] : []) }));
vi.mock('#lib/data/context.ts', () => ({ apiKey: () => 'key' }));
const usage: unknown[] = [];
vi.mock('#lib/data/usage.ts', () => ({ recordUsage: async (e: unknown) => void usage.push(e) }));

const { runChain } = await import('#lib/data/chat-chain.ts');
const { OpenRouterError } = await import('#lib/data/openrouter.ts');

const ok = (content: string) => ({ choices: [{ message: { content } }], usage: { cost: 0.001, total_tokens: 50 } });
const call = (signal?: AbortSignal) => ({
	kind: 'cleanup' as const,
	workspace: 'default',
	session: 's_0123456789ab',
	body: (model: string, params: string[]) => ({ model, params }),
	parse: (content: string) => {
		if (content === 'bad') throw new Error('unusable');
		return content.toUpperCase();
	},
	signal
});

beforeEach(() => {
	calls.length = 0;
	usage.length = 0;
});

describe('runChain', () => {
	it('moves past transient failures and unusable replies, logging every reply', async () => {
		reply = async (m) => {
			if (m === 'a') throw new OpenRouterError(429, 'transient', 'Rate limited by OpenRouter.');
			return ok(m === 'b' ? 'bad' : 'fine');
		};
		const res = await runChain(['a', 'b', 'c'], call());
		expect(res).toMatchObject({ ok: true, value: 'FINE', model: 'c', costUsd: 0.002 });
		expect(res.attempts.map((a) => a.model)).toEqual(['a', 'b']);
		expect(usage).toHaveLength(2);
		expect(usage[0]).toMatchObject({ kind: 'cleanup', model: 'b', costUsd: 0.001, workspace: 'default', session: 's_0123456789ab' });
	});

	it('stops at a terminal failure', async () => {
		reply = async () => {
			throw new OpenRouterError(401, 'terminal', 'The OpenRouter API key is missing or invalid.');
		};
		const res = await runChain(['a', 'b'], call());
		expect(res).toMatchObject({ ok: false, message: 'The OpenRouter API key is missing or invalid.' });
		expect(calls).toHaveLength(1);
	});

	it('passes each model the parameters it accepts', async () => {
		reply = async () => ok('x');
		await runChain(['paid/model'], call());
		expect(calls[0].body.params).toEqual(['seed']);
	});

	it('stops the chain when aborted, without trying more models', async () => {
		const ctrl = new AbortController();
		reply = (_m, signal) =>
			new Promise((_, reject) => {
				const stop = () => reject(new OpenRouterError(0, 'terminal', 'Stopped.'));
				if (signal?.aborted) stop();
				else signal?.addEventListener('abort', stop);
			});
		const pending = runChain(['a', 'b'], call(ctrl.signal));
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		ctrl.abort();
		expect(await pending).toMatchObject({ ok: false, stopped: true });
		expect(calls).toHaveLength(1);
	});

	it('logs but does not cache a reply that arrives as it is stopped', async () => {
		const ctrl = new AbortController();
		const writes: string[] = [];
		reply = async () => {
			ctrl.abort();
			return ok('late');
		};
		const res = await runChain(['a', 'b'], {
			...call(ctrl.signal),
			cache: { read: async () => null, write: async (m) => void writes.push(m) }
		});
		expect(res).toMatchObject({ ok: false, stopped: true });
		expect(usage).toHaveLength(1);
		expect(writes).toEqual([]);
		expect(calls).toHaveLength(1);
	});
});
