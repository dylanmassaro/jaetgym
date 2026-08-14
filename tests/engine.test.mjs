import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline } from '../engine.js';

const base = { tempo: [3, 1, 1, 2], startsBy: 'lower', reps: 1, sets: 1, rest: 90, leadIn: 0 };

test('lower-first executes down, hold, up, hold', () => {
  const { segments, totalSeconds } = buildTimeline(base);
  assert.deepEqual(segments.map(s => s.kind), ['down', 'hold', 'up', 'hold']);
  assert.deepEqual(segments.map(s => s.seconds), [3, 1, 1, 2]);
  assert.deepEqual(segments.map(s => s.startAt), [0, 3, 4, 5]);
  assert.deepEqual(segments.map(s => s.phaseIndex), [0, 1, 2, 3]);
  assert.equal(totalSeconds, 7);
});

test('lift-first executes up, hold(top), down, hold(bottom)', () => {
  const { segments } = buildTimeline({ ...base, startsBy: 'lift' });
  assert.deepEqual(segments.map(s => s.kind), ['up', 'hold', 'down', 'hold']);
  assert.deepEqual(segments.map(s => s.seconds), [1, 2, 3, 1]);
  assert.deepEqual(segments.map(s => s.phaseIndex), [2, 3, 0, 1]);
});

test('zero-second phases are skipped entirely', () => {
  const { segments, totalSeconds } = buildTimeline({ ...base, tempo: [3, 0, 1, 0] });
  assert.deepEqual(segments.map(s => s.kind), ['down', 'up']);
  assert.equal(totalSeconds, 4);
});

test('rest goes between sets only, sets and reps are numbered', () => {
  const { segments, totalSeconds } = buildTimeline({ ...base, reps: 2, sets: 2, rest: 60 });
  const kinds = segments.map(s => s.kind);
  assert.equal(kinds.filter(k => k === 'rest').length, 1);
  const rest = segments.find(s => s.kind === 'rest');
  assert.equal(rest.startAt, 14);
  assert.equal(rest.seconds, 60);
  assert.equal(rest.rep, 0);
  assert.equal(totalSeconds, 14 + 60 + 14);
  const lastPhase = segments[segments.length - 1];
  assert.equal(lastPhase.set, 2);
  assert.equal(lastPhase.rep, 2);
});

test('leadIn adds a leadin segment before set 1', () => {
  const { segments } = buildTimeline({ ...base, leadIn: 5 });
  assert.equal(segments[0].kind, 'leadin');
  assert.equal(segments[0].seconds, 5);
  assert.equal(segments[1].startAt, 5);
});

test('rest: 0 emits an await marker between sets', () => {
  const { segments } = buildTimeline({ ...base, sets: 2, rest: 0 });
  const awaitSeg = segments.find(s => s.kind === 'await');
  assert.ok(awaitSeg);
  assert.equal(awaitSeg.seconds, 0);
  assert.equal(awaitSeg.startAt, 7);
});

test('lastRep flag marks every phase of the final rep of each set', () => {
  const { segments } = buildTimeline({ ...base, reps: 2, sets: 2, rest: 60 });
  const flagged = segments.filter(s => s.lastRep);
  assert.ok(flagged.length > 0);
  assert.ok(flagged.every(s => s.rep === 2));
  assert.deepEqual([...new Set(flagged.map(s => s.set))], [1, 2]);
});
