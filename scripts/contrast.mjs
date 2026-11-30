// Measures WCAG contrast for the token pairs the UI uses, in light and dark mode.
// Usage: node scripts/contrast.mjs [--json | --quiet]   (--quiet prints only failures; npm run check uses it)
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/lib/styles/tokens.css', import.meta.url), 'utf8');

// A colour token is either one hex for both themes or light-dark(#light, #dark).
const light = {};
const dark = {};
for (const m of css.matchAll(/--([\w-]+):\s*(?:(#[0-9a-f]{6})|light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\))/gi)) {
	const [, name, both, l, d] = m;
	light[name] = (both ?? l).toLowerCase();
	dark[name] = (both ?? d).toLowerCase();
}

function lum(hex) {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
	const f = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) {
	const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
	return (x + 0.05) / (y + 0.05);
}

// [foreground, background, minimum, what it is]
const PAIRS = [
	['text', 'bg', 4.5, 'text on the chrome'],
	['text', 'surface', 4.5, 'text on panels'],
	['text', 'surface-2', 4.5, 'text on wells and hover'],
	['text', 'ticket', 4.5, 'ticket text'],
	['text', 'accent-soft', 4.5, 'selected nav item'],
	['text-2', 'bg', 4.5, 'secondary text on the chrome'],
	['text-2', 'surface', 4.5, 'secondary text on panels'],
	['text-2', 'ticket', 4.5, 'secondary text on the ticket'],
	['text-2', 'accent-soft', 3, 'Rename icon on the selected workspace'],
	['accent-text', 'accent', 4.5, 'primary button label'],
	['accent', 'surface', 4.5, 'links and accent text on panels'],
	['accent', 'ticket', 3, 'primary button edge on the ticket'],
	['danger', 'surface', 4.5, 'error text on panels'],
	['danger', 'ticket', 4.5, 'adjustment notes on the ticket'],
	['ok', 'surface', 4.5, 'success text on panels'],
	['ok', 'bg', 4.5, 'phone References tab label while references are on'],
	['control', 'surface', 3, 'control outlines on panels'],
	['control', 'bg', 3, 'control outlines on the chrome'],
	['control', 'ticket', 3, 'control outlines on the ticket'],
	['focus', 'surface', 3, 'focus ring on panels'],
	['focus', 'bg', 3, 'focus ring on the chrome'],
	['focus', 'ticket', 3, 'focus ring on the ticket'],
	['text-2', 'surface-2', 4.5, 'setup: key details in the connected box, limit estimate on hover'],
	['accent', 'surface-2', 4.5, 'setup: link in the connected box'],
	['danger', 'surface-2', 4.5, 'setup: key problem in the connected box'],
	['control', 'surface-2', 3, 'setup: limit choice outline on hover'],
	['control', 'accent-soft', 3, 'refining banner: unpinned aspect outline'],
	['text-2', 'accent-soft', 4.5, 'Change list: "from #N" on the highlighted image'],
	['accent', 'accent-soft', 3, 'Change list: working-image mark on the highlighted image'],
	['danger', 'accent-soft', 3, 'recipe pill: Remove icon on hover'],
	['danger', 'accent-soft', 4.5, 'menu: Delete… while highlighted'],
	...[1, 2, 3, 4, 5].flatMap((n) => [
		['mark-text', `mark-${n}`, 4.5, `Marked changes: area ${n}'s number on its badge`],
		[`mark-${n}`, 'surface', 3, `Marked changes: area ${n}'s badge in the dialog's list`],
		[`mark-${n}`, 'ticket', 3, `Marked changes: area ${n}'s badge in the message box`]
	]),
];

const rows = [];
for (const [mode, t] of [['light', light], ['dark', dark]]) {
	for (const [fg, bg, min, what] of PAIRS) {
		const r = ratio(t[fg], t[bg]);
		rows.push({ mode, fg, bg, fgHex: t[fg], bgHex: t[bg], ratio: Math.round(r * 100) / 100, min, pass: r >= min, what });
	}
}

if (process.argv.includes('--json')) {
	console.log(JSON.stringify(rows, null, 2));
} else {
	const quiet = process.argv.includes('--quiet');
	for (const r of rows) {
		if (quiet && r.pass) continue;
		console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.mode.padEnd(5)}  ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min})  ${r.fg} on ${r.bg}  ${r.what}`);
	}
	const failed = rows.filter((r) => !r.pass).length;
	console.log(failed ? `\n${failed} pair(s) fail` : '\nAll pairs pass');
	process.exitCode = failed ? 1 : 0;
}
