import { OPENROUTER_API_KEY } from '$app/env/private';
import { CLEANUP_CHAIN } from '../config';
import type { Attempt, CleanupResult, Draft } from '../types';
import { buildCleanupBody, cacheKey, parseDraft, type CleanupInput } from './cleanup-core';
import { readCache, writeCache } from './library';
import { OpenRouterError, openrouter } from './openrouter';

interface ChatResponse {
	choices?: { message?: { content?: string | null } }[];
}

export async function cleanup(input: CleanupInput): Promise<CleanupResult> {
	const attempts: Attempt[] = [];
	for (const model of CLEANUP_CHAIN) {
		const key = cacheKey(input, model);
		const hit = await readCache<Draft>('cleanup', key);
		if (hit) return { ok: true, draft: hit, model, cached: true, attempts };

		try {
			const res = await openrouter<ChatResponse>('/chat/completions', {
				key: OPENROUTER_API_KEY,
				body: buildCleanupBody(input, model),
				timeoutMs: 120_000
			});
			const content = res.choices?.[0]?.message?.content;
			if (!content) throw new Error('The reply was empty.');
			const draft = parseDraft(content, input);
			await writeCache('cleanup', key, draft);
			return { ok: true, draft, model, cached: false, attempts };
		} catch (e) {
			if (e instanceof OpenRouterError && e.kind === 'terminal') {
				attempts.push({ model, error: `${e.message} ${e.detail}`.trim() });
				return { ok: false, attempts, message: e.message };
			}
			attempts.push({ model, error: e instanceof OpenRouterError ? `${e.message} ${e.detail}`.trim() : (e as Error).message });
		}
	}
	return { ok: false, attempts, message: 'All free cleanup models failed.' };
}
