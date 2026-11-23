/** POSTs JSON and returns the parsed reply, throwing a readable error on failure. */
export async function postJson<T>(url: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...headers },
		body: JSON.stringify(body)
	});
	return readReply<T>(res);
}

export async function getJson<T>(url: string): Promise<T> {
	return readReply<T>(await fetch(url));
}

async function readReply<T>(res: Response): Promise<T> {
	let data: unknown = null;
	try {
		data = await res.json();
	} catch {
		// Non-JSON replies fall through to the status check below.
	}
	if (!res.ok && !(data && typeof data === 'object' && ('ok' in data || 'kind' in data))) {
		const message = (data as { error?: string; message?: string } | null)?.error ?? (data as { message?: string } | null)?.message;
		throw new Error(message ?? `The server replied with HTTP ${res.status}.`);
	}
	return data as T;
}

export function formatUsd(usd: number): string {
	if (usd === 0) return '$0';
	if (usd < 0.01) return `$${Number(usd.toPrecision(2))}`;
	return `$${usd.toFixed(usd < 1 ? 3 : 2).replace(/0$/, '')}`;
}
