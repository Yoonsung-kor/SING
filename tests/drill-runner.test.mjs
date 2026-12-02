import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { smoothReading, quietAt, voiceOnset, shownMidi, guideEnvelope } from '../src/drill-runner.js';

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

test('the singing starts with the voice: three readings with a pitch in a row, from the first of them', () => {
  let s = { run: [], onset: null };
  s = voiceOnset(s.run, 10.0, 60);
  s = voiceOnset(s.run, 10.04, 60.1);
  assert.equal(s.onset, null, 'two readings are not yet a voice');
  s = voiceOnset(s.run, 10.08, null);
  assert.deepEqual(s, { run: [], onset: null }, 'a blip that stops starts nothing');
  for (const [t, midi] of [[10.12, 59.8], [10.16, 60], [10.2, 60.1]]) s = voiceOnset(s.run, t, midi);
  assert.equal(s.onset, 10.12);
});

test('a voice an octave from its bar is drawn folded onto it; anything else is drawn where it is', () => {
  assert.deepEqual(shownMidi(48.5, 60), { midi: 60.5, folded: true });
  assert.deepEqual(shownMidi(73, 60), { midi: 61, folded: true });
  assert.deepEqual(shownMidi(60.4, 60), { midi: 60.4, folded: false });
  assert.deepEqual(shownMidi(55, 60), { midi: 55, folded: false }, 'five under is just under');
  assert.deepEqual(shownMidi(52, 60), { midi: 52, folded: false }, 'eight under folds to four over: not an octave');
});

test('piano notes run into each other; the last one is gone before the microphone listens', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const first = guideEnvelope(0, 9, 0.6);
  assert.ok(near(first.holdUntil, 0.65) && near(first.silentAt, 0.75), JSON.stringify(first));
  const last = guideEnvelope(8, 9, 0.6);
  assert.ok(near(last.holdUntil, 0.6) && near(last.silentAt, 0.9), JSON.stringify(last));
  assert.ok(last.silentAt <= 0.6 + 0.4, 'within the piano tail the microphone waits out');
  for (let i = 0; i < 8; i++) assert.ok(guideEnvelope(i, 9, 0.6).holdUntil > 0.6, 'each note still sounds when the next begins');
});

test('the drill runner keeps no sound: no MediaRecorder, no Blob, no store, no fetch of its own', () => {
  const source = readFileSync('src/drill-runner.js', 'utf8');
  for (const word of ['MediaRecorder', 'Blob', 'putRecording', 'fetch(', 'api.request', 'localStorage', 'indexedDB']) assert.ok(!source.includes(word), word);
  assert.match(source, /lease\.release\(\)/);
});
