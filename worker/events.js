import {
	DEVICES,
	EVENT_NAMES,
	LIVE_HOST,
	MAX_BATCH,
	MAX_BODY,
	SLOT_VALUE,
	SLOTS,
	TRACKED_VIEWS,
	VISIT_ID
} from '../src/lib/usage-events.ts';

const reply = (status) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

/** An event with a known name and view, and only short names or model ids in its slots. */
function isValid(e) {
	return (
		EVENT_NAMES.includes(e?.event) &&
		TRACKED_VIEWS.includes(e.view) &&
		SLOTS.every((s) => e[s] === undefined || (typeof e[s] === 'string' && SLOT_VALUE.test(e[s])))
	);
}

/**
 * Stores a batch of the app's usage events in Workers Analytics Engine, one data point each. Anyone can post here, so
 * only the live site's own batches are read and only known events are kept; the rest are dropped.
 * Each event gets an index of its own: Analytics Engine samples per index, and a batch sharing one loses events.
 * The order of the blobs is the dataset's column order (`internal/docs/analytics.md`): add new ones at the end only.
 */
export async function recordEvents(request, env) {
	if (request.headers.get('Origin') !== `https://${LIVE_HOST}`) return reply(403);
	if (Number(request.headers.get('Content-Length')) > MAX_BODY) return reply(413);
	// One allowance for everyone at a Cloudflare location: a visit id can be made up and an IP address can be shared.
	if (!(await env.EVENTS_LIMIT.limit({ key: 'events' })).success) return reply(429);

	const text = await request.text();
	if (text.length > MAX_BODY) return reply(413);
	let batch;
	try {
		batch = JSON.parse(text);
	} catch {
		return reply(400);
	}
	const { visit, device, events } = batch ?? {};
	if (typeof visit !== 'string' || !VISIT_ID.test(visit) || !DEVICES.includes(device)) return reply(400);
	if (!Array.isArray(events) || events.length > MAX_BATCH) return reply(400);

	const country = request.cf?.country ?? '';
	for (const e of events.filter(isValid)) {
		env.EVENTS.writeDataPoint({
			indexes: [crypto.randomUUID()],
			blobs: [e.event, e.view, ...SLOTS.map((s) => e[s] ?? ''), country, device, visit],
			doubles: [Number.isFinite(e.at) ? e.at : 0]
		});
	}
	return reply(204);
}
