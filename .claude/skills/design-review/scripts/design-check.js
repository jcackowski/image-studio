// Measured design findings for the open dialog, or the whole page when none is open.
// Each list holds up to 12 samples; `counts` has the full totals.
// - sideways: the page scrolls sideways, or elements reach past the right edge of the window.
// - clipped: text cut off by overflow without an ellipsis (an ellipsis is listed under `truncated`).
// - smallTargets: controls under --target-min (24px) in either direction that crowd another control (the WCAG 2.5.8
//   spacing exception); links inside running text are exempt.
// - lowContrast: text under 4.5:1 (3:1 for large text) against the nearest solid background; disabled controls are exempt.
// - noFocusRing: focusable controls that show no outline or box-shadow when focused from the keyboard.
// - offToken: colours not produced by a token in tokens.css, font sizes off the --step scale, and gaps or
//   paddings off the 4px grid (1px and 2px are allowed for hairlines and fine tuning).
// - nearMisses: stacked sibling boxes whose left edges differ by 0.5–3px, which reads as a mistake.
// Screen-reader-only content (.visually-hidden) is left out.
// A Shift press first: after a mouse click, Chrome doesn't match :focus-visible on the first control focused by script.
async (page) => {
	await page.keyboard.press('Shift');
	return page.evaluate(async () => {
		const MAX = 12;
		const root = document.querySelector('dialog[open]') ?? document.body;
		const out = { scope: root === document.body ? 'page' : 'dialog', width: innerWidth, theme: document.documentElement.dataset.theme ?? 'system', counts: {} };
		const lists = ['sideways', 'clipped', 'truncated', 'smallTargets', 'lowContrast', 'noFocusRing', 'offToken', 'nearMisses'];
		for (const k of lists) out[k] = [];
		const add = (k, v) => {
			out.counts[k] = (out.counts[k] ?? 0) + 1;
			if (out[k].length < MAX) out[k].push(v);
		};

		const name = (el) => {
			const cls = [...el.classList].filter((c) => !c.startsWith('svelte-')).join('.');
			const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
			return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${label ? ` "${label}"` : ''}`;
		};
		const box = (el) => {
			const r = el.getBoundingClientRect();
			return `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
		};
		const visible = (el) => {
			if (el.closest('.visually-hidden, [hidden], [inert]')) return false;
			const r = el.getBoundingClientRect();
			if (r.width <= 1 || r.height <= 1) return false;
			const s = getComputedStyle(el);
			return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
		};
		const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());

		// Colours the tokens resolve to in the current theme.
		const tokenNames = ['--bg', '--surface', '--surface-2', '--grid', '--control', '--text', '--text-2', '--accent', '--accent-text', '--accent-soft', '--ticket', '--danger', '--ok', '--focus', '--backdrop', '--backdrop-strong'];
		const probe = document.createElement('div');
		document.body.append(probe);
		const tokenColours = new Set(['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']);
		for (const t of tokenNames) {
			probe.style.color = `var(${t})`;
			tokenColours.add(getComputedStyle(probe).color);
		}
		probe.remove();

		const parse = (c) => {
			const m = c.match(/rgba?\(([^)]+)\)/);
			if (!m) return null;
			const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
			return { r, g, b, a };
		};
		const lum = ({ r, g, b }) => {
			const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
			return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
		};
		const ratio = (a, b) => {
			const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
			return (hi + 0.05) / (lo + 0.05);
		};
		const backgroundOf = (el) => {
			for (let n = el; n; n = n.parentElement) {
				const s = getComputedStyle(n);
				if (s.backgroundImage !== 'none' && n.tagName !== 'SELECT') return null;
				const c = parse(s.backgroundColor);
				if (c && c.a >= 0.99) return c;
				if (c && c.a > 0) return null;
			}
			return parse(getComputedStyle(document.body).backgroundColor);
		};

		const steps = new Set([12, 13, 15, 17, 22, 28]);
		const offGrid = (v) => {
			const px = parseFloat(v);
			return Number.isFinite(px) && px > 2 && Math.abs(px / 4 - Math.round(px / 4)) > 0.01;
		};

		const page = document.documentElement;
		if (page.scrollWidth > innerWidth) add('sideways', `page is ${page.scrollWidth}px wide in a ${innerWidth}px window`);

		const els = [...root.querySelectorAll('*')].filter((el) => !el.closest('svg') && visible(el));
		const interactive = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=radio], [role=checkbox], [role=menuitem], [role=option], [tabindex]:not([tabindex="-1"])';
		const targets = els.filter((e) => e.matches(interactive)).map((e) => [e, e.getBoundingClientRect()]);
		// WCAG 2.5.8 spacing exception: an undersized target passes when a 24px square centred on it
		// touches no other target.
		const crowded = (el, r) => {
			const cx = r.x + r.width / 2;
			const cy = r.y + r.height / 2;
			const [l, t, rt, b] = [cx - 12, cy - 12, cx + 12, cy + 12];
			return targets.some(([o, or]) => o !== el && !o.contains(el) && !el.contains(o) && or.left < rt && or.right > l && or.top < b && or.bottom > t);
		};

		for (const el of els) {
			const s = getComputedStyle(el);
			const r = el.getBoundingClientRect();

			if (r.right > innerWidth + 1 && !el.closest('[style*="overflow"], .scroller') && s.position !== 'fixed') add('sideways', `${name(el)} ends at ${Math.round(r.right)}px`);

			if (ownText(el) || el.matches('input, textarea')) {
				const xClip = el.scrollWidth > el.clientWidth + 1 && s.overflowX !== 'visible';
				const yClip = el.scrollHeight > el.clientHeight + 1 && s.overflowY === 'hidden';
				if ((xClip || yClip) && !el.matches('input, textarea')) {
					const ellipsis = s.textOverflow === 'ellipsis' || Number(s.webkitLineClamp) > 0;
					add(ellipsis ? 'truncated' : 'clipped', `${name(el)} ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`);
				}

				const fg = parse(s.color);
				const bg = backgroundOf(el);
				const disabled = el.closest(':disabled, [aria-disabled=true]');
				if (fg && bg && !disabled && ownText(el)) {
					const size = parseFloat(s.fontSize);
					const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
					const c = ratio(fg, bg);
					if (c < (large ? 3 : 4.5)) add('lowContrast', `${name(el)} ${c.toFixed(2)}:1 (${s.color} on rgb(${bg.r}, ${bg.g}, ${bg.b}))`);
				}

				// .mono is set at 0.92em of the text around it (global.css), so its base size is what must be on the scale.
				const mono = el.closest('.mono');
				const base = mono ? parseFloat(getComputedStyle(mono.parentElement ?? mono).fontSize) : parseFloat(s.fontSize);
				if (ownText(el) && !steps.has(Math.round(base * 100) / 100)) add('offToken', `${name(el)} font-size ${s.fontSize}`);
			}

			for (const prop of ['color', 'backgroundColor', 'borderTopColor']) {
				if (prop === 'borderTopColor' && parseFloat(s.borderTopWidth) === 0) continue;
				if (prop === 'color' && !ownText(el)) continue;
				const c = s[prop];
				if (!tokenColours.has(c)) add('offToken', `${name(el)} ${prop} ${c}`);
			}
			for (const prop of ['rowGap', 'columnGap', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) {
				if (offGrid(s[prop])) add('offToken', `${name(el)} ${prop} ${s[prop]}`);
			}

			if (el.matches(interactive)) {
				const inText = el.matches('a') && el.parentElement?.closest('p, li') && s.display === 'inline';
				// A control inside its label is clicked through the whole label.
				const hit = (el.matches('input') && el.closest('label')) || el;
				const hr = hit.getBoundingClientRect();
				if (!inText && (hr.width < 24 || hr.height < 24) && crowded(el, hr)) add('smallTargets', `${name(hit)} ${box(hit)}`);
			}

			// Only boxes people see as shapes (a border or a background) are compared; inline text of
			// different sizes differs in height by design.
			const shaped = (k) => {
				const ks = getComputedStyle(k);
				return !ks.display.startsWith('inline') || parseFloat(ks.borderTopWidth) > 0 || parse(ks.backgroundColor)?.a > 0;
			};
			const kids = [...el.children].filter((k) => visible(k) && shaped(k));
			const stacked = !s.display.includes('flex') || s.flexDirection.startsWith('column');
			if (stacked && !s.display.includes('grid') && kids.length > 1) {
				const lefts = kids.map((k) => k.getBoundingClientRect().left);
				for (let i = 1; i < lefts.length; i++) {
					const d = Math.abs(lefts[i] - lefts[0]);
					if (d >= 0.5 && d <= 3) {
						add('nearMisses', `left edges in ${name(el)}: ${name(kids[0])} vs ${name(kids[i])} differ by ${d.toFixed(1)}px`);
						break;
					}
				}
			}
		}

		// Focus each control from the keyboard's point of view and see whether anything shows.
		const before = document.activeElement;
		for (const el of els.filter((e) => e.matches(interactive) && !e.matches(':disabled'))) {
			el.focus({ focusVisible: true, preventScroll: true });
			if (document.activeElement !== el) continue;
			// A ring may be drawn on a wrapper instead (`.choice:has(input:focus-visible)`), so look three levels up.
			let ring = false;
			for (let n = el, i = 0; n && i < 4 && !ring; n = n.parentElement, i++) {
				const s = getComputedStyle(n);
				ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
			}
			if (!ring) add('noFocusRing', name(el));
		}
		if (before instanceof HTMLElement) before.focus({ preventScroll: true });
		else document.activeElement?.blur?.();

		for (const k of lists) if (!out[k].length) delete out[k];
		return out;
	});
}
