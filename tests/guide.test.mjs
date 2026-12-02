import assert from 'node:assert/strict';
import test from 'node:test';
import { guideSteps } from '../src/guide.js';
import { defaultState } from '../src/storage.js';

const drill = hits => ({ id: `d${hits}`, kind: 'scale', day: '2026-12-02', startedAt: '2026-12-02T10:00:00.000Z', endedAt: '2026-12-02T10:03:00.000Z', endReason: 'limit', pattern: 'five', rounds: [{ top: 60, hits, total: 9, passed: false }], topMidi: null });
const voice = { comfortableHighMidi: 60, voiceType: 'male', method: 'scale', updatedAt: '2026-12-02T10:04:00.000Z', basis: [] };
const done = state => guideSteps(state).map(step => `${step.id}:${step.done}`).join(' ');

test('the first-use guide has three steps in order, none done on a new phone', () => {
  assert.equal(done(defaultState()), 'scale:false top:false song:false');
});

test('the scale step needs a practice with a note hit; the top step a saved top; the song step a song', () => {
  const state = defaultState();
  assert.equal(done({ ...state, drills: [drill(0)] }), 'scale:false top:false song:false', 'a practice with nothing hit does not count');
  assert.equal(done({ ...state, drills: [drill(0), drill(1)] }), 'scale:true top:false song:false');
  assert.equal(done({ ...state, settings: { ...state.settings, voice } }), 'scale:false top:true song:false', 'a top set any way counts');
  assert.equal(done({ ...state, songs: [{ id: 's1' }] }), 'scale:false top:false song:true');
});
