import assert from 'node:assert/strict';
import test from 'node:test';
import { createAnalytics } from '../src/analytics.js';

test('production analytics starts automatically and reports only visible, unpaused play time', (t) => {
  const requests = [];
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  let now = 0, playing = false, tick;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', (callback, delay) => {
    assert.equal(delay, 30_000);
    tick = callback;
    return 1;
  });
  t.mock.method(globalThis, 'clearInterval', () => { tick = undefined; });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options, event: JSON.parse(options.body) });
    return new Response(null, { status: 204 });
  });

  const analytics = createAnalytics(true, () => playing);
  analytics.syncClock();
  analytics.track('night_completed', { wave: 1, shot_down: 7 });
  assert.equal(requests.length, 0);
  assert.equal(tick, undefined);

  const developmentAnalytics = createAnalytics(false, () => playing);
  playing = true;
  developmentAnalytics.start('lera');
  developmentAnalytics.track('night_started', { wave: 1 });
  assert.equal(requests.length, 0);
  assert.equal(tick, undefined);

  analytics.start('lera');
  now = 30_000;
  tick();
  now = 42_500;
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  analytics.track('night_started', { wave: 1 });
  assert.equal(tick, undefined);

  now = 120_000;
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  analytics.track('turret_entered', { entry: 'voluntary', wave: 1 });
  analytics.track('night_completed', { wave: 1, shot_down: 7 });
  now = 124_000;
  playing = false;
  analytics.syncClock();
  playing = true;
  analytics.start('lera');
  now = 126_000;
  window.dispatchEvent(new Event('pagehide'));
  analytics.track('day_started', { wave: 1 });
  assert.equal(tick, undefined);
  window.dispatchEvent(new Event('pageshow'));
  assert.equal(typeof tick, 'function');
  playing = false;
  analytics.syncClock();

  const sessionId = requests[0].event.session_id;
  assert.match(sessionId, /^[0-9a-f-]{36}$/);
  const events = requests.map(({ url, options, event: { name, session_id: id, ...fields } }) => {
    assert.equal(url, '/api/events');
    assert.equal(options.method, 'POST');
    assert.equal(options.keepalive, true);
    assert.equal(id, sessionId);
    return [name, fields];
  });
  assert.deepEqual(events, [
    ['game_started', { character: 'lera' }],
    ['play_time', { active_seconds: 30 }],
    ['play_time', { active_seconds: 12.5 }],
    ['turret_entered', { entry: 'voluntary', wave: 1 }],
    ['night_completed', { wave: 1, shot_down: 7 }],
    ['play_time', { active_seconds: 4 }],
    ['play_time', { active_seconds: 2 }],
  ]);
});

test('a phone opening the LAN preview can start without secure-context UUID support', (t) => {
  t.mock.getter(globalThis, 'crypto', () => ({}));
  const analytics = createAnalytics(true, () => true);
  analytics.start('lera');
  analytics.track('game_started', { character: 'lera' });
});
