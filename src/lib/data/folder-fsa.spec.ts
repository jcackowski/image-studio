import { describe, expect, it } from 'vitest';
import { handleFolder } from './folder-fsa';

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

	it('does not retry other errors', async () => {
		const f = fakeRoot(1, 'NotAllowedError');
		await expect(handleFolder(f.root).write('a.jpg', new Uint8Array([1]))).rejects.toThrow();
		expect(f.streams()).toBe(1);
	});
});
