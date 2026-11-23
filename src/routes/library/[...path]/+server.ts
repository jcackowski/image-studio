import { error } from '@sveltejs/kit';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MIME, resolveServable } from '#lib/server/library.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const file = resolveServable(params.path);
	if (!file) error(404, 'Not found');
	let bytes: Buffer;
	try {
		bytes = await readFile(file);
	} catch {
		error(404, 'Not found');
	}
	const ext = path.extname(file).slice(1).toLowerCase().replace('jpeg', 'jpg');
	return new Response(new Uint8Array(bytes), {
		headers: {
			'Content-Type': MIME[ext] ?? 'application/octet-stream',
			'Cache-Control': 'private, max-age=31536000, immutable',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};
