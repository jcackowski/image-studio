// The open session at a glance: chat entries (markers in [brackets]), the Working on line, the Keep and
// summary, shot headings and frames in the history, the recipe pills, the reference pills (with their tooltip
// text: Sent as Image N, Left out…), and any status or alert text.
async (page) => ({
	url: page.url(),
	chat: await page
		.locator('.messages > li')
		.evaluateAll((els) => els.map((e) => (e.classList.contains('marker') ? `[${e.textContent.trim()}]` : (e.querySelector('.text')?.textContent ?? '').slice(0, 60)))),
	working: await page
		.locator('.composer .what')
		.first()
		.innerText()
		.then((t) => t.replace(/\s+/g, ' '))
		.catch(() => null),
	lines: await page.locator('.composer .line').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim())),
	shots: await page.locator('.shot-h').allInnerTexts(),
	frames: await page.locator('.frames').evaluateAll((ols) => ols.map((ol) => [...ol.querySelectorAll('.label .mono')].map((x) => x.textContent).join(' '))),
	recipes: await page.locator('.composer .pill').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim())),
	refs: await page
		.locator('.composer .chip.ref')
		.evaluateAll((els) => els.map((e) => `${e.getAttribute('aria-pressed') === 'true' ? '[x]' : '[ ]'} ${e.textContent.replace(/\s+/g, ' ').trim()}`)),
	status: (await page.locator('[role=status]').allInnerTexts()).filter((t) => t.trim()),
	alerts: (await page.getByRole('alert').allInnerTexts()).filter((t) => t.trim())
})
