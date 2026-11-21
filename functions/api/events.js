const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const nonnegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const eventFields = {
  game_started: { character: value => ['hero', 'boxer', 'lera'].includes(value) },
  play_time: { active_seconds: value => Number.isFinite(value) && value > 0 && value <= 3600 },
  night_started: { wave: nonnegativeInteger },
  night_completed: { wave: nonnegativeInteger, shot_down: nonnegativeInteger },
  day_started: { wave: nonnegativeInteger },
  turret_entered: { wave: nonnegativeInteger, entry: value => ['voluntary', 'forced'].includes(value) },
  drone_destroyed: { source: value => ['gun', 'missile', 'fishing', 'giant', 'tram-whip', 'tram-chain'].includes(value) },
};

function deviceType(headers) {
  const agent = headers.get('User-Agent') ?? '';
  if (/iPad|Tablet|PlayBook/i.test(agent)) return 'tablet';
  if (headers.get('Sec-CH-UA-Mobile') === '?1' || /Mobile|iPhone|iPod/i.test(agent)) return 'mobile';
  if (/Android/i.test(agent)) return 'tablet';
  if (/Windows NT|Macintosh|X11|Linux|CrOS/i.test(agent)) return 'desktop';
  return 'unknown';
}

async function readEvent(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(1024);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
    if (size + value.length > bytes.length) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, size);
    size += value.length;
  }
}

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.headers.get('Origin') !== new URL(request.url).origin) return new Response(null, { status: 403 });
  if (request.headers.get('Content-Type')?.split(';', 1)[0] !== 'application/json') return new Response(null, { status: 415 });

  let event;
  try { event = await readEvent(request); } catch { return new Response(null, { status: 400 }); }
  const { name, session_id: sessionId } = event ?? {};
  if (typeof name !== 'string' || !Object.hasOwn(eventFields, name) ||
      typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return new Response(null, { status: 400 });

  const fields = Object.entries(eventFields[name]);
  if (Object.keys(event).length !== fields.length + 2 || !fields.every(([key, validate]) => validate(event[key]))) {
    return new Response(null, { status: 400 });
  }

  const isStart = name === 'game_started';
  const country = isStart ? request.cf?.country : null;
  await env.POZ_DB.prepare(
    `INSERT INTO events (session_id, name, character, active_seconds, wave, entry, source, shot_down,
      country, device_type, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(sessionId, name, event.character ?? null, event.active_seconds ?? null, event.wave ?? null,
    event.entry ?? null, event.source ?? null, event.shot_down ?? null,
    country && country !== 'XX' && /^[A-Z]{2}$/.test(country) ? country : null,
    isStart ? deviceType(request.headers) : null,
    isStart ? request.headers.get('CF-Connecting-IP') : null).run();
  return new Response(null, { status: 204 });
}
