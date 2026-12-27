import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dashboardQuery,
  resolveRange,
} from '../server/src/modules/analytics/dashboard.js';
import {
  browserCategory,
  deviceCategory,
  durationBin,
  histogramMedian,
  osCategory,
} from '../server/src/modules/analytics/metrics.js';
import {
  GeoResolver,
  UNKNOWN_LOCATION,
  UNRESOLVED_BD_DISTRICT,
  extractGeo,
  geoEntries,
  matchBangladeshDistrict,
  normalizeIp,
} from '../server/src/modules/analytics/geo.js';
import { clientMetricsSchema } from '../shared/src/index.js';
import { Matchmaking } from '../server/src/modules/matchmaking/service.js';
import { Chat } from '../server/src/modules/chat/service.js';
import { fixture } from './helpers.js';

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

test('OS and browser classifiers detect platforms plus Facebook and Messenger in-app browsers', () => {
  assert.equal(
    osCategory('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0'),
    'android',
  );
  assert.equal(
    osCategory('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)'),
    'ios',
  );
  assert.equal(
    osCategory('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/126.0'),
    'windows',
  );
  assert.equal(
    osCategory('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Safari/605.1'),
    'macos',
  );
  assert.equal(
    osCategory('Mozilla/5.0 (X11; Ubuntu; Linux x86_64) Firefox/128.0'),
    'linux',
  );
  assert.equal(osCategory('CustomAgent/1.0'), 'other');

  assert.equal(
    browserCategory(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) [FBAN/MessengerForiOS;FBAV/430.0]',
    ),
    'messenger',
  );
  assert.equal(
    browserCategory(
      'Mozilla/5.0 (Linux; Android 13) [FB_IAB/Orca-Android;FBAV/420.0]',
    ),
    'messenger',
  );
  assert.equal(
    browserCategory(
      'Mozilla/5.0 (Linux; Android 14) [FBAN/FB4A;FBAV/450.0;FBBV/123]',
    ),
    'facebook',
  );
  assert.equal(
    browserCategory('Mozilla/5.0 Android SamsungBrowser/25.0 Chrome/121.0'),
    'samsung',
  );
  assert.equal(
    browserCategory('Mozilla/5.0 Windows Chrome/126.0 Safari/537.36 Edg/126.0'),
    'edge',
  );
  assert.equal(
    browserCategory('Mozilla/5.0 Windows Chrome/126.0 OPR/112.0'),
    'opera',
  );
  assert.equal(
    browserCategory('Mozilla/5.0 X11 Linux Firefox/128.0'),
    'firefox',
  );
  assert.equal(
    browserCategory('Mozilla/5.0 Windows Chrome/126.0 Safari/537.36'),
    'chrome',
  );
  assert.equal(
    browserCategory('Mozilla/5.0 Macintosh Version/17.5 Safari/605.1.15'),
    'safari',
  );
  assert.equal(browserCategory('curl/8.0'), 'other');
});

test('duration bins and histogram median summarize conversation lengths cleanly', () => {
  assert.equal(durationBin(0), 'dur_under_30s');
  assert.equal(durationBin(45), 'dur_30_60s');
  assert.equal(durationBin(180), 'dur_1_5m');
  assert.equal(durationBin(600), 'dur_5_15m');
  assert.equal(durationBin(1200), 'dur_15_30m');
  assert.equal(durationBin(2400), 'dur_30_60m');
  assert.equal(durationBin(4000), 'dur_over_60m');
  assert.equal(histogramMedian({}), null);
  assert.equal(histogramMedian({ dur_1_5m: 4 }), 180);
  const skewed = histogramMedian({ dur_under_30s: 1, dur_5_15m: 3 });
  assert.ok(skewed !== null && skewed >= 300 && skewed <= 900);
});

test('local GeoIP database resolves domestic Bangladesh districts and international traffic without raw IPs or GPS', async () => {
  assert.equal(normalizeIp('127.0.0.1'), null);
  assert.equal(normalizeIp('::1'), null);
  assert.equal(normalizeIp('::ffff:192.168.1.5'), null);
  assert.equal(normalizeIp('10.0.0.1'), null);
  assert.equal(normalizeIp('::ffff:103.112.53.1'), '103.112.53.1');

  assert.equal(matchBangladeshDistrict('Netrakona'), 'Netrokona');
  assert.equal(matchBangladeshDistrict('Durgapur'), 'Netrokona');
  assert.equal(matchBangladeshDistrict('Chittagong'), 'Chattogram');
  assert.equal(matchBangladeshDistrict('Comilla'), 'Cumilla');
  assert.equal(matchBangladeshDistrict('Jessore'), 'Jashore');
  assert.equal(matchBangladeshDistrict('Dhaka Division'), null);

  const synthetic = extractGeo({
    country_code: 'BD',
    state1: 'Mymensingh Division',
    state2: 'Netrakona',
    city: 'Netrakona',
  });
  assert.equal(synthetic.scope, 'domestic');
  assert.equal(synthetic.district, 'Netrokona');
  assert.ok(!('latitude' in synthetic));
  assert.ok(!('longitude' in synthetic));
  assert.equal(geoEntries(synthetic).length, 4);

  const resolver = new GeoResolver();
  await resolver.load();
  assert.equal(resolver.available, true);
  const bdKnown = resolver.lookup('118.179.0.1');
  assert.equal(bdKnown.scope, 'domestic');
  assert.equal(bdKnown.countryCode, 'BD');
  assert.equal(bdKnown.district, 'Jashore');

  const bdUncertain = resolver.lookup('103.230.104.1');
  assert.equal(bdUncertain.scope, 'domestic');
  assert.equal(bdUncertain.district, UNRESOLVED_BD_DISTRICT);

  const intl = resolver.lookup('8.8.8.8');
  assert.equal(intl.scope, 'international');
  assert.equal(intl.countryCode, 'US');
  assert.equal(intl.district, null);

  const local = resolver.lookup('127.0.0.1');
  assert.equal(local.scope, 'unknown');
  assert.equal(local.country, UNKNOWN_LOCATION);
});

test('client display metrics endpoint accepts only coarse non-fingerprinting enums', async () => {
  assert.equal(
    clientMetricsSchema.safeParse({ screen: 'small', displayMode: 'pwa' })
      .success,
    true,
  );
  for (const invalid of [
    { screen: 'small', displayMode: 'pwa', width: 390 },
    { screen: '390x844', displayMode: 'browser' },
    { screen: 'desktop', displayMode: 'app' },
    { screen: 'desktop', displayMode: 'browser', fingerprint: 'abc' },
  ])
    assert.equal(clientMetricsSchema.safeParse(invalid).success, false);

  const app = await fixture();
  try {
    const ok = await app.request('/api/metrics/client', {
      method: 'POST',
      body: JSON.stringify({ screen: 'medium', displayMode: 'pwa' }),
    });
    assert.equal(ok.status, 204);
    const bad = await app.request('/api/metrics/client', {
      method: 'POST',
      body: JSON.stringify({
        screen: 'medium',
        displayMode: 'pwa',
        userAgent: 'extra',
      }),
    });
    assert.equal(bad.status, 400);
  } finally {
    await app.close();
  }
});
