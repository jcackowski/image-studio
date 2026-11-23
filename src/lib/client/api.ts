export function formatUsd(usd: number): string {
	if (usd === 0) return '$0';
	if (usd < 0.01) return `$${Number(usd.toPrecision(2))}`;
	return `$${usd.toFixed(usd < 1 ? 3 : 2).replace(/0$/, '')}`;
}
