import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeLesson, localDay, weekDays } from '../src/lesson.js';

const now = new Date('2026-09-27T10:00:00+09:00');

test('an old lesson\'s summary counts the notes confirmed comfortable, twice or more as repeated', () => {
  const attempt = (midi, extra = {}) => ({ id: `a${Math.random()}`, targetMidi: midi, midi, cents: 0, reliable: true, verified: true, comfort: 'comfortable', reason: 'stable', createdAt: '2026-11-07T01:00:00.000Z', recordingId: null, ...extra });
  const summary = summarizeLesson({ attempts: [attempt(60), attempt(60), attempt(62), attempt(64, { comfort: 'effort' }), attempt(65, { verified: false })] });
  assert.deepEqual([summary.notes, summary.repeated, summary.highest, summary.first, summary.unconfirmed], [[60, 62], [60], 62, 60, 1]);
});

test('local day and week are calendar dates without UTC round trip', () => {
  const d = new Date(2026, 8, 27, 0, 10);
  assert.equal(localDay(d), '2026-09-27');
  const week = weekDays(d);
  assert.equal(week.length, 7);
  assert.equal(week[0], '2026-09-21');
  assert.equal(week[6], '2026-09-27');
});

test('a humming draft left from before is retired once as an interrupted lesson', async () => {
  const { retireDraft } = await import('../src/lesson.js');
  const { defaultState } = await import('../src/storage.js');
  const draft = { id: 's1', startedAt: '2026-11-20T10:00:00.000Z', day: '2026-11-20', status: 'exploring', phase: 'confirm', targetMidi: 60, attempts: [], retryCount: 0, stopReason: null };
  const once = retireDraft({ ...defaultState(), draft });
  assert.equal(once.draft, null);
  assert.deepEqual(once.sessions.map(s => [s.id, s.status, s.stopReason]), [['s1', 'finished', 'interrupted']]);
  assert.equal(retireDraft(once), once, 'nothing to retire returns the same state');
  const replaced = retireDraft({ ...defaultState(), sessions: [{ ...draft }], draft });
  assert.equal(replaced.sessions.length, 1, 'a draft already listed is replaced, not doubled');
});
