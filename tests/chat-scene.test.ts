import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatScene } from '../client/src/lib/chat-scene.js';
import {
  matchRequestSchema,
  UPAZILA_PREFERENCES,
} from '../shared/src/index.js';

test('chat scenery changes at Bangladesh time boundaries, including overnight', () => {
  const cases = [
    ['04:59:59', 'night'],
    ['05:00:00', 'morning'],
    ['10:59:59', 'morning'],
    ['11:00:00', 'day'],
    ['15:59:59', 'day'],
    ['16:00:00', 'sunset'],
    ['17:59:59', 'sunset'],
    ['18:00:00', 'evening'],
    ['20:59:59', 'evening'],
    ['21:00:00', 'night'],
    ['00:00:00', 'night'],
  ];
  for (const [time, expected] of cases) {
    const date = new Date(`2026-12-24T${time}+06:00`);
    assert.equal(chatScene(date), expected, time);
    assert.equal(chatScene(new Date(date.toISOString())), expected);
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
