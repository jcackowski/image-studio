import { describe, expect, it } from 'vitest';
import { checkFile } from '#lib/data/migrate.ts';
import { STEPS, convertible, upgrade, type FileData } from '#lib/data/migrate-steps.ts';
import { DEFAULT_WORKSPACE_FILE } from '#lib/data/test-library.ts';
import { FORMATS, type FileKind } from '#lib/types.ts';

/**
 * One file for each kind and older format, as that version of the app wrote it, with where it lives. Add one with
 * each new step: the tests below convert every sample and run the current check on the result.
 */
const OLD: { kind: FileKind; format: number; path: string; file: FileData }[] = [
	{
		kind: 'workspace',
		format: 1,
		path: 'workspaces/ws_7f3a2c/workspace.json',
		file: { format: 1, id: 'ws_7f3a2c', name: 'Logo', createdAt: '2026-11-01T00:00:00.000Z', trashedAt: null, sourceDir: 'source/Logo', cleanupModel: 'openai/gpt-6-luna' }
	}
];

const KINDS = Object.keys(FORMATS) as FileKind[];
const formatsBelow = (kind: FileKind) => Array.from({ length: FORMATS[kind] - 1 }, (_, i) => i + 1);

describe('conversion steps', () => {
	it("has a step, or null for no conversion, for every format below each kind's current one, and none beyond", () => {
		for (const kind of KINDS) {
			expect(Object.keys(STEPS[kind]).map(Number).sort((a, b) => a - b), kind).toEqual(formatsBelow(kind));
		}
	});

	it('has an old sample for every step that converts', () => {
		for (const kind of KINDS) {
			for (const format of formatsBelow(kind).filter((n) => STEPS[kind][n])) {
				expect(OLD.some((o) => o.kind === kind && o.format === format), `${kind} format ${format}`).toBe(true);
			}
		}
	});

	it.each(OLD)('turns a $kind file of format $format into one that passes the current check', ({ kind, path, file }) => {
		const next = upgrade(kind, file);
		expect(next?.format).toBe(FORMATS[kind]);
		expect(() => checkFile(kind, path, next)).not.toThrow();
	});

	it('gives an old workspace an empty description and no rules, keeping everything else', () => {
		const old = OLD[0].file;
		expect(upgrade('workspace', old)).toEqual({ ...old, format: 2, description: '', rules: [] });
	});

	it('never changes the file it is given', () => {
		const old = Object.freeze({ ...OLD[0].file });
		expect(() => upgrade('workspace', old)).not.toThrow();
		expect(old.format).toBe(1);
	});
});

describe('upgrade', () => {
	it('leaves current files, files from another version and anything without a format number alone', () => {
		expect(upgrade('workspace', DEFAULT_WORKSPACE_FILE)).toBeNull();
		for (const value of [{ format: FORMATS.workspace + 1 }, { format: 0 }, { format: '1' }, { format: 1.5 }, {}, [], 'text', null]) {
			expect(upgrade('workspace', value)).toBeNull();
		}
	});

	it("stops at a format whose step is null, and that kind isn't looked at", () => {
		const step = STEPS.workspace[1];
		STEPS.workspace[1] = null;
		try {
			expect(upgrade('workspace', OLD[0].file)).toBeNull();
			expect(convertible()).not.toContain('workspace');
		} finally {
			STEPS.workspace[1] = step;
		}
		expect(convertible()).toContain('workspace');
	});
});
