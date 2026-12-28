import { FORMATS } from '#lib/types.ts';
import type { Attempt, UsageEntry } from '#lib/types.ts';
import { chatParams } from '#lib/data/catalog.ts';
import { apiKey } from '#lib/data/context.ts';
import { OpenRouterError, openrouter } from '#lib/data/openrouter.ts';
import { recordUsage } from '#lib/data/usage.ts';

interface ChatResponse {
	choices?: { message?: { content?: string | null } }[];
	usage?: { total_tokens?: number; cost?: number };
}

export type ChainResult<T> =
	| {
			ok: true;
			value: T;
			model: string;
			cached: boolean;
			/** What every reply cost, including ones that couldn't be used; 0 for a saved answer. */
			costUsd: number;
			attempts: Attempt[];
	  }
	| { ok: false; attempts: Attempt[]; message: string; stopped?: boolean };

export interface ChainCall<T> {
	/** The usage log's name for the call. */
	kind: Exclude<UsageEntry['kind'], 'image'>;
	/** The workspace the call is made for, logged with it; null when it isn't made for one. */
	workspace: string | null;
	/** The session the call is made for, logged with it; null when it isn't made for one. */
	session: string | null;
	/** The request for one model, given the parameters it accepts. */
	body: (model: string, params: string[]) => unknown;
	/** Turns the reply into a value; throwing moves on to the next model. */
	parse: (content: string) => T;
	/** Aborting stops the call in progress and the rest of the chain. */
	signal?: AbortSignal;
	timeoutMs?: number;
	/** A saved answer for a model, checked before calling it, and where to save a new one. */
	cache?: { read: (model: string) => Promise<T | null>; write: (model: string, value: T) => Promise<void> };
}

const STOPPED = 'Stopped.';

/**
 * Tries each model in turn until one gives a usable reply. A transient failure (rate limit, timeout,
 * unreadable reply) moves on to the next model; a terminal one (bad key, out of credits) stops the chain.
 * Every reply is logged in usage, even one that can't be used, since it may have cost money.
 */
export async function runChain<T>(models: string[], call: ChainCall<T>): Promise<ChainResult<T>> {
	const attempts: Attempt[] = [];
	let costUsd = 0;
	for (const model of models) {
		if (call.signal?.aborted) return { ok: false, attempts, message: STOPPED, stopped: true };
		const hit = await call.cache?.read(model);
		if (hit) return { ok: true, value: hit, model, cached: true, costUsd, attempts };
		try {
			const res = await openrouter<ChatResponse>('/chat/completions', {
				key: apiKey(),
				body: call.body(model, await chatParams(model)),
				timeoutMs: call.timeoutMs ?? 120_000,
				signal: call.signal
			});
			const content = res.choices?.[0]?.message?.content;
			if (!content) throw new Error('The reply was empty.');
			costUsd += res.usage?.cost ?? 0;
			await recordUsage({
				format: FORMATS.usage,
				at: new Date().toISOString(),
				kind: call.kind,
				model,
				costUsd: typeof res.usage?.cost === 'number' ? res.usage.cost : null,
				tokens: typeof res.usage?.total_tokens === 'number' ? res.usage.total_tokens : null,
				workspace: call.workspace,
				session: call.session,
				resultId: null,
				parentId: null,
				title: null
			});
			const value = call.parse(content);
			// A reply that arrives as it is stopped is logged above (it may have cost money) but not saved.
			if (call.signal?.aborted) return { ok: false, attempts, message: STOPPED, stopped: true };
			await call.cache?.write(model, value);
			return { ok: true, value, model, cached: false, costUsd, attempts };
		} catch (e) {
			if (call.signal?.aborted) return { ok: false, attempts, message: STOPPED, stopped: true };
			const error = e instanceof OpenRouterError ? `${e.message} ${e.detail}`.trim() : (e as Error).message;
			attempts.push({ model, error });
			if (e instanceof OpenRouterError && e.kind === 'terminal') return { ok: false, attempts, message: e.message };
		}
	}
	return { ok: false, attempts, message: models.length > 1 ? 'Every model tried failed.' : 'The model failed.' };
}
