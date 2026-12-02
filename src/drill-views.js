// The pitch practice's pages: its home (the scale climb's card), the drill page (a stage the runner draws in, and
// the ways out), the result, and a practice's line in the records. Words only; src/drill.js decides everything.
import { DRILL, PATTERNS, painToday } from './drill.js';
import { koreanNote } from './notes.js';
import { localDay } from './lesson.js';

const e = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const button = (label, action, { id = null, cls = '', pressed = null, disabled = false } = {}) => `<button class="button ${cls}" data-action="${action}"${id === null ? '' : ` data-id="${e(id)}"`}${pressed === null ? '' : ` aria-pressed="${pressed}"`}${disabled ? ' disabled' : ''}>${label}</button>`;
const back = (label, action) => `<button class="back-button" data-action="${action}">‹ ${label}</button>`;
const dayText = day => /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date(`${day}T12:00:00`)) : '';

const PATTERN_NAMES = { five: '5음', octave: '8음' };
const endWords = (reason, pattern) => ({
  done: '정한 만큼 다 했어요',
  limit: `세 번 이어서 ${PATTERNS[pattern]?.pass ?? PATTERNS.five.pass}음에 못 미쳐 여기서 마쳤어요`,
  manual: '최고음을 직접 입력하기로 했어요',
  range: '앱이 들려줄 수 있는 가장 높은 음까지 갔어요',
  hard: '힘들다고 알려 준 곳에서 마쳤어요',
  pain: '불편해서 바로 마쳤어요',
  left: '중간에 나갔어요',
}[reason] ?? '');

/** The practice home: the scale climb (it starts from the speaking voice), or a day of rest after pain. */
export function practiceHomeView(v) {
  const today = v.today ?? localDay();
  const pattern = PATTERNS[v.drillPattern] ? v.drillPattern : 'five';
  const error = v.error ? `<div class="error-box" role="alert">${e(v.error)}</div>` : '';
  const demo = v.demo ? '<p class="subtle">체험 모드에서도 연습은 마이크를 써요. 기록은 남지 않아요.</p>' : '';
  let action;
  // A pain tapped by mistake can be taken back (only a practice's pain: old humming lessons cannot end in one any more).
  const undo = (v.state.drills ?? []).some(drill => drill.day === today && drill.endReason === 'pain') ? button('잘못 눌렀어요', 'drill-pain-undo', { cls: 'secondary small' }) : '';
  if (painToday(v.state, today)) action = `<p class="hint">오늘은 불편하다고 알려 주셨어요. 목소리를 쉬어 가요.</p>${undo}`;
  else action = `<div class="drill-patterns" role="group" aria-label="음계 길이">${Object.keys(PATTERNS).map(name => button(PATTERN_NAMES[name], 'drill-pattern', { id: name, cls: `secondary small${name === pattern ? ' on' : ''}`, pressed: name === pattern })).join('')}</div>${button('시작', 'drill-scale')}`;
  return `<div class="narrow">${back('오늘의 연습', 'home')}<div class="lesson-header"><h1>오늘의 음정 연습</h1><p>피아노를 듣고 따라 부르면, 내 음이 바로 그려져요.</p></div>${error}${demo}<section class="surface drill-card"><h2>음계 오르내리기</h2><p>먼저 '안녕하세요'로 말할 때 높이를 재고, 거기서부터 도레미파솔파미레도를 따라 하며 반음씩 올라가요.</p>${action}</section></div>`;
}

/** The drill page: the runner draws the round in #drill-stage; the buttons stay. */
export function drillView(v) {
  const pattern = PATTERNS[v.drillPattern] ? v.drillPattern : 'five';
  return `<div class="narrow drill-page"><div class="lesson-header"><h1>음계 오르내리기</h1><p>${PATTERN_NAMES[pattern]} · 피아노를 듣고, 같은 음을 ‘으음—’이나 ‘아—’로 따라 해요.</p></div><div id="drill-stage" class="drill-stage"></div><div id="drill-choice" class="drill-choice"></div><div class="drill-ways-out">${button('여기부터 힘들어요', 'drill-hard', { cls: 'secondary' })}${button('그만하기', 'drill-leave', { cls: 'quiet' })}</div><button class="stop-link" data-action="drill-pain">아프거나 불편해요 · 바로 마치기</button></div>`;
}

const KEYS = { male: '남자 키', female: '여자 키' };
const BASIS = '<p class="subtle">곡 추천과 키 안내가 이 높이를 기준으로 해요.</p>';

/**
 * What to do with the comfortable top: a first one is saved with one tap (the key one mostly sings in filled in from the
 * speaking pitch, changed with a tap; no key, no save); a saved one is asked about, higher or lower.
 */
function suggestionBlock(suggestion, { keyChoice = null, currentTop = null } = {}) {
  if (!suggestion) return '';
  if (suggestion.kind === 'set') {
    const keys = Object.entries(KEYS).map(([id, label]) => button(label, 'drill-key', { id, cls: `secondary small${keyChoice === id ? ' on' : ''}`, pressed: keyChoice === id })).join('');
    return `<div class="suggest-card"><div class="drill-keys" role="group" aria-label="주로 부르는 키"><span>주로 부르는 키</span>${keys}</div><div class="action-row">${button('저장하기', 'drill-high-yes', { cls: 'small', disabled: !keyChoice })}</div>${BASIS}</div>`;
  }
  const name = e(koreanNote(suggestion.midi));
  const ask = suggestion.kind === 'lower'
    ? `오늘은 ${name}까지 편했어요. 지금 편한 최고음(${e(koreanNote(currentTop))})보다 낮아요. 이 높이로 바꿀까요?`
    : `편한 최고음을 여기(${name})로 바꿀까요?`;
  return `<div class="suggest-card"><p>${ask}</p><div class="action-row">${button('바꾸기', 'drill-high-yes', { cls: 'small' })}<button class="text-button" data-action="drill-high-no">그대로 두기</button></div>${BASIS}</div>`;
}

/**
 * The result: the highest round passed (for someone without a comfortable top, the top this test found), how many, why
 * it ended, where it started, what to do with the comfortable top, and the songs as the next step.
 */
export function drillResultView(v) {
  const { record, suggestion = null, suggestionDone = false, speechMidi = null, keyChoice = null, saved = false } = v.drillResult ?? {};
  if (!record) return `<div class="narrow">${back('오늘의 음정 연습', 'practice-home')}</div>`;
  const passed = record.rounds.filter(round => round.passed).length;
  const reached = Number.isInteger(record.topMidi);
  const note = reached ? `<p class="drill-top">${e(koreanNote(record.topMidi))}</p>` : '';
  const top = !reached ? `<p>이번엔 통과한 판이 없어요. 목을 풀고 다시 해 봐요.</p>${button('최고음 직접 입력하기', 'top-manual', { cls: 'secondary small' })}`
    : suggestion?.kind === 'set' ? `<p class="eyebrow">편한 최고음은 이 정도로 나왔어요</p>${note}<p>진성으로 편하게 지나간 가장 높은 음이에요 · 통과한 판 ${passed}개</p>`
      : `<p class="eyebrow">편하게 지나간 가장 높은 음</p>${note}<p>통과한 판 ${passed}개</p>`;
  const currentTop = v.state?.settings?.voice?.comfortableHighMidi ?? null;
  const card = saved ? '<p class="drill-saved">저장했어요 ✓</p>' : suggestionDone ? '' : suggestionBlock(suggestion, { keyChoice, currentTop });
  const next = reached ? button(currentTop === record.topMidi ? '이 높이로 곡 고르기' : '곡 고르러 가기', 'songs', { cls: 'drill-next' }) : '';
  return `<div class="narrow">${back('오늘의 음정 연습', 'practice-home')}<div class="lesson-header"><h1>음계 오르내리기</h1><p>${e(endWords(record.endReason, record.pattern))}</p></div><section class="surface drill-result">${top}${Number.isInteger(speechMidi) ? `<p class="subtle">말소리 높이 ${e(koreanNote(speechMidi))}에서 시작했어요</p>` : ''}${card}${record.pattern === 'five' && passed > 0 && record.endReason !== 'pain' ? `<div class="drill-challenge"><p>8음 음계로 더 넓게 도전해 볼 수도 있어요</p>${button('8음으로 해 보기', 'drill-octave', { cls: 'secondary small' })}</div>` : ''}</section><div class="action-row">${next}${record.endReason === 'pain' ? button('잘못 눌렀어요', 'drill-pain-undo', { cls: 'secondary' }) : ''}${button('다시 하기', 'practice-home', { cls: 'secondary' })}${button('기록 보기', 'history', { cls: 'quiet' })}</div></div>`;
}

/** A practice's line in the records. */
export function drillHistoryItem(drill) {
  if (drill.kind !== 'scale') return '';
  const passed = drill.rounds.filter(round => round.passed).length;
  const line = Number.isInteger(drill.topMidi) ? `${e(koreanNote(drill.topMidi))}까지 · 통과 ${passed}판` : '통과한 판 없음';
  return `<article class="record-item"><div class="record-head"><div><h2>${e(dayText(drill.day))} · 음계 오르내리기</h2><p>${line} · ${e(endWords(drill.endReason, drill.pattern))}</p></div><span class="badge">음정</span></div></article>`;
}

/** The line under a judged round: the next step up, one more try, or that the voice was not heard. */
export function roundLine(judged, climb, voiced) {
  if (!voiced) return '소리가 잘 안 들렸어요. 평소 크기로 따라 불러 주세요.';
  if (judged.octaveBelow) return '피아노보다 한 옥타브 낮게 불렀어요. 피아노와 같은 높이로 불러 보세요.';
  const score = `${judged.total}음 중 ${judged.hits}음`;
  if (climb.status !== 'running') return `${score} 맞았어요`;
  if (judged.passed) return `${score} 맞았어요 · 다음은 반음 위`;
  return `${score} · ${PATTERNS[climb.pattern]?.pass ?? PATTERNS.five.pass}음이 필요해요.`;
}

/** After a miss with chances left: the same round again, or the top typed in by hand (ends the climb). */
export function missChoice(climb) {
  return `<p class="drill-ask">다시 해 볼까요? 남은 기회 ${DRILL.failLimit - climb.fails}번</p><div class="action-row">${button('다시 하기', 'drill-retry')}${button('최고음 직접 입력하기', 'drill-manual', { cls: 'secondary' })}</div>`;
}
