/** Takes away the loading mark that app.html shows from the first moment, once there is something to see instead. */
export function endBoot(): void {
	document.getElementById('boot')?.remove();
}
