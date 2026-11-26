// Whether the page scrolls sideways, and the elements in an open dialog that are wider than their box.
// Screen-reader-only labels (.visually-hidden) are 1px on purpose and are left out.
async (page) =>
	page.evaluate(() => {
		const out = { width: window.innerWidth, pageScrollsSideways: document.documentElement.scrollWidth > window.innerWidth, dialogOverflow: [] };
		const d = document.querySelector('dialog[open]');
		if (d) {
			for (const el of d.querySelectorAll('*')) {
				if (el.closest('.visually-hidden')) continue;
				if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible') out.dialogOverflow.push(`${el.tagName}.${el.className} ${el.scrollWidth}>${el.clientWidth}`);
			}
		}
		return out;
	})
