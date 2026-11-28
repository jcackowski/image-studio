import { describe, expect, it } from 'vitest';
import { FolderUnavailableError, handleFolder } from '#lib/data/folder-fsa.ts';
import { BROWSER_WORDING } from '#lib/data/browser-storage.ts';

/** A one-file stand-in for a picked folder whose close() fails the first `failures` times. */
function fakeRoot(failures: number, name = 'InvalidStateError') {
	let content: Uint8Array = new Uint8Array();
	let left = failures;
	let streams = 0;
	const fileHandle = {
		kind: 'file',
		async getFile() {
			return new Blob([content as Uint8Array<ArrayBuffer>]);
		},
		async createWritable() {
			streams++;
			let pending: Uint8Array = new Uint8Array();
			return {
				async write(data: Uint8Array | string) {
					pending = typeof data === 'string' ? new TextEncoder().encode(data) : data;
				},
				async seek() {},
				async close() {
					if (left > 0) {
						left--;
						throw new DOMException('The state had changed since it was read from disk.', name);
					}
					content = pending;
				},
				async abort() {}
			};
		}
	};
	const root = {
		name: 'lib',
		entries: () => ({ next: async () => ({ done: true, value: undefined }) }),
		async getFileHandle() {
			return fileHandle;
		}
	} as unknown as FileSystemDirectoryHandle;
	return { root, content: () => content, streams: () => streams };
}

describe('handleFolder writes', () => {
	it('writes again when close() reports the new file changed underneath it', async () => {
		const f = fakeRoot(2);
		await handleFolder(f.root).write('a.jpg', new Uint8Array([1, 2, 3]));
		expect(f.content()).toEqual(new Uint8Array([1, 2, 3]));
		expect(f.streams()).toBe(3);
	});

	it('gives up after three attempts', async () => {
		const f = fakeRoot(3);
		await expect(handleFolder(f.root).write('a.jpg', new Uint8Array([1]))).rejects.toThrow(/state had changed/);
		expect(f.streams()).toBe(3);
	});

	it('does not retry other errors, and explains lost access plainly', async () => {
		const f = fakeRoot(1, 'NotAllowedError');
		const err = await handleFolder(f.root).write('a.jpg', new Uint8Array([1])).catch((e) => e);
		expect(err).toBeInstanceOf(FolderUnavailableError);
		expect(err.message).toMatch(/no longer has access to the library folder "lib"/);
		expect(f.streams()).toBe(1);
	});
});

/** A folder whose lookups find nothing; `gone` makes the folder itself report NotFoundError too. */
function emptyRoot(gone: boolean) {
	const notFound = () => Promise.reject(new DOMException('Not found.', 'NotFoundError'));
	return {
		name: 'lib',
		getFileHandle: notFound,
		getDirectoryHandle: notFound,
		entries: () => ({ next: () => (gone ? notFound() : Promise.resolve({ done: true, value: undefined })) })
	} as unknown as FileSystemDirectoryHandle;
}

describe('handleFolder when things are missing', () => {
	it('treats a missing file inside the folder as normal', async () => {
		const f = handleFolder(emptyRoot(false));
		expect(await f.read('outputs/2026-11/a.json')).toBeNull();
		expect(await f.list('trash')).toEqual([]);
	});

	it('says so when the folder itself has gone', async () => {
		const f = handleFolder(emptyRoot(true));
		const err = await f.read('outputs/2026-11/a.json').catch((e) => e);
		expect(err).toBeInstanceOf(FolderUnavailableError);
		expect(err.message).toMatch(/"lib" can't be found\. It may have been moved, renamed or deleted/);
		await expect(f.list('outputs')).rejects.toBeInstanceOf(FolderUnavailableError);
	});

	it('describes browser storage, not a moved folder, for a library kept in the browser', async () => {
		const gone = await handleFolder(emptyRoot(true), BROWSER_WORDING).read('a.json').catch((e) => e);
		expect(gone).toBeInstanceOf(FolderUnavailableError);
		expect(gone.message).toMatch(/library stored in this browser can't be read/);
		expect(gone.message).not.toMatch(/moved/);
		const denied = await handleFolder(fakeRoot(1, 'NotAllowedError').root, BROWSER_WORDING).write('a.jpg', new Uint8Array([1])).catch((e) => e);
		expect(denied.message).toMatch(/no longer lets the page use the library stored in it/);
	});
});
