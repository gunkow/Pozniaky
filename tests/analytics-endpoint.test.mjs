import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest } from '../functions/api/events.js';

test('events endpoint only writes validated game events', async () => {
  const session_id = '11111111-1111-4111-8111-111111111111';
  const origin = 'https://poznyaky-game.pages.dev';
  const writes = [];
  const env = { POZ_DB: { prepare: () => ({
    bind: (...values) => ({ run: async () => writes.push(values) }),
  }) } };
  const send = (body, headers = {}, cf = { country: 'UA' }) => onRequest({ env,
    request: Object.assign(new Request(origin + '/api/events', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64)', ...headers },
      body: JSON.stringify({ session_id, ...body }),
    }), { cf }),
  });

  for (const body of [
    { name: 'game_started', character: 'lera' },
    { name: 'play_time', active_seconds: 12.5 },
    { name: 'turret_entered', wave: 0, entry: 'voluntary' },
    { name: 'drone_destroyed', source: 'tram-whip' },
    { name: 'night_started', wave: 1 },
    { name: 'day_started', wave: 1 },
    { name: 'night_completed', wave: 1, shot_down: 0 },
    { name: 'night_completed', wave: 2, shot_down: 7 },
  ]) assert.equal((await send(body)).status, 204);
  assert.deepEqual(writes[0], [session_id, 'game_started', 'lera', null, null, null, null, null,
    'UA', 'desktop', '203.0.113.7']);
  assert.deepEqual(writes[1], [session_id, 'play_time', null, 12.5, null, null, null, null, null, null, null]);
  assert.deepEqual(writes[2], [session_id, 'turret_entered', null, null, 0, 'voluntary', null, null, null, null, null]);
  assert.deepEqual(writes[6], [session_id, 'night_completed', null, null, 1, null, null, 0, null, null, null]);
  assert.deepEqual(writes[7], [session_id, 'night_completed', null, null, 2, null, null, 7, null, null, null]);

  const start = { name: 'game_started', character: 'hero' };
  assert.equal((await send(start, { 'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) Mobile',
    'CF-Connecting-IP': '2001:db8::7' }, { country: 'GB' })).status, 204);
  assert.deepEqual(writes.at(-1).slice(-3), ['GB', 'mobile', '2001:db8::7']);
  assert.equal((await send(start, { 'User-Agent': 'Mozilla/5.0 (iPad; CPU OS) Mobile' }, { country: 'XX' })).status, 204);
  assert.deepEqual(writes.at(-1).slice(-3), [null, 'tablet', '203.0.113.7']);
  assert.equal((await send(start, { 'User-Agent': '' }, null)).status, 204);
  assert.deepEqual(writes.at(-1).slice(-3), [null, 'unknown', '203.0.113.7']);

  const valid = { name: 'play_time', active_seconds: 1 };
  assert.equal((await send(valid, { Origin: 'https://example.org' })).status, 403);
  assert.equal((await send(valid, { 'Content-Type': 'text/plain' })).status, 415);
  for (const body of [
    { ...valid, active_seconds: -1 },
    { ...valid, session_id: 'x' },
    { ...valid, extra: 'x' },
    { ...start, ip_address: '198.51.100.9' },
    { name: 'night_completed', wave: 1 },
    { name: 'night_completed', wave: 1, shot_down: -1 },
    { name: 'drone_destroyed', source: 'x'.repeat(1200) },
    { name: 'constructor' },
  ]) assert.equal((await send(body)).status, 400);
  assert.equal((await onRequest({ env, request: new Request(origin + '/api/events') })).status, 405);
  assert.equal(writes.length, 11);
});
