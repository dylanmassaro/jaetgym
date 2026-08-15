import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline } from '../engine.js';

const base = { tempo: [3, 1, 1, 2], startsBy: 'lower', reps: 1, sets: 1, rest: 90, leadIn: 0 };
const texts = (cues, at) => cues.filter(c => c.at === at).map(c => c.text);

test('phase cues: name on beat 1 then counts each second', () => {
  const { cues } = buildTimeline(base);
  assert.deepEqual(texts(cues, 0), ['Down']);
  assert.deepEqual(texts(cues, 1), ['2']);
  assert.deepEqual(texts(cues, 2), ['3']);
  assert.deepEqual(texts(cues, 3), ['Hold']);
  assert.deepEqual(texts(cues, 4), ['Up']);
  assert.deepEqual(texts(cues, 5), ['Hold']);
  assert.deepEqual(texts(cues, 6), ['2']);
});

test('lead-in cues: get ready, 3-2-1, go, then first phase name', () => {
  const { cues } = buildTimeline({ ...base, leadIn: 5 });
  assert.deepEqual(texts(cues, 0), ['Get ready']);
  assert.deepEqual(texts(cues, 2), ['3']);
  assert.deepEqual(texts(cues, 3), ['2']);
  assert.deepEqual(texts(cues, 4), ['1']);
  assert.deepEqual(texts(cues, 5), ['Go', 'Down']);
});

test('last rep announced before the phase name', () => {
  const { cues } = buildTimeline({ ...base, reps: 2 });
  assert.deepEqual(texts(cues, 7), ['Last rep', 'Down']);
});

test('rest cues: rest, 15-second warning, final 3-2-1', () => {
  const { cues } = buildTimeline({ ...base, sets: 2, rest: 90 });
  assert.deepEqual(texts(cues, 7), ['Rest']);
  assert.deepEqual(texts(cues, 7 + 75), ['15 seconds']);
  assert.deepEqual(texts(cues, 7 + 87), ['3']);
  assert.deepEqual(texts(cues, 7 + 88), ['2']);
  assert.deepEqual(texts(cues, 7 + 89), ['1']);
});

test('short rest skips the 15-second warning', () => {
  const { cues } = buildTimeline({ ...base, sets: 2, rest: 15 });
  assert.ok(!cues.some(c => c.text === '15 seconds'));
});

test('done line fires at totalSeconds with set count', () => {
  const { cues, totalSeconds } = buildTimeline({ ...base, sets: 3, rest: 30 });
  assert.deepEqual(texts(cues, totalSeconds), ['Done — 3 sets in the bag']);
});

test('await produces no cues and cues are sorted by time', () => {
  const { cues } = buildTimeline({ ...base, sets: 2, rest: 0 });
  assert.ok(!cues.some(c => c.text === 'Rest'));
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].at >= cues[i - 1].at);
});

test('single-rep sets never announce last rep', () => {
  const { cues } = buildTimeline(base);
  assert.ok(!cues.some(c => c.text === 'Last rep'));
});
