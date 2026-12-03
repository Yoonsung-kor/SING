import assert from 'node:assert/strict';
import test from 'node:test';
import { practiceHomeView, drillView, drillResultView, drillHistoryItem, roundLine, missChoice } from '../src/drill-views.js';
import { renderView } from '../src/views.js';
import { defaultState } from '../src/storage.js';

const TODAY = '2026-11-27';
const voice = { comfortableHighMidi: 69, voiceType: 'male', method: 'manual', updatedAt: '2026-11-20T00:00:00.000Z', basis: [] };
const stateWith = (extra = {}) => ({ ...defaultState(), ...extra, settings: { ...defaultState().settings, voice, ...(extra.settings ?? {}) } });
const home = (extra = {}) => practiceHomeView({ state: stateWith(extra.state), today: TODAY, drillPattern: 'five', ...extra.v });
const record = (extra = {}) => ({ id: 'd1', kind: 'scale', day: TODAY, startedAt: `${TODAY}T10:00:00.000Z`, endedAt: `${TODAY}T10:03:00.000Z`, endReason: 'hard', pattern: 'five', rounds: [{ top: 66, hits: 9, total: 9, passed: true }, { top: 67, hits: 8, total: 9, passed: true }], topMidi: 67, ...extra });
const result = (rec, suggestion = null, suggestionDone = false, speechMidi = null, extra = {}) => drillResultView({ state: stateWith(extra.state), drillResult: { record: rec, suggestion, suggestionDone, speechMidi, keyChoice: null, saved: false, ...extra.result } });
const noVoice = { settings: { voice: null } };
const voiceAt = midi => ({ settings: { voice: { ...voice, comfortableHighMidi: midi } } });

test('the practice home offers the scale climb with its pattern and a start', () => {
  const html = home();
  for (const text of ['오늘의 음정 연습', '피아노를 듣고 따라 부르면, 내 음이 바로 그려져요.', '음계 오르내리기', "먼저 '안녕하세요'로 말할 때 높이를 재고, 거기서부터 도레미파솔파미레도를 따라 하며 반음씩 올라가요."]) assert.ok(html.includes(text), text);
  assert.match(html, /data-action="drill-pattern" data-id="five" aria-pressed="true"[^>]*>5음/);
  assert.match(html, /data-action="drill-pattern" data-id="octave" aria-pressed="false"[^>]*>8음/);
  assert.match(html, /data-action="drill-scale"[^>]*>시작/);
  assert.match(home({ v: { drillPattern: 'octave' } }), /data-id="octave" aria-pressed="true"/);
  assert.ok(!html.includes('style="'));
});

test('without a comfortable top the home still offers the start: the speaking voice sets where it begins', () => {
  const html = home({ state: { settings: { voice: null } } });
  assert.ok(html.includes('data-action="drill-scale"'));
  assert.ok(!html.includes('data-action="drill-voice"') && !html.includes('먼저 목소리 높이를 골라 주세요.'));
});

test('after pain today the home only says to rest', () => {
  const hurt = record({ rounds: [], topMidi: null, endReason: 'pain' });
  const html = home({ state: { drills: [hurt] } });
  assert.ok(html.includes('오늘은 불편하다고 알려 주셨어요. 목소리를 쉬어 가요.'));
  assert.match(html, /data-action="drill-pain-undo"[^>]*>잘못 눌렀어요</, 'a mistaken tap can be taken back');
  assert.ok(!html.includes('data-action="drill-scale"') && !html.includes('data-action="drill-voice"'));
  assert.ok(home({ state: { drills: [{ ...hurt, day: '2026-11-26' }] } }).includes('data-action="drill-scale"'), 'yesterday does not count');
});

test('the microphone problem shows on the practice home', () => {
  assert.ok(practiceHomeView({ state: stateWith(), today: TODAY, drillPattern: 'five', error: '마이크 권한이 꺼져 있어요.' }).includes('마이크 권한이 꺼져 있어요.'));
});

test('the drill screen is a stage the runner fills, with the ways out', () => {
  const html = drillView({ state: stateWith(), drillPattern: 'five' });
  assert.match(html, /<div id="drill-stage" class="drill-stage"><\/div>/);
  assert.match(html, /data-action="drill-hard"[^>]*>여기부터 힘들어요/);
  assert.match(html, /data-action="drill-pain"[^>]*>아프거나 불편해요 · 바로 마치기/);
  assert.match(html, /data-action="drill-leave"[^>]*>그만하기/);
  assert.ok(!html.includes('style="'));
});

const BASIS = '곡 추천과 키 안내가 이 높이를 기준으로 해요.';

test('with a comfortable top saved, the result tells the highest note passed and asks to raise it', () => {
  const html = result(record({ topMidi: 70 }), { kind: 'raise', midi: 70 });
  for (const text of ['<p class="eyebrow">편하게 지나간 가장 높은 음</p>', '2옥 라♯', '통과한 판 2개', '힘들다고 알려 준 곳에서 마쳤어요', '편한 최고음을 여기(2옥 라♯)로 바꿀까요?', BASIS]) assert.ok(html.includes(text), text);
  assert.match(html, /data-action="drill-high-yes"[^>]*>바꾸기/);
  assert.match(html, /data-action="drill-high-no"[^>]*>그대로 두기/);
  assert.ok(!html.includes('drill-key'), 'a saved voice keeps its key');
  assert.ok(!result(record(), { kind: 'raise', midi: 70 }, true).includes('바꿀까요'), 'answered once');
});

test('a lower result than the saved top is asked about too', () => {
  const lower = result(record(), { kind: 'lower', midi: 67 });
  assert.ok(lower.includes('오늘은 2옥 솔까지 편했어요. 지금 편한 최고음(2옥 라)보다 낮아요. 이 높이로 바꿀까요?'));
  assert.match(lower, /data-action="drill-high-yes"[^>]*>바꾸기/);
  assert.ok(lower.includes(BASIS));
});

test('for someone without a top, the result is the test: the top it found, the key filled in, and one save', () => {
  const set = result(record(), { kind: 'set', midi: 67 }, false, 45, { state: noVoice, result: { keyChoice: 'male' } });
  for (const text of ['편한 최고음은 이 정도로 나왔어요', '2옥 솔', '진성으로 편하게 지나간 가장 높은 음이에요 · 통과한 판 2개', '주로 부르는 키', BASIS]) assert.ok(set.includes(text), text);
  assert.ok(!set.includes('<p class="eyebrow">편하게 지나간 가장 높은 음</p>'));
  assert.match(set, /data-action="drill-key" data-id="male" aria-pressed="true">남자 키</);
  assert.match(set, /data-action="drill-key" data-id="female" aria-pressed="false">여자 키</);
  assert.match(set, /data-action="drill-high-yes">저장하기</);
  const unheard = result(record(), { kind: 'set', midi: 67 }, false, null, { state: noVoice });
  assert.match(unheard, /data-action="drill-high-yes" disabled>저장하기</, 'no key, no save');
  assert.match(unheard, /data-id="male" aria-pressed="false"/);
});

test('once saved the card says so, and the next step goes to the songs at this height', () => {
  const saved = result(record(), { kind: 'set', midi: 67 }, true, 45, { state: voiceAt(67), result: { keyChoice: 'male', saved: true } });
  assert.ok(saved.includes('저장했어요 ✓'));
  assert.ok(!saved.includes('drill-high-yes'));
  assert.match(saved, /data-action="songs">이 높이로 곡 고르기</);
  assert.ok(saved.indexOf('data-action="songs"') < saved.indexOf('data-action="practice-home">다시 하기'), 'the next step comes first');
  assert.match(result(record(), null, false, null, { state: voiceAt(67) }), /data-action="songs">이 높이로 곡 고르기</, 'already the same top');
  assert.match(result(record(), { kind: 'lower', midi: 67 }), /data-action="songs">곡 고르러 가기</);
  assert.ok(!result(record({ rounds: [{ top: 66, hits: 3, total: 9, passed: false }], topMidi: null })).includes('data-action="songs"'), 'nothing passed, no height to choose by');
});

test('a five-note climb with a round passed offers the eight-note one as a challenge', () => {
  const html = result(record());
  assert.ok(html.includes('8음 음계로 더 넓게 도전해 볼 수도 있어요'));
  assert.match(html, /data-action="drill-octave"[^>]*>8음으로 해 보기</);
  assert.ok(!result(record({ pattern: 'octave' })).includes('drill-octave'), 'already the eight');
  assert.ok(!result(record({ rounds: [{ top: 66, hits: 3, total: 9, passed: false }], topMidi: null })).includes('drill-octave'), 'nothing passed yet');
  assert.ok(!result(record({ endReason: 'pain' })).includes('drill-octave'), 'not after pain');
});

test('a result ended by pain offers to take it back; others do not', () => {
  assert.match(result(record({ endReason: 'pain', rounds: [], topMidi: null })), /data-action="drill-pain-undo"[^>]*>잘못 눌렀어요</);
  assert.ok(!result(record()).includes('drill-pain-undo'));
});

test('the result says the speaking pitch the climb started from, when it was heard', () => {
  assert.ok(result(record(), null, false, 45).includes('말소리 높이 0옥 라에서 시작했어요'));
  assert.ok(!result(record(), null, false, null).includes('말소리 높이'), 'started from the comfortable top');
});

test('no round passed says so kindly; each end has its words, with the pattern\'s pass count', () => {
  assert.ok(result(record({ rounds: [{ top: 66, hits: 3, total: 9, passed: false }], topMidi: null, endReason: 'limit' })).includes('이번엔 통과한 판이 없어요. 목을 풀고 다시 해 봐요.'));
  const words = { done: '정한 만큼 다 했어요', limit: '세 번 이어서 6음에 못 미쳐 여기서 마쳤어요', manual: '최고음을 직접 입력하기로 했어요', range: '앱이 들려줄 수 있는 가장 높은 음까지 갔어요', hard: '힘들다고 알려 준 곳에서 마쳤어요', pain: '불편해서 바로 마쳤어요', left: '중간에 나갔어요' };
  for (const [endReason, text] of Object.entries(words)) assert.ok(result(record({ endReason })).includes(text), endReason);
  assert.ok(result(record({ endReason: 'limit', pattern: 'octave' })).includes('세 번 이어서 10음에 못 미쳐 여기서 마쳤어요'));
});

test('with no round passed, the top can still be typed in by hand', () => {
  const none = result(record({ rounds: [{ top: 66, hits: 3, total: 9, passed: false }], topMidi: null, endReason: 'limit' }));
  assert.match(none, /data-action="top-manual"[^>]*>최고음 직접 입력하기</);
  assert.ok(!result(record()).includes('top-manual'), 'a passed round has its own save');
});

test('after a miss the singer chooses: the same round again, or the top typed by hand, with the chances left', () => {
  const html = missChoice({ status: 'running', pattern: 'five', fails: 1 });
  assert.ok(html.includes('다시 해 볼까요? 남은 기회 2번'));
  assert.match(html, /data-action="drill-retry"[^>]*>다시 하기</);
  assert.match(html, /data-action="drill-manual"[^>]*>최고음 직접 입력하기</);
  assert.ok(missChoice({ status: 'running', pattern: 'five', fails: 2 }).includes('남은 기회 1번'));
  assert.match(drillView({ state: stateWith(), drillPattern: 'five' }), /<div id="drill-choice" class="drill-choice"><\/div>/);
});

test('a practice in the records: its day, the note reached and the rounds passed', () => {
  const html = drillHistoryItem(record());
  assert.ok(html.includes('음계 오르내리기') && html.includes('2옥 솔까지 · 통과 2판') && html.includes('음정'));
  assert.ok(drillHistoryItem(record({ rounds: [{ top: 66, hits: 2, total: 9, passed: false }], topMidi: null })).includes('통과한 판 없음'));
});

test('the history page lists old humming lessons and new practice together, newest first', () => {
  const lesson = { id: 's1', startedAt: '2026-11-26T09:00:00.000Z', day: '2026-11-26', status: 'finished', targetMidi: 60, phase: 'result', retryCount: 0, stopReason: null, completedAt: '2026-11-26T09:05:00.000Z', attempts: [] };
  const html = renderView({ page: 'history', state: { ...defaultState(), sessions: [lesson], drills: [record()] }, session: null, busy: false, demo: false });
  const practice = html.indexOf('음계 오르내리기');
  const old = html.indexOf('편한 음 찾기');
  assert.ok(practice > 0 && old > 0 && practice < old, 'today\'s practice above yesterday\'s lesson');
  const before = { ...defaultState(), sessions: [lesson] };
  delete before.drills;
  assert.ok(renderView({ page: 'history', state: before, session: null, busy: false, demo: false }).includes('편한 음 찾기'), 'a state from before drills');
});

test('the three pages are reachable through renderView', () => {
  const v = { state: stateWith(), today: TODAY, drillPattern: 'five', drillResult: { record: record(), suggestion: null, suggestionDone: false }, session: null, busy: false, demo: false };
  assert.ok(renderView({ ...v, page: 'practice-home' }).includes('data-action="drill-scale"'));
  assert.ok(renderView({ ...v, page: 'drill' }).includes('id="drill-stage"'));
  assert.ok(renderView({ ...v, page: 'drill-result' }).includes('편하게 지나간 가장 높은 음'));
});

test('the line under a judged round: next step up, one more try, or that the voice was not heard', () => {
  const running = { status: 'running', pattern: 'five' };
  assert.equal(roundLine({ hits: 8, total: 9, passed: true }, running, true), '9음 중 8음 맞았어요 · 다음은 반음 위');
  assert.equal(roundLine({ hits: 5, total: 9, passed: false }, running, true), '9음 중 5음 · 6음이 필요해요.');
  assert.equal(roundLine({ hits: 5, total: 15, passed: false }, { status: 'running', pattern: 'octave' }, true), '15음 중 5음 · 10음이 필요해요.');
  assert.equal(roundLine({ hits: 9, total: 9, passed: true }, { status: 'ended', pattern: 'five' }, true), '9음 중 9음 맞았어요');
  assert.equal(roundLine({ hits: 0, total: 9, passed: false }, running, false), '소리가 잘 안 들렸어요. 평소 크기로 따라 불러 주세요.');
  assert.equal(roundLine({ hits: 0, total: 9, passed: false, octaveBelow: true }, running, true), '피아노보다 한 옥타브 낮게 불렀어요. 피아노와 같은 높이로 불러 보세요.');
  assert.equal(roundLine({ hits: 0, total: 9, passed: false, octaveBelow: true }, { status: 'ended', pattern: 'five' }, true), '피아노보다 한 옥타브 낮게 불렀어요. 피아노와 같은 높이로 불러 보세요.');
});

test('in the demo the practice home says it still uses the microphone and keeps nothing', () => {
  const html = practiceHomeView({ state: stateWith(), today: TODAY, drillPattern: 'five', demo: true });
  assert.ok(html.includes('체험 모드에서도 연습은 마이크를 써요. 기록은 남지 않아요.'));
  assert.ok(!home().includes('체험 모드'));
});
