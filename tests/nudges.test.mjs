import assert from 'node:assert/strict';
import test from 'node:test';
import { usageSummary, feedbackLink, nextNudge, installHelp } from '../src/nudges.js';
import { defaultState } from '../src/storage.js';

const DAY = 86400000;
const NOW = Date.parse('2026-11-20T03:00:00Z');
const ago = days => new Date(NOW - days * DAY).toISOString();
const withState = ({ finished = 0, unfinished = 0, songs = 0, playlists = 0, settings = {} } = {}) => {
  const base = defaultState();
  return {
    ...base,
    sessions: [...Array.from({ length: finished }, (_, i) => ({ id: `f${i}`, status: 'finished' })), ...Array.from({ length: unfinished }, (_, i) => ({ id: `u${i}`, status: 'active' }))],
    songs: Array.from({ length: songs }, (_, i) => ({ id: `s${i}` })),
    playlists: Array.from({ length: playlists }, (_, i) => ({ id: `p${i}` })),
    settings: { ...base.settings, ...settings },
  };
};
const VOICE = { comfortableHighMidi: 60, voiceType: 'male', method: 'scale', updatedAt: '2026-11-20T01:00:00.000Z', basis: [] };
const hitDrill = { id: 'g', kind: 'scale', day: '2026-11-20', startedAt: '2026-11-20T01:00:00.000Z', endedAt: '2026-11-20T01:02:00.000Z', endReason: 'limit', pattern: 'five', rounds: [{ top: 60, hits: 8, total: 9, passed: true }], topMidi: 60 };
// The three first steps done: a practice with a note hit, a comfortable top, a song.
const guided = (settings = {}, extra = {}) => ({ ...withState({ songs: 1, settings: { voice: VOICE, ...settings }, ...extra }), drills: [hitDrill] });
const at = (state, extra = {}) => nextNudge(state, { today: '2026-11-20', now: NOW, standalone: false, hasFeedbackUrl: true, ...extra });

test('the usage summary counts finished practice, songs and playlists', () => {
  assert.equal(usageSummary(withState({ finished: 3, unfinished: 2, songs: 5, playlists: 2 })), '음정 연습 3회 · 곡 5개 · 플레이리스트 2개');
  assert.equal(usageSummary(withState({ settings: { voice: { comfortableHighMidi: 69 } } })), '음정 연습 0회 · 곡 0개 · 플레이리스트 0개 · 내 음역 설정함');
});

test('the survey link carries the summary where the form asks for it', () => {
  assert.equal(feedbackLink('https://forms.gle/x?entry.1=__USAGE__', '음정 연습 3회 · 곡 5개'), `https://forms.gle/x?entry.1=${encodeURIComponent('음정 연습 3회 · 곡 5개')}`);
  assert.equal(feedbackLink('https://forms.gle/x', '음정 연습 3회'), 'https://forms.gle/x');
  assert.equal(feedbackLink('', '음정 연습 3회'), null);
  assert.equal(feedbackLink(null, '음정 연습 3회'), null);
});

test('the feedback card comes once the three first steps are done, in the guide\'s place', () => {
  assert.equal(at(guided({ installNudgeAt: ago(1) })), 'feedback');
  assert.equal(at(withState({ settings: { installNudgeAt: ago(1), openDays: ['2026-11-18', '2026-11-19'] } })), null, 'days alone are not enough');
  assert.equal(at({ ...withState({ songs: 1, settings: { installNudgeAt: ago(1) } }), drills: [hitDrill] }), null, 'the top not saved yet');
  assert.equal(at(guided({ installNudgeAt: ago(1) }), { hasFeedbackUrl: false }), null, 'no survey');
  assert.equal(at(guided({ installNudgeAt: ago(1), feedbackNudgeAt: ago(1) })), null, 'put off once');
  assert.equal(at(guided({ installNudgeAt: ago(1), feedbackAt: ago(3) })), null, 'already answered');
});

test('the home-screen card shows until it is added or put off', () => {
  assert.equal(at(withState()), 'install');
  assert.equal(at(withState(), { standalone: true }), null);
  assert.equal(at(withState({ settings: { installNudgeAt: ago(0) } })), null);
});

test('the backup card comes with something worth keeping, then every two weeks', () => {
  const ready = settings => withState({ finished: 2, settings: { installNudgeAt: ago(1), feedbackAt: ago(1), ...settings } });
  assert.equal(at(ready()), 'backup');
  assert.equal(at(withState({ songs: 3, settings: { installNudgeAt: ago(1), feedbackAt: ago(1) } })), 'backup');
  assert.equal(at(withState({ finished: 1, songs: 2, settings: { installNudgeAt: ago(1), feedbackAt: ago(1) } })), null, 'not much yet');
  assert.equal(at(ready({ backupNudgeAt: ago(14) })), 'backup');
  assert.equal(at(ready({ backupNudgeAt: ago(13) })), null);
  assert.equal(at(ready({ lastBackupAt: ago(13) })), null);
  assert.equal(at(ready({ lastBackupAt: ago(15) })), 'backup');
});

test('one card at a time, the survey first', () => {
  assert.equal(at(guided()), 'feedback');
  assert.equal(at(guided({ feedbackAt: ago(1) })), 'install');
  assert.equal(at(withState()), 'install', 'while the guide shows, the home-screen card may');
});

test('adding to the home screen: the iPhone words say its home-screen app asks for the invite once more', () => {
  const ios = installHelp('ios');
  assert.ok(ios.startsWith('공유 버튼(네모 위로 화살표)을 누르고 ‘홈 화면에 추가’를 골라 주세요. 사파리는 화면 아래쪽'), ios);
  for (const words of ['초대 코드를 한 번 더', '받은 초대 링크를 그대로 붙여 넣으면 돼요', '기록 백업']) assert.ok(ios.includes(words), words);
  assert.equal(installHelp('android'), '브라우저 메뉴(⋮)에서 ‘홈 화면에 추가’를 골라 주세요.');
  assert.equal(installHelp('other'), installHelp('android'));
});

test('the survey tag: four characters made from the device number, the same every time, and nothing without a number', async () => {
  const { deviceTag } = await import('../src/nudges.js');
  const one = await deviceTag('5f0c2c1e-8d1b-4e0a-9a51-3c2b9f6d7e11');
  assert.match(one, /^[0-9a-f]{4}$/);
  assert.equal(await deviceTag('5f0c2c1e-8d1b-4e0a-9a51-3c2b9f6d7e11'), one);
  assert.notEqual(await deviceTag('0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'), one);
  assert.ok(!'5f0c2c1e-8d1b-4e0a-9a51-3c2b9f6d7e11'.includes(one), 'not a piece of the number itself');
  assert.equal(await deviceTag(''), '');
  assert.equal(usageSummary(withState({ finished: 1, songs: 2, playlists: 1 }), 'ab12'), '음정 연습 1회 · 곡 2개 · 플레이리스트 1개 · 기기 ab12');
});

test('practice counts finished humming lessons and drills with a note hit', () => {
  const round = hits => ({ top: 66, hits, total: 9, passed: hits >= 7 });
  const drill = (id, hits) => ({ id, kind: 'scale', day: '2026-11-20', startedAt: '2026-11-20T01:00:00.000Z', endedAt: '2026-11-20T01:02:00.000Z', endReason: 'hard', pattern: 'five', rounds: [round(hits)], topMidi: null });
  const state = { ...withState({ finished: 1, songs: 1, settings: { installNudgeAt: ago(1), voice: VOICE } }), drills: [drill('a', 4), drill('b', 0)] };
  assert.ok(usageSummary(state).startsWith('음정 연습 2회 · '));
  assert.equal(at(state), 'feedback');
  const onlySilent = { ...withState({ songs: 1, settings: { installNudgeAt: ago(1), voice: VOICE } }), drills: [drill('b', 0)] };
  assert.equal(at(onlySilent), null, 'a silent drill is no practice yet');
});
