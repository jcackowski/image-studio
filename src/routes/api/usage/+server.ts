import { json } from '@sveltejs/kit';
import { summarizeUsage } from '#lib/usage-summary.ts';
import { accountUsage, readUsage } from '#lib/server/usage.ts';
import type { RequestHandler } from './$types';

/** Local usage summary, plus this key's OpenRouter usage when it can be fetched. */
export const GET: RequestHandler = async () => {
	const summary = summarizeUsage(await readUsage(), new Date());
	let account = null;
	let accountError: string | null = null;
	try {
		account = await accountUsage();
	} catch (e) {
		accountError = (e as Error).message;
	}
	return json({ summary, account, accountError });
};
