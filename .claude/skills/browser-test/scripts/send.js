// Sends the text in the open session's message box (or "Test message N" when it is empty) and waits for the
// image, a failure, or a dialog (such as the paid-model fallback). Returns the last chat entry and any alert.
// Live runs: this spends money. Mocked runs: free.
async (page) => {
	const box = page.getByRole('textbox', { name: 'Message' });
	const before = await page.locator('.messages > li.message:not(.pending)').count();
	if (!(await box.inputValue()).trim()) await box.fill(`Test message ${before + 1}`);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await page
		.waitForFunction((n) => document.querySelectorAll('.messages > li.message:not(.pending)').length > n || document.querySelector('dialog[open]'), before, { timeout: 115000 })
		.catch(() => {});
	await page.waitForTimeout(1000);
	return {
		last: (await page.locator('.messages > li').last().innerText()).slice(-300),
		dialog: await page.locator('dialog[open]').count(),
		alerts: (await page.getByRole('alert').allInnerTexts()).filter((t) => t.trim())
	};
}
