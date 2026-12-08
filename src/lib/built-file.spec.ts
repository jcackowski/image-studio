import { describe, expect, it } from 'vitest';
import { isBuiltFile } from '#lib/built-file.ts';

const root = 'https://app.test/';
const answer = (status: number, type: string) => new Response('x', { status, headers: { 'content-type': type } });

describe('isBuiltFile', () => {
	it('accepts a script or stylesheet sent as itself', () => {
		expect(isBuiltFile(`${root}_app/immutable/assets/a.css`, root, answer(200, 'text/css; charset=UTF-8'))).toBe(true);
		expect(isBuiltFile(`${root}_app/immutable/chunks/a.js`, root, answer(200, 'application/javascript'))).toBe(true);
	});

	it('rejects a page sent under a stylesheet or script name', () => {
		expect(isBuiltFile(`${root}_app/immutable/assets/a.css`, root, answer(200, 'text/html; charset=UTF-8'))).toBe(false);
		expect(isBuiltFile(`${root}_app/immutable/chunks/a.js`, root, answer(200, 'text/html'))).toBe(false);
	});

	it('rejects an error, whatever its type', () => {
		expect(isBuiltFile(`${root}_app/immutable/chunks/a.js`, root, answer(404, 'text/html'))).toBe(false);
		expect(isBuiltFile(`${root}404.html`, root, answer(404, 'text/html'))).toBe(false);
	});

	it('expects a page at the root and for .html files, and nothing else there', () => {
		expect(isBuiltFile(root, root, answer(200, 'text/html; charset=UTF-8'))).toBe(true);
		expect(isBuiltFile(`${root}404.html`, root, answer(200, 'text/html'))).toBe(true);
		expect(isBuiltFile(root, root, answer(200, 'application/javascript'))).toBe(false);
	});
});
