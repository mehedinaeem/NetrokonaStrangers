import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  CHAT_SCENE_PERIODS,
  CHAT_SCENE_PHOTOS,
  CHAT_SCENE_PRELOAD_WINDOW_MS,
  chatScene,
  msUntilNextChatScene,
  nextChatScenePeriod,
  photosForPeriod,
  resolveChatScene,
} from '../client/src/lib/chat-scene.js';
import {
  matchRequestSchema,
  UPAZILA_PREFERENCES,
} from '../shared/src/index.js';

test('chat scenery covers all six Asia/Dhaka time ranges and exact boundaries', () => {
  const cases = [
    ['04:59:59', 'night'],
    ['05:00:00', 'dawn'],
    ['07:59:59', 'dawn'],
    ['08:00:00', 'morning'],
    ['11:59:59', 'morning'],
    ['12:00:00', 'afternoon'],
    ['15:59:59', 'afternoon'],
    ['16:00:00', 'sunset'],
    ['17:59:59', 'sunset'],
    ['18:00:00', 'evening'],
    ['20:59:59', 'evening'],
    ['21:00:00', 'night'],
    ['23:59:59', 'night'],
    ['00:00:00', 'night'],
    ['02:30:00', 'night'],
  ] as const;

  for (const [time, expected] of cases) {
    const dhakaDate = new Date(`2026-12-24T${time}+06:00`);
    const utcEquivalent = new Date(dhakaDate.toISOString());
    assert.equal(chatScene(dhakaDate), expected, time);
    assert.equal(chatScene(utcEquivalent), expected, `${time} UTC`);
    assert.equal(resolveChatScene(dhakaDate).period, expected, `${time} scene`);
  }
});

test('midnight transitions preserve night continuity and rotate photos daily in Asia/Dhaka', () => {
  // Dhaka midnight (23:59:59 -> 00:00:00 +06:00) keeps the same calm night photo
  const beforeDhakaMidnight = resolveChatScene(
    new Date('2026-12-24T23:59:59+06:00'),
  );
  const afterDhakaMidnight = resolveChatScene(
    new Date('2026-12-25T00:00:00+06:00'),
  );
  assert.equal(beforeDhakaMidnight.period, 'night');
  assert.equal(afterDhakaMidnight.period, 'night');
  assert.equal(beforeDhakaMidnight.photo.id, afterDhakaMidnight.photo.id);
  assert.equal(beforeDhakaMidnight.rotationDay, afterDhakaMidnight.rotationDay);

  // Next night rotates to a different photograph
  const nextNight = resolveChatScene(new Date('2026-12-25T21:00:00+06:00'));
  assert.equal(nextNight.period, 'night');
  assert.notEqual(nextNight.photo.id, beforeDhakaMidnight.photo.id);

  // UTC midnight (05:59:59 -> 06:00:00 +06:00) stays on the same dawn photo
  const beforeUtcMidnight = resolveChatScene(new Date('2026-12-24T23:59:59Z'));
  const afterUtcMidnight = resolveChatScene(new Date('2026-12-25T00:00:00Z'));
  assert.equal(beforeUtcMidnight.period, 'dawn');
  assert.equal(afterUtcMidnight.period, 'dawn');
  assert.equal(beforeUtcMidnight.photo.id, afterUtcMidnight.photo.id);

  // Every period rotates across all of its photographs over consecutive days
  const sampleHours = {
    dawn: '06:30:00',
    morning: '10:00:00',
    afternoon: '14:00:00',
    sunset: '17:00:00',
    evening: '19:30:00',
    night: '22:30:00',
  } as const;

  for (const period of CHAT_SCENE_PERIODS) {
    const expectedCount = photosForPeriod(period).length;
    assert.ok(
      expectedCount >= 2,
      `${period} should have multiple photos for daily rotation`,
    );
    const seen = new Set<string>();
    for (let offset = 0; offset < expectedCount; offset++) {
      const day = String(20 + offset).padStart(2, '0');
      const resolved = resolveChatScene(
        new Date(`2026-12-${day}T${sampleHours[period]}+06:00`),
      );
      assert.equal(resolved.period, period);
      seen.add(resolved.photo.id);
    }
    assert.equal(
      seen.size,
      expectedCount,
      `${period} should rotate across all ${expectedCount} photos`,
    );
  }
});

test('next-period timing and preload window prepare the exact upcoming background', () => {
  assert.equal(nextChatScenePeriod('night'), 'dawn');
  assert.equal(nextChatScenePeriod('dawn'), 'morning');
  assert.equal(nextChatScenePeriod('evening'), 'night');

  // Far from transition: do not preload yet
  const midMorning = resolveChatScene(new Date('2026-12-24T10:00:00+06:00'));
  assert.equal(midMorning.period, 'morning');
  assert.equal(midMorning.nextPeriod, 'afternoon');
  assert.equal(midMorning.msUntilNextPeriod, 2 * 3600 * 1000);
  assert.equal(midMorning.shouldPreloadNext, false);

  // Within preload window (10 minutes before 12:00 transition)
  const nearAfternoon = resolveChatScene(new Date('2026-12-24T11:50:00+06:00'));
  assert.equal(nearAfternoon.shouldPreloadNext, true);
  assert.equal(nearAfternoon.msUntilNextPeriod, 10 * 60 * 1000);
  assert.equal(
    nearAfternoon.nextPhoto.id,
    resolveChatScene(new Date('2026-12-24T12:00:00+06:00')).photo.id,
  );

  // Overnight before 05:00 dawn boundary
  const nearDawn = resolveChatScene(new Date('2026-12-25T04:50:00+06:00'));
  assert.equal(nearDawn.period, 'night');
  assert.equal(nearDawn.nextPeriod, 'dawn');
  assert.equal(nearDawn.shouldPreloadNext, true);
  assert.equal(
    nearDawn.nextPhoto.id,
    resolveChatScene(new Date('2026-12-25T05:00:00+06:00')).photo.id,
  );

  // Late night before midnight still points to tomorrow's dawn photo
  const lateNight = resolveChatScene(new Date('2026-12-24T23:30:00+06:00'));
  assert.equal(
    msUntilNextChatScene(new Date('2026-12-24T23:30:00+06:00')),
    5.5 * 3600 * 1000,
  );
  assert.equal(
    lateNight.nextPhoto.id,
    resolveChatScene(new Date('2026-12-25T05:00:00+06:00')).photo.id,
  );
  assert.ok(CHAT_SCENE_PRELOAD_WINDOW_MS > 0);
});

test('all bundled chat background photographs exist, are optimized WebP, and carry verified attribution', () => {
  const assetDir = resolve('client/src/assets/netrokona');
  const seenIds = new Set<string>();
  for (const photo of CHAT_SCENE_PHOTOS) {
    assert.ok(!seenIds.has(photo.id), `duplicate photo id ${photo.id}`);
    seenIds.add(photo.id);
    assert.ok(photo.file.endsWith('.webp'), `${photo.file} must be WebP`);
    const filePath = resolve(assetDir, photo.file);
    assert.ok(existsSync(filePath), `missing bundled image ${photo.file}`);
    const bytes = statSync(filePath).size;
    assert.ok(
      bytes > 10_000 && bytes <= 270_000,
      `${photo.file} size ${bytes} bytes out of optimized target range`,
    );
    assert.match(photo.locationBn, /\p{Script=Bengali}/u);
    assert.ok(photo.locationEn.length > 0);
    assert.ok(photo.author.length > 0);
    assert.ok(
      photo.sourceUrl.startsWith('https://commons.wikimedia.org/wiki/File:'),
    );
    assert.ok(photo.licenseUrl.startsWith('https://creativecommons.org/'));
  }
});

test('optional district preferences use bounded validated interests without requiring location', () => {
  assert.equal(UPAZILA_PREFERENCES.length, 10);
  assert.deepEqual(matchRequestSchema.parse({}).interests, []);
  for (const [area] of UPAZILA_PREFERENCES) {
    assert.deepEqual(
      matchRequestSchema.parse({ interests: [area, 'food'] }).interests,
      [area, 'food'],
    );
  }
  assert.equal(
    matchRequestSchema.safeParse({ interests: ['area-made-up'] }).success,
    false,
  );
  assert.equal(
    matchRequestSchema.safeParse({
      interests: ['area-sadar', 'food', 'music', 'study'],
    }).success,
    false,
  );
});
