import assert from 'node:assert/strict';
import test from 'node:test';
import { DRILL, PATTERNS, scaleStartTop, roundTargets, roundFits } from '../src/drill.js';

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
