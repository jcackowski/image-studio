import { readPref, writePref } from '#lib/client/prefs.ts';

/** A section that can be hidden, remembered in this browser under `key`. Starts open when nothing is saved. */
export class Collapsible {
	hidden = $state(false);

	constructor(readonly key: string) {
		this.hidden = readPref(key) === '1';
	}

	toggle() {
		this.hidden = !this.hidden;
		writePref(this.key, this.hidden ? '1' : '0');
	}
}
