import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { smoothReading, quietAt } from '../src/drill-runner.js';

test('a reading is the middle of the last three; silence clears them', () => {
  let s = smoothReading([], 60);
  assert.equal(s.midi, 60);
  s = smoothReading(s.recent, 72);
  s = smoothReading(s.recent, 60.2);
  assert.equal(s.midi, 60.2, 'one octave slip in three is outvoted');
  assert.deepEqual(smoothReading(s.recent, null), { recent: [], midi: null });
  assert.equal(smoothReading([60, 61, 62], 63).recent.length, 3, 'only the last three are kept');
});

test('nothing is read while the piano plays or for 0.3 s after', () => {
  assert.equal(quietAt(10, 9.9), true);
  assert.equal(quietAt(10, 10.29), true);
  assert.equal(quietAt(10, 10.31), false);
  assert.equal(quietAt(0, 5), false);
});

test('the drill runner keeps no sound: no MediaRecorder, no Blob, no store, no fetch of its own', () => {
  const source = readFileSync('src/drill-runner.js', 'utf8');
  for (const word of ['MediaRecorder', 'Blob', 'putRecording', 'fetch(', 'api.request', 'localStorage', 'indexedDB']) assert.ok(!source.includes(word), word);
  assert.match(source, /lease\.release\(\)/);
});
