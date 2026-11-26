import assert from 'node:assert/strict';
import test from 'node:test';
import { songFrames, validatePracticeRequest } from '../src/practice-feedback.js';

test('feedback requests are checked before they reach the AI: a song\'s spots only; the humming lesson is refused now', () => {
  const humming = { kind: 'humming', attempts: [{ target: '1옥 라', sung: '1옥 솔♯', centsOff: -70, comfort: 'effort', reason: 'stable' }], comfortableNotes: ['1옥 솔'], todayHigh: '1옥 솔', previousHigh: null, comfortableHigh: '2옥 도', stoppedForPain: false };
  const spots = { kind: 'spots', song: { title: '너의 모든 순간', artist: '성시경' }, comfortableHigh: '2옥 라', items: [{ id: 's1', kind: 'high-hold', outcome: 'kept', section: '후렴 1', from: null, to: '2옥 라', over: null, repeated: false }] };
  assert.deepEqual(validatePracticeRequest(spots), spots);
  const oldSong = { kind: 'song', song: { title: '곡', artist: '' }, comfortableHigh: null, lines: [{ id: 0, section: '', voiced: 1, top: null, overComfort: 0, wobble: 0, gaps: 0 }], chorusDiffs: [] };
  for (const bad of [
    oldSong,
    humming,
    { ...humming, kind: 'x' },
    { ...humming, attempts: Array.from({ length: 41 }, () => humming.attempts[0]) },
    { ...humming, attempts: [{ ...humming.attempts[0], comfort: 'x' }] },
    { ...humming, comfortableHigh: '<b>' },
    { ...spots, items: [] },
    null,
  ]) assert.throws(() => validatePracticeRequest(bad), /bad practice request/, JSON.stringify(bad)?.slice(0, 60));
});

test('measured video times become song times by taking off the start difference (0 before aligning)', () => {
  assert.deepEqual(songFrames([{ time: 20, midi: 60 }, { time: 21.5, midi: null }], 15), [{ songTime: 5, midi: 60 }, { songTime: 6.5, midi: null }]);
  assert.deepEqual(songFrames([{ time: 3, midi: 57 }], 0), [{ songTime: 3, midi: 57 }]);
});
