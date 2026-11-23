import { json } from '@sveltejs/kit';
import { importOutput, importSource, listSource, saveRef } from '#lib/server/library.ts';
import type { RequestHandler } from './$types';

/** Source-folder images you can add without dragging from Explorer. */
export const GET: RequestHandler = async () => json({ files: await listSource() });

/**
 * One image per request: a multipart `file`, JSON `{ source: "<name>" }` from the source folder,
 * or JSON `{ output: "outputs/…" }` to refine a generated image.
 */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const type = request.headers.get('content-type') ?? '';
		if (type.startsWith('application/json')) {
			const { source, output } = (await request.json()) as { source?: string; output?: string };
			if (output) return json(await importOutput(output));
			if (!source) return json({ error: 'Missing source file name.' }, { status: 400 });
			return json(await importSource(source));
		}
		const form = await request.formData();
		const file = form.get('file');
		if (!(file instanceof File)) return json({ error: 'Missing file.' }, { status: 400 });
		return json(await saveRef(new Uint8Array(await file.arrayBuffer())));
	} catch (e) {
		return json({ error: (e as Error).message }, { status: 400 });
	}
};
