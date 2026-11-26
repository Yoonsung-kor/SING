import assert from 'node:assert/strict';
import test from 'node:test';
import { DRILL, PATTERNS, scaleStartTop, roundTargets, roundFits, judgeRound, startClimb, nextClimb, endClimb, climbTop } from '../src/drill.js';
import { sing } from './helpers/frames.mjs';

test('the tunables and patterns are the spec\'s values', () => {
  assert.ok(Object.isFrozen(DRILL) && Object.isFrozen(PATTERNS));
  assert.equal(DRILL.band, 65);
  assert.equal(DRILL.hold, 3);
  assert.equal(DRILL.drain, 0.9);
  assert.equal(DRILL.noteSeconds, 0.7);
  assert.equal(DRILL.maxRounds, 12);
  assert.equal(DRILL.failLimit, 2);
  assert.deepEqual(PATTERNS.five, { offsets: [0, 2, 4, 5, 7, 5, 4, 2, 0], pass: 7 });
  assert.equal(PATTERNS.octave.offsets.length, 15);
  assert.equal(PATTERNS.octave.pass, 12);
});

test('the first round tops out three semitones under the comfortable top, or by voice type without one', () => {
  assert.equal(scaleStartTop({ comfortableHighMidi: 69 }, null), 66);
  assert.equal(scaleStartTop({ comfortableHighMidi: 69 }, 'female'), 66, 'a saved top wins');
  assert.equal(scaleStartTop(null, 'male'), 60);
  assert.equal(scaleStartTop(null, 'female'), 67);
  assert.equal(scaleStartTop(null, null), null);
});

test('a round is the pattern under its top, one note every 0.7 s from 0', () => {
  const five = roundTargets(67, 'five');
  assert.deepEqual(five.map(n => n.midi), [60, 62, 64, 65, 67, 65, 64, 62, 60]);
  assert.deepEqual([five[0].start, five[0].end, five[8].end].map(x => Math.round(x * 100) / 100), [0, 0.7, 6.3]);
  assert.deepEqual(roundTargets(72, 'octave').map(n => n.midi).slice(0, 8), [60, 62, 64, 65, 67, 69, 71, 72]);
});

test('a round fits only inside the piano\'s notes', () => {
  assert.equal(roundFits(84, 'five'), true);
  assert.equal(roundFits(85, 'five'), false);
  assert.equal(roundFits(46, 'five'), false, 'root 39 is under 40');
  assert.equal(roundFits(47, 'five'), true);
});

// A sung take as the runner hands it over: { t, midi } every 40 ms from the start of singing.
const frames = parts => sing(parts, { hop: 0.04 }).map(f => ({ t: f.songTime, midi: f.midi }));
const sung = (targets, shift = 0, cents = 0) => frames([{ d: shift, midi: null }, ...targets.map(n => ({ d: n.end - n.start, midi: n.midi + cents / 100 }))]);

test('every note sung on time and in tune passes the round', () => {
  const targets = roundTargets(67, 'five');
  const r = judgeRound(targets, sung(targets), 'five');
  assert.deepEqual([r.hits, r.total, r.passed], [9, 9, true]);
  assert.equal(r.notes[0].spread, 0);
  assert.equal(r.notes[0].midi, 60);
});

test('a singer 0.2 s late still hits; a whole note (0.7 s) late misses nearly all', () => {
  const targets = roundTargets(67, 'five');
  assert.equal(judgeRound(targets, sung(targets, 0.2), 'five').hits, 9);
  assert.ok(judgeRound(targets, sung(targets, 0.7), 'five').hits <= 2);
});

test('60 cents off is inside the 65-cent band; 80 cents off is not', () => {
  const targets = roundTargets(67, 'five');
  assert.equal(judgeRound(targets, sung(targets, 0, 60), 'five').hits, 9);
  assert.equal(judgeRound(targets, sung(targets, 0, 80), 'five').hits, 0);
});

test('silence is no hit, and one octave slip inside a note does not turn it', () => {
  const targets = roundTargets(67, 'five');
  const silent = judgeRound(targets, frames([{ d: 6.5, midi: null }]), 'five');
  assert.equal(silent.hits, 0);
  assert.equal(silent.notes[0].spread, null);
  const slipped = sung(targets).map((f, i) => (i === 12 ? { ...f, midi: f.midi + 12 } : f));
  assert.equal(judgeRound(targets, slipped, 'five').hits, 9);
});

test('seven of nine passes; six does not', () => {
  const targets = roundTargets(67, 'five');
  const wrongFrom = k => sung(targets).map(f => (f.t >= targets[k].start ? { ...f, midi: f.midi + 3 } : f));
  assert.equal(judgeRound(targets, wrongFrom(7), 'five').passed, true);
  assert.equal(judgeRound(targets, wrongFrom(6), 'five').passed, false);
});

test('the climb goes a semitone up on a pass, repeats once on a miss, ends after two misses in a row', () => {
  let c = startClimb(66, 'five');
  assert.deepEqual([c.pattern, c.top, c.rounds, c.fails, c.status, c.endReason], ['five', 66, [], 0, 'running', null]);
  c = nextClimb(c, { hits: 9, total: 9, passed: true });
  assert.equal(c.top, 67);
  c = nextClimb(c, { hits: 5, total: 9, passed: false });
  assert.deepEqual([c.top, c.fails, c.status], [67, 1, 'running']);
  c = nextClimb(c, { hits: 8, total: 9, passed: true });
  assert.deepEqual([c.top, c.fails], [68, 0]);
  c = nextClimb(c, { hits: 2, total: 9, passed: false });
  c = nextClimb(c, { hits: 3, total: 9, passed: false });
  assert.deepEqual([c.status, c.endReason, climbTop(c)], ['ended', 'limit', 67]);
  assert.deepEqual(c.rounds.map(r => [r.top, r.hits, r.passed]), [[66, 9, true], [67, 5, false], [67, 8, true], [68, 2, false], [68, 3, false]]);
});

test('the climb ends at twelve rounds, at the piano\'s top, or when asked; an ended climb stays ended', () => {
  let c = startClimb(60, 'five');
  for (let i = 0; i < 12; i++) c = nextClimb(c, { hits: 9, total: 9, passed: true });
  assert.deepEqual([c.endReason, c.rounds.length, climbTop(c)], ['done', 12, 71]);
  assert.equal(nextClimb(c, { hits: 9, total: 9, passed: true }), c, 'nothing after the end');
  assert.equal(nextClimb(startClimb(84, 'five'), { hits: 9, total: 9, passed: true }).endReason, 'range');
  const hard = endClimb(startClimb(66, 'five'), 'hard');
  assert.deepEqual([hard.status, hard.endReason, climbTop(hard)], ['ended', 'hard', null]);
  assert.equal(endClimb(hard, 'pain').endReason, 'hard');
});
