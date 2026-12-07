import assert from 'node:assert/strict';
import test from 'node:test';
import { comfortableHigh, octaveChoice, candidateShift, gapZone, pickRecommendations, validateVoice } from '../src/vocal-range.js';

test('comfortable high is the highest sung top note among found songs, clamped', () => {
  assert.equal(comfortableHigh([{ highestMidi: 71, keyOffset: 0, octaveShift: 0 }, { highestMidi: 72, keyOffset: -2, octaveShift: 0 }, { highestMidi: null, keyOffset: 0, octaveShift: 0 }]), 71);
  assert.equal(comfortableHigh([{ highestMidi: 71, keyOffset: 0, octaveShift: -12 }]), 59);
  assert.equal(comfortableHigh([{ highestMidi: null, keyOffset: 0, octaveShift: 0 }]), null);
  assert.equal(comfortableHigh([{ highestMidi: 88, keyOffset: 5, octaveShift: 0 }]), 88);
});

test('octave suggestions follow the spec table', () => {
  assert.deepEqual(octaveChoice('male', 'female'), { shift: -12, checked: true });
  assert.deepEqual(octaveChoice('female', 'male'), { shift: 12, checked: false });
  for (const [t, v] of [['male', 'mixed'], ['female', 'mixed'], ['male', 'male'], ['female', 'female'], ['male', null]]) assert.equal(octaveChoice(t, v), null);
  assert.equal(candidateShift('male', 'female'), -12); assert.equal(candidateShift('female', 'male'), 0);
});

test('zones split at 0/1 and 3/4 semitones', () => {
  assert.deepEqual([-5, 0, 1, 3, 4].map(gapZone), ['easy', 'easy', 'challenge', 'challenge', 'hard']);
});

test('picking keeps intent matches first, then unchecked songs, and flags fallback', () => {
  const voice = { comfortableHighMidi: 71, voiceType: 'male' };
  const v = (title, highestMidi, vocal = 'male') => ({ title, range: highestMidi === null ? null : { highestMidi }, vocal });
  const items = [v('easy', 69), v('ch2', 73), v('unknown', null), v('hard', 76), v('ch1', 72), v('female-easy', 81, 'female')];
  const titles = r => r.items.map(i => i.title);
  assert.deepEqual(titles(pickRecommendations(items, { voice, intent: 'challenge' })), ['ch2', 'ch1', 'unknown']);
  assert.deepEqual(titles(pickRecommendations(items, { voice, intent: 'comfortable' })), ['easy', 'female-easy', 'unknown']);
  // final #14 (spec 9 step 4): with my range, unchecked songs go after checked ones in every intent.
  assert.deepEqual(titles(pickRecommendations(items, { voice, intent: 'any' })), ['easy', 'ch2', 'hard']);
  assert.deepEqual(titles(pickRecommendations([v('unknown', null), v('easy', 69)], { voice, intent: 'any' })), ['easy', 'unknown']);
  assert.deepEqual(titles(pickRecommendations([v('unknown', null), v('easy', 69)], { voice: null, intent: 'any' })), ['unknown', 'easy']);
  const fb = pickRecommendations([v('hard', 76), v('unknown', null)], { voice, intent: 'challenge' });
  assert.deepEqual([titles(fb), fb.fallback], [['unknown'], true]);
  assert.equal(pickRecommendations(items, { voice: null, intent: 'challenge' }).items.length, 3);
});

test('when the AI marked songs for this season and time, one of them takes the last place if none made the three', () => {
  const voice = { comfortableHighMidi: 71, voiceType: 'male' };
  const v = (title, highestMidi, moment = false) => ({ title, range: highestMidi === null ? null : { highestMidi }, vocal: 'male', moment });
  const titles = r => r.items.map(i => i.title);
  assert.deepEqual(titles(pickRecommendations([v('ch1', 72), v('ch2', 73), v('ch3', 72), v('snow', 73, true)], { voice, intent: 'challenge' })), ['ch1', 'ch2', 'snow']);
  assert.deepEqual(titles(pickRecommendations([v('ch1', 72), v('ch2', 73), v('unknown', null), v('snow', null, true)], { voice, intent: 'challenge' })), ['ch1', 'ch2', 'snow']);
  assert.deepEqual(titles(pickRecommendations([v('ch1', 72), v('ch2', 73), v('ch3', 72), v('too-high', 76, true)], { voice, intent: 'challenge' })), ['ch1', 'ch2', 'ch3'], 'a moment song that misses my range never comes in');
  assert.deepEqual(titles(pickRecommendations([v('snow', 72, true), v('ch2', 73), v('ch3', 72), v('rain', 73, true)], { voice, intent: 'challenge' })), ['snow', 'ch2', 'ch3'], 'one is enough');
  assert.deepEqual(titles(pickRecommendations([v('a', null), v('b', null), v('c', null), v('d', null, true)], { voice: null, intent: 'any' })), ['a', 'b', 'd']);
  assert.deepEqual(titles(pickRecommendations([v('a', 69), v('b', 76), v('c', null), v('d', null, true)], { voice, intent: 'any' })), ['a', 'b', 'd']);
});

test('a voice measured by the scale climb is kept as such; an unknown method is refused', () => {
  const voice = { comfortableHighMidi: 69, voiceType: 'male', method: 'scale', updatedAt: '2026-11-27T10:00:00.000Z', basis: [] };
  assert.doesNotThrow(() => validateVoice(voice));
  assert.throws(() => validateVoice({ ...voice, method: 'x' }), /method/);
});
