import { getContext, setContext } from 'svelte';

/** Shows the user a message about something that went wrong. */
export type ReportError = (text: string) => void;

const KEY = Symbol('report-error');

/** Gives the shared components inside this one (menus) a way to report an error, without their knowing the app's state. */
export function setReportError(report: ReportError): void {
	setContext(KEY, report);
}

/** How to report an error here, if anything shows them; call while a component starts. */
export function getReportError(): ReportError | undefined {
	return getContext<ReportError | undefined>(KEY);
}
