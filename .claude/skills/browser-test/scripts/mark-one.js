// Opens Mark changes from the message box (opening a collapsed phone box first), taps one area at the bottom left of
// the image, types a note and closes the dialog with Done, so the box shows its marked changes.
async (page) => {
	const bar = page.getByRole('button', { name: /show message box/ });
	if (await bar.isVisible().catch(() => false)) {
		await bar.click();
		await page.waitForTimeout(500);
	}
	await page.locator('.ask-btn').click();
	await page.waitForTimeout(1200);
	const bb = await page.getByRole('dialog').locator('img').first().boundingBox();
	await page.mouse.click(bb.x + bb.width * 0.33, bb.y + bb.height * 0.9);
	await page.waitForTimeout(600);
	await page.keyboard.type('Replace the toolbox with the one in image 3');
	await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
	await page.waitForTimeout(800);
}
