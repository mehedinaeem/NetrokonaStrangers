import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dashboardQuery,
  resolveRange,
} from '../server/src/modules/analytics/dashboard.js';
import { deviceCategory } from '../server/src/modules/analytics/metrics.js';
import { Matchmaking } from '../server/src/modules/matchmaking/service.js';
import { Chat } from '../server/src/modules/chat/service.js';

test('analytics filters use Bangladesh midnight across UTC day/month/year boundaries', () => {
  const now = Date.parse('2025-12-31T18:15:00Z');
  const today = resolveRange(dashboardQuery.parse({ range: 'today' }), now);
  assert.equal(today.start, '2026-01-01');
  assert.equal(today.from.toISOString(), '2025-12-31T18:00:00.000Z');
  assert.equal(
    resolveRange(dashboardQuery.parse({ range: 'yesterday' }), now).start,
    '2025-12-31',
  );
  assert.equal(
    resolveRange(dashboardQuery.parse({ range: '7days' }), now).start,
    '2025-12-26',
  );
  assert.equal(
    resolveRange(dashboardQuery.parse({ range: '30days' }), now).start,
    '2025-12-03',
  );
  const custom = resolveRange(
    dashboardQuery.parse({
      range: 'custom',
      start: '2024-02-29',
      end: '2024-03-01',
    }),
    now,
  );
  assert.equal(custom.until.toISOString(), '2024-03-01T18:00:00.000Z');
  for (const query of [
    { range: 'custom', start: '2025-02-29', end: '2025-03-01' },
    { range: 'custom', start: '2026-01-01' },
    { range: 'today', start: '2025-01-01' },
    { range: 'custom', start: '2025-02-02', end: '2025-02-01' },
  ])
    assert.equal(dashboardQuery.safeParse(query).success, false);
  assert.throws(() =>
    resolveRange(
      dashboardQuery.parse({
        range: 'custom',
        start: '2026-01-02',
        end: '2026-01-03',
      }),
      now,
    ),
  );
});
test('device measurement reduces user agent to one coarse category', () => {
  assert.equal(deviceCategory('Mozilla Android Mobile Chrome'), 'mobile');
  assert.equal(deviceCategory('Mozilla Android Chrome'), 'tablet');
  assert.equal(deviceCategory('Mozilla iPad Safari'), 'tablet');
  assert.equal(deviceCategory('Mozilla X11 Linux Chrome'), 'desktop');
  assert.equal(deviceCategory('unknown'), 'unknown');
});
test('queue attempts and failures count transitions once, excluding duplicate joins and matched reconnects', () => {
  let now = 100000,
    attempts = 0,
    failures = 0,
    samples = 0;
  const connected = new Set(['a', 'b']);
  const m = new Matchmaking(
    new Chat(() => now),
    (id) => connected.has(id),
    () => true,
    () => {},
    () => now,
    () => 0,
  );
  m.onAttempt = () => attempts++;
  m.onUnsuccessful = () => failures++;
  m.onWaitSample = () => samples++;
  m.connect('a');
  m.connect('b');
  m.join('a', []);
  m.join('a', []);
  assert.equal(attempts, 1);
  m.cancel('a');
  m.cancel('a');
  assert.equal(failures, 1);
  m.join('a', []);
  m.join('b', []);
  assert.equal(attempts, 3);
  assert.equal(samples, 2);
  m.disconnect('a');
  m.connect('a');
  assert.equal(failures, 1);
  assert.equal(attempts, 3);
  m.leave('a');
  m.join('a', []);
  now += 61000;
  m.sweep();
  assert.equal(failures, 2);
});
