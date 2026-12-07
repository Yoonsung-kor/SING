import { songFrames } from './practice-feedback.js';
import { createSingAlong } from './sing-along.js';
import { findSpots } from './hard-spots.js';
import { spotsPayload, defaultSentence, cleanSpotWords } from './spot-words.js';
import { fileProblem, decodeToMono } from './karaoke-file.js';
import { runAnalysis } from './analysis-client.js';
import { createKaraokeRecorder } from './karaoke-recorder.js';
import { localDay, addActivity, retireDraft } from './lesson.js';
import { DRILL, PATTERNS, scaleStartTop, speechPitch, speechStartTop, keyFromSpeech, roundTargets, judgeRound, startClimb, nextClimb, endClimb, scaleRecord, drillCounts, painToday, topSuggestion, undoPain } from './drill.js';
import { createDrillRunner } from './drill-runner.js';
import { roundLine, missChoice } from './drill-views.js';
import { countdown } from './countdown.js';
import { koreanNote } from './notes.js';
import { defaultState, openStore } from './storage.js';
import { AudioEngine, microphoneError } from './audio.js';
import { renderView, pageNotice } from './views.js';
import { songDetailParts } from './song-views.js';
import { defaultSongUi, currentVideoId, firstLyricLine, karaokeGraphTime } from './song-media-views.js';
import { createSongPlayer } from './song-player.js';
import { readMedia, validateMedia, expireMedia, mediaNeeds, withSections, withNoTiming, withPasted, withCandidates, withProvisionalOriginal, upgradeOriginal, canSearchOriginal, dropCandidate, nextCandidate, setStart, canSetStart, startOf, toVideoTime, pinVideoTime, addPin, removePin, currentSectionIndex, lyricIndex, parseYoutubeLink, sameSongQuery, lyricsSearchQuery, readLyricsCandidates } from './song-media.js';
import { createSong, updateSong } from './songs.js';
import { createPlaylist, renamePlaylist, removeSong, applyMembership, removeSongEverywhere, addSong, setRecommendations, takeRecommendation, rejectRecommendation, isValidRecItem, PLAYLIST_LIMITS } from './playlists.js';
import { buildRecommendationRequest, suggestKey, sameSong } from './recommend.js';
import { playlistHomeResults } from './playlist-views.js';
import { hasCurrentConsent, withConsent, withoutConsent } from './consent.js';
import { shouldShowOnboarding, startOnboarding, addPick, applyLookup, setVoiceType, setPickKey, toggleOctave, removePick, onboardingResult, commitOnboarding, commitManual, dismissOnboarding, emptySearch, markSlow, startPicker, commitPicks } from './onboarding.js';
import { searchResultsHtml, voicePicksHtml, pickActionsHtml } from './onboarding-views.js';
import { RANGE_BOUNDS, candidateShift, validateVoice } from './vocal-range.js';
import { createApi, inviteFromHash, inviteFromInput } from './api.js';
import { createBackTrap } from './back.js';
import { inAppBrowser, externalUrl, platform, isStandalone } from './environment.js';
import { nextNudge, usageSummary, feedbackLink, deviceTag, installHelp as installHelpFor } from './nudges.js';

const root = document.querySelector('#app');
const audio = new AudioEngine();
// A free server sleeps when nobody uses it; the notice shows while it wakes (stays under any storage notice).
let serverWaking = false;
let lastAwake = 0;
// What the server told us (GET /api/config), and the invite screen's message.
let appConfig = { inviteRequired: false, feedbackUrl: null };
let inviteError = '';
// Inside KakaoTalk's own browser: the link that asks KakaoTalk to open the page in the default browser.
let outsideUrl = null;
// Adding to the home screen: Android Chrome offers its own prompt (kept until the friend taps); elsewhere we explain.
// An iPhone has no prompt at all, so its card shows the steps from the start.
let installPrompt = null;
let installHelp = platform(navigator.userAgent, { maxTouchPoints: navigator.maxTouchPoints }) === 'ios' ? installHelpFor('ios') : null;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
window.addEventListener('appinstalled', () => { installPrompt = null; markNow('installNudgeAt'); });
const WAKE_AGAIN_MS = 10 * 60 * 1000;
const LIMIT_MESSAGES = { 'daily-limit': '오늘 쓸 수 있는 횟수를 다 썼어요. 내일 다시 쓸 수 있어요.', 'slow-down': '잠시 후 다시 시도해 주세요.' };
const api = createApi({
  onWaking: waking => {
    serverWaking = waking;
    const box = document.querySelector('#page-notice');
    if (box) box.innerHTML = pageNotice({ storageError, serverWaking });
  },
  onLimit: kind => toast(LIMIT_MESSAGES[kind]),
  onInvite: () => inviteRefused(),
});
// The survey's tag for this phone (src/nudges.js deviceTag), worked out once: the survey opens without waiting.
let surveyTag = '';
deviceTag(api.deviceId()).then(tag => { surveyTag = tag; }).catch(() => {});

// The phone's back button goes back inside the app (the screen's own back button), not out of it.
const backTrap = createBackTrap({
  history: window.history,
  listen: (type, fn) => window.addEventListener(type, fn),
  getPage: () => page,
  getContext: () => ({ panelOpen: Boolean(songUi.panel), hasPicks: Boolean(onboarding?.picks?.length), editingPlaylist: Boolean(playlistDraft?.id) }),
  run: action => handle(action, action === 'playlist-open' ? playlistDraft?.id : undefined).catch(err => {
    busy = false;
    render();
    toast(err?.message || '작업을 마치지 못했어요. 다시 시도해 주세요.');
  }),
});

/** Asks the server to wake up; the notice appears only if it is slow to answer. */
async function wakeServer() {
  if (await api.wake()) lastAwake = Date.now();
}
let store = null;
let state = defaultState();
let liveState = null;
let liveStorageError = '';
let page = 'home';
// The old humming lesson opened from the records.
let session = null;
let savedPlayUrl = null;
// The pitch practice: its runner while it runs, the climb, when it started, the pattern and voice chosen, the result.
let drillRunner = null;
let drillClimb = null;
let drillStartedAt = null;
let drillPattern = 'five';
let drillSpeech = null;
// After a miss the climb waits here for the singer's choice ('retry', 'manual', or 'stop' when the drill ends).
let drillChoice = null;
let drillResult = null;
let busy = false;
let demo = false;
let error = '';
let storageError = '';
let initialized = false;
let operation = 0;
let songQuery = '';
let songDraft = null;
let songError = '';
let selectedSongId = null;
let selectedPlaylistId = null;
let playlistDraft = null;
let playlistError = '';
let recLoading = null;
let recError = null;
let consentReturn = 'playlist';
// The past column opened from 알아두기's list (null: today's).
let learnColumnId = null;
// Bumped by each sing-along take, so an answer for an older take is dropped.
let singRequest = 0;
// A report whose words wait for consent ("AI로 설명 다듬기"): kept through the consent screen, then shown again.
let reportBeforeConsent = null;
// The karaoke recording being analysed or reported on ({ samples, cancel }), in memory only; and its playback.
let karaokeTake = null;
let karaokePlayback = null;
// Recording at the karaoke room inside the app, while the microphone is open (src/karaoke-recorder.js).
let karaokeRecorder = null;
// Recording in the app is shown only on pages opened with ?record until it has been checked at a karaoke room
// (plan N Task 7): phones may treat the sound differently from their own recorder app, which is what was tested.
let pendingPickList = null;
// Pages that own the shared pick state: onboarding and '곡 찾아 담기'.
const isPickerPage = target => target.startsWith('voice-') || target === 'song-pick';
let rangeToken = 0;
let toastTimer;
// '내 음역' onboarding: the epoch changes whenever onboarding restarts or the user leaves it,
// so late search or lookup answers never land in a new onboarding or on another page.
let onboarding = null;
let onboardingEpoch = 0;
let searchTimer = null;
let searchToken = 0;
let lookupQueue = [];
let lookupActive = 0;
let aiOffToastShown = false;
// Song screen: the player stays mounted while the song is open (playerFor), so render() redraws around it.
let songUi = defaultSongUi();
let playerFor = null;
let pendingPaste = null;
let pinDraft = null;
let mediaTicker = null;
// Lyrics live in memory only (per song, gone when the app reloads); they are never saved or backed up.
const songLyrics = new Map();
// The sing-along measurement in progress (microphone open) and the video it times, or null.
let singAlong = null;
// The 3·2·1 before singing along: a newer tap, leaving the song or another video makes an older count start nothing.
let singCountToken = 0;
let singVideoId = null;
let lyricsStyle = 'karaoke';
let lyricsScrollAt = 0;
const lookupsInFlight = new Set();
const songPlayer = createSongPlayer({ onState: handlePlayerState, onError: handlePlayerError, onLoadFail: () => toast('영상 플레이어를 불러오지 못했어요. 잠시 후 다시 열어 주세요.') });
const LOOKUP_CONCURRENCY = 3;
const SEARCH_SLOW_MS = 3000;
const LOOKUP_SLOW_MS = 15000;

function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('visible'), 4500);
}

function render(focus = false) {
  // A drill in progress owns its stage (src/drill-runner.js): only the page notice may change meanwhile.
  if (page === 'drill' && drillRunner?.running && document.querySelector('#drill-stage')) {
    const notice = document.querySelector('#page-notice');
    if (notice) notice.innerHTML = pageNotice({ storageError, serverWaking });
    return;
  }
  // Home shows one reminder (survey, home screen, backup), never in the demo.
  const nudge = initialized && !demo && page === 'home'
    ? nextNudge(state, { today: localDay(), now: Date.now(), standalone: isStandalone({ matchMedia: query => window.matchMedia(query), standalone: navigator.standalone }), hasFeedbackUrl: Boolean(appConfig.feedbackUrl) })
    : null;
  const v = { page, state, session, busy, demo, error, storageError, songQuery, songDraft, songError, selectedSongId, selectedPlaylistId, playlistDraft, playlistError, recLoading, recError, onboarding, loading: !initialized && !demo, songUi: { ...songUi, consent: hasCurrentConsent(state.settings), comfortHigh: state.settings.voice?.comfortableHighMidi ?? null, karaokeAudio: Boolean(karaokeTake?.samples) }, lyricsLines: songLyrics.get(selectedSongId) ?? null, learnColumnId, today: localDay(), drillPattern, drillResult, serverWaking, inviteError, outsideUrl, nudge, feedbackUrl: appConfig.feedbackUrl, installHelp };
  // While a song's player is mounted, only the parts around it are redrawn: moving an iframe would reload the video.
  if (!focus && page === 'song-detail' && playerFor === selectedSongId && document.querySelector('#song-player-slot')) {
    const parts = songDetailParts(v);
    if (parts) {
      const lyricsScroll = document.querySelector('#lyrics-full')?.scrollTop ?? 0;
      const typing = document.activeElement?.matches?.('#media-link, #media-pin-form input, #lyrics-q') ? { id: document.activeElement.id ? `#${document.activeElement.id}` : '#media-pin-form input', value: document.activeElement.value, start: document.activeElement.selectionStart, end: document.activeElement.selectionEnd } : null;
      document.querySelector('#song-detail-top').innerHTML = parts.top;
      document.querySelector('#song-detail-rest').innerHTML = parts.rest;
      document.querySelector('#page-notice').innerHTML = pageNotice(v);
      document.querySelector('#lyrics-full')?.scrollTo({ top: lyricsScroll, behavior: 'instant' });
      const input = typing && document.querySelector(typing.id);
      if (input) { input.value = typing.value; input.focus(); input.setSelectionRange?.(typing.start, typing.end); }
      tickMedia();
      return;
    }
    stopSongPlayer();
  }
  root.innerHTML = renderView(v);
  if (focus) { document.querySelector('#main')?.focus({ preventScroll: true }); window.scrollTo(0, 0); }
}

function releasePlayback() {
  document.querySelectorAll('audio').forEach(player => player.pause());
  if (savedPlayUrl) URL.revokeObjectURL(savedPlayUrl);
  savedPlayUrl = null;
}

function cancelCapture() {
  operation++;
  audio.cancel();
  releasePlayback();
  busy = false;
}

function navigate(target) {
  if (page === 'drill' && target !== 'drill' && drillRunner) finishDrill('left');
  rangeToken++;
  if (!isPickerPage(target)) leaveOnboarding();
  cancelCapture();
  stopSongPlayer();
  error = '';
  page = target;
  if (target === 'song-detail') songUi = { ...defaultSongUi(), lyricsStyle, ...(reportBeforeConsent?.songId === selectedSongId ? { [reportBeforeConsent.key]: reportBeforeConsent.report } : {}) };
  if (target !== 'ai-consent') reportBeforeConsent = null;
  if (target === 'learn') learnColumnId = null;
  render(true);
  backTrap.sync();
  // The columns start the first time 알아두기 is opened: column 1 that day, the next one each day after.
  if (target === 'learn' && !state.settings.learnStartDay) persist({ ...state, settings: { ...state.settings, learnStartDay: localDay() } });
  if (target === 'song-detail') openSongDetail();
}

function stopSongPlayer() {
  dropSinging();
  // Leaving the song screen drops the karaoke recording (or the one being made) and stops its analysis and playback.
  discardKaraokeRecording();
  karaokeTake?.cancel?.();
  karaokeTake = null;
  stopKaraokePlayback();
  clearInterval(mediaTicker);
  mediaTicker = null;
  if (playerFor !== null) songPlayer.destroy();
  playerFor = pendingPaste = pinDraft = null;
}

/** Lets go of the microphone without asking for feedback (leaving the screen, switching the video). */
function dropSinging() {
  if (!singAlong) return;
  singAlong.stop();
  singAlong = singVideoId = null;
  songUi = { ...songUi, singing: false };
}

/** Sing-along stopped: the app finds the demanding spots and shows the report at once, in its own words.
 * With consent the AI then rephrases them (spot kinds and note names only; no recording, no lyrics, no times). */
async function finishSinging() {
  const song = selectedSong();
  if (!singAlong || !song) return;
  const media = readMedia(song);
  // Frames carry the video's time; the start difference is read now, so aligning during the take still counts.
  const frames = songFrames(singAlong.stop(), startOf(media, singVideoId));
  singAlong = singVideoId = null;
  const comfortableHighMidi = state.settings.voice?.comfortableHighMidi ?? null;
  const result = findSpots(frames, { comfortableHighMidi, sections: media.sections?.items ?? [], lines: songLyrics.get(song.id) ?? [] });
  singRequest++;
  if (result.status === 'short') { songUi = { ...songUi, singing: false, singReport: { status: 'short' } }; return render(); }
  const payload = spotsPayload(song, result, comfortableHighMidi);
  const words = Object.fromEntries(payload.items.map(item => [item.id, defaultSentence(item)]));
  songUi = { ...songUi, singing: false, panel: null, singReport: { status: 'spots', result, words, polish: 'idle', answers: {}, payload } };
  render();
  if (payload.items.length && hasCurrentConsent(state.settings)) await polishWords();
}

/** Asks the AI to rephrase the report; the answer is checked here again. Any failure keeps the app's own sentences. */
async function polishWords(key = 'singReport') {
  const song = selectedSong();
  const report = songUi[key];
  if (!song || !['spots', 'done'].includes(report?.status) || report.polish === 'busy' || !report.payload?.items.length) return;
  songUi = { ...songUi, [key]: { ...report, polish: 'busy' } };
  render();
  let words = null;
  try {
    const response = await api.request('/api/practice-feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report.payload) });
    const body = response.ok ? await response.json().catch(() => null) : null;
    if (Array.isArray(body?.words)) words = cleanSpotWords({ items: body.words }, report.payload);
  } catch { /* offline or refused: the app's own sentences stay */ }
  // Another take or another song meanwhile: this answer belongs to a report that is gone.
  const current = songUi[key];
  if (!onSongScreen(song.id) || current?.payload !== report.payload) return;
  songUi = { ...songUi, [key]: { ...current, polish: words ? 'done' : 'off', words: words ? Object.fromEntries(words.map(entry => [entry.id, entry.text])) : current.words } };
  render();
}

/** A karaoke recording picked from the phone: checked, decoded, analysed in a worker; the report shows its long high notes.
 * The samples stay in memory for "내 녹음 듣기" and are dropped when the song screen closes. Nothing is stored or sent. */
async function analyzeKaraokeFile(file) {
  const song = selectedSong();
  if (!file || !song || !onSongScreen(song.id)) return;
  dropKaraokeTake();
  const problem = fileProblem(file);
  if (problem) return showKaraoke({ status: 'problem', problem });
  const take = { samples: null, cancel: () => {} };
  karaokeTake = take;
  showKaraoke({ status: 'analyzing', progress: 0 });
  const decoded = await decodeToMono(file);
  if (karaokeTake !== take || !onSongScreen(song.id)) return;
  if (decoded.problem) { karaokeTake = null; return showKaraoke({ status: 'problem', problem: decoded.problem }); }
  return analyzeKaraokeTake(take, song, decoded.samples);
}

function showKaraoke(karaoke) {
  songUi = { ...songUi, karaoke };
  render();
}

/** Drops whatever karaoke take there is: a recording still being made, the analysis, the playback. */
function dropKaraokeTake() {
  discardKaraokeRecording();
  karaokeTake?.cancel?.();
  karaokeTake = null;
  stopKaraokePlayback();
}

/** A take's 16 kHz samples analysed in the worker, then the report (notice 'left': cut short by leaving the screen). */
async function analyzeKaraokeTake(take, song, samples, notice = null) {
  const comfortableHighMidi = state.settings.voice?.comfortableHighMidi ?? null;
  const run = runAnalysis(samples, { comfortableHighMidi }, {
    onProgress: progress => { if (karaokeTake === take && onSongScreen(song.id)) showKaraoke({ status: 'analyzing', progress, notice }); },
  });
  take.samples = samples;
  take.cancel = run.cancel;
  const result = await run.promise;
  if (karaokeTake !== take || !onSongScreen(song.id) || result.status === 'cancelled') return;
  if (result.status === 'unsupported' || result.status === 'error') { karaokeTake = null; return showKaraoke({ status: 'problem', problem: result.status }); }
  if (result.status === 'short') { karaokeTake = null; return showKaraoke({ status: 'short' }); }
  const payload = spotsPayload(song, result, comfortableHighMidi);
  const words = Object.fromEntries(payload.items.map(item => [item.id, defaultSentence(item)]));
  songUi = { ...songUi, panel: null, karaoke: { status: 'done', result, words, polish: 'idle', answers: {}, suggestionDone: false, payload, notice } };
  render();
  if (payload.items.length && hasCurrentConsent(state.settings)) await polishWords('karaoke');
}

const MICROPHONE_FAILURES = ['NotAllowedError', 'SecurityError', 'NotFoundError', 'NotReadableError', 'Error'];

/** "여기서 녹음하기": the video pauses and the microphone records until stopped, ten minutes, or the screen is left. */
async function startKaraokeRecording() {
  const song = selectedSong();
  if (!song || karaokeRecorder) return;
  dropSinging();
  dropKaraokeTake();
  releasePlayback();
  songPlayer.pause();
  const recorder = createKaraokeRecorder();
  karaokeRecorder = recorder;
  // 3·2·1 first, so the singer has a moment after the tap; leaving the screen meanwhile records nothing.
  const ready = await countdown(n => showKaraoke({ status: 'countdown', n }), { alive: () => karaokeRecorder === recorder && onSongScreen(song.id) });
  if (!ready) {
    if (karaokeRecorder === recorder) { karaokeRecorder = null; showKaraoke(null); }
    return;
  }
  showKaraoke({ status: 'recording', seconds: 0 });
  let failure = null;
  const started = await recorder.start(seconds => {
    if (karaokeRecorder !== recorder) return;
    // Ten minutes: it stopped by itself, and what it heard is analysed.
    if (!recorder.active) return finishKaraokeRecording();
    showKaraoke({ status: 'recording', seconds });
  }).catch(err => { failure = err; return false; });
  if (karaokeRecorder !== recorder || started) return;
  karaokeRecorder = null;
  recorder.stop();
  // A refused or missing microphone says why; anything else (no AudioWorklet, its module not loading) cannot record here.
  if (failure && MICROPHONE_FAILURES.includes(failure.name)) { showKaraoke(null); return toast(microphoneError(failure)); }
  showKaraoke({ status: 'problem', problem: 'unsupported' });
}

/** "녹음 멈추고 분석하기", ten minutes, or the screen left ('left'): the microphone goes and the sound is analysed. */
function finishKaraokeRecording(notice = null) {
  const recorder = karaokeRecorder;
  const song = selectedSong();
  if (!recorder) return;
  karaokeRecorder = null;
  const samples = recorder.stop();
  if (!song || !onSongScreen(song.id)) return;
  if (!samples) return showKaraoke({ status: 'short' });
  const take = { samples: null, cancel: () => {} };
  karaokeTake = take;
  showKaraoke({ status: 'analyzing', progress: 0, notice });
  return analyzeKaraokeTake(take, song, samples, notice).catch(() => showKaraoke({ status: 'problem', problem: 'error' }));
}

/** A recording still being made is thrown away (leaving the song screen or the page). */
function discardKaraokeRecording() {
  const recorder = karaokeRecorder;
  karaokeRecorder = null;
  recorder?.stop();
}

/** "내 녹음 듣기": eight seconds of the recording from three seconds before the spot (the first-line check: five
 * seconds from half a second before); the video pauses meanwhile. */
function playKaraokeAt(time, { lead = 3, seconds = 8 } = {}) {
  const samples = karaokeTake?.samples;
  if (!samples || !Number.isFinite(time)) return;
  stopKaraokePlayback();
  releasePlayback();
  songPlayer.pause();
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Context) return;
  const RATE = 16000;
  const from = Math.max(0, Math.floor((time - lead) * RATE));
  const to = Math.min(samples.length, from + seconds * RATE);
  if (to <= from) return;
  const context = new Context();
  const buffer = context.createBuffer(1, to - from, RATE);
  buffer.copyToChannel(samples.subarray(from, to), 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.onended = () => { if (karaokePlayback?.source === source) stopKaraokePlayback(); };
  karaokePlayback = { context, source };
  context.resume().catch(() => {});
  source.start();
}

function stopKaraokePlayback() {
  const playing = karaokePlayback;
  karaokePlayback = null;
  if (!playing) return;
  try { playing.source.stop(); } catch { /* already ended */ }
  playing.context.close().catch(() => {});
}

const selectedSong = () => state.songs.find(s => s.id === selectedSongId);
const onSongScreen = songId => page === 'song-detail' && selectedSongId === songId;

/** Saves a change to one song's media; the song may have been deleted meanwhile, then nothing happens. */
async function saveMedia(songId, change) {
  const song = state.songs.find(s => s.id === songId);
  if (!song) return false;
  const media = change(readMedia(song));
  try { validateMedia(media); } catch { toast('영상 정보를 저장하지 못했어요. 다시 시도해 주세요.'); render(); return false; }
  const saved = await persist({ ...state, songs: state.songs.map(s => s.id === songId ? { ...s, media } : s) });
  render();
  return saved;
}

function showCurrentVideo() {
  const song = selectedSong();
  if (song && playerFor === song.id) songPlayer.show(document.querySelector('#song-player-slot'), currentVideoId(song, songUi.side));
}

async function openSongDetail() {
  const song = selectedSong();
  if (!song) return;
  const media = readMedia(song);
  const fresh = expireMedia(media, new Date());
  if (fresh !== media) await saveMedia(song.id, () => fresh);
  if (!onSongScreen(song.id)) return;
  playerFor = song.id;
  showCurrentVideo();
  mediaTicker = setInterval(tickMedia, 300);
  if (!hasCurrentConsent(state.settings)) return;
  // The karaoke video needs no length, so it is searched at once; the original waits for the sections and lyrics,
  // because its audio track is matched by the song's length.
  if (mediaNeeds(readMedia(song)).karaoke) loadVideos(song.id, 'karaoke');
  const waitingOriginal = mediaNeeds(readMedia(song)).mv && !currentVideoId(song, 'mv');
  if (waitingOriginal) songUi = { ...songUi, videos: { ...songUi.videos, mv: 'loading' } };
  const stored = readMedia(selectedSong()).sections;
  if (stored === null || (!stored.none && !songLyrics.has(song.id))) await loadSections();
  else if (waitingOriginal) render();
  if (onSongScreen(song.id)) loadOriginal(song.id);
}

/** Searches the original side once the sections lookup has answered; after a temporary failure it waits for a retry. */
function loadOriginal(songId) {
  const song = state.songs.find(s => s.id === songId);
  if (!song || !hasCurrentConsent(state.settings)) return;
  const media = readMedia(song);
  if (!mediaNeeds(media).mv) return;
  if (canSearchOriginal(media)) return loadVideos(songId, 'mv');
  // While lyric timing is busy the original is found by title alone and kept as provisional (searched again with the length later).
  if (!currentVideoId(song, 'mv')) return loadVideos(songId, 'mv', { provisional: true });
}

async function loadVideos(songId, side, { provisional = false } = {}) {
  const song = state.songs.find(s => s.id === songId);
  const key = `${songId}:${side}`;
  if (!song || !hasCurrentConsent(state.settings) || lookupsInFlight.has(key)) return;
  lookupsInFlight.add(key);
  try { await searchVideos(song, side, provisional); } finally { lookupsInFlight.delete(key); }
}

async function searchVideos(song, side, provisional) {
  const songId = song.id;
  const query = { title: song.title, artist: song.artist };
  const mark = status => { if (onSongScreen(songId)) songUi = { ...songUi, videos: { ...songUi.videos, [side]: status } }; };
  mark('loading');
  render();
  let status = 0;
  let body = null;
  try {
    // The song's length lets the server tell this song's audio track from other versions.
    const duration = side === 'mv' ? readMedia(song).sections?.duration : undefined;
    const response = await api.request(`/api/song-videos?${new URLSearchParams({ side, ...query, ...(Number.isFinite(duration) ? { duration: String(duration) } : {}) })}`);
    status = response.status;
    body = await response.json().catch(() => null);
  } catch { status = 0; }
  // A late answer for a renamed, deleted or other song is dropped; a failed search is not stored, so the next visit tries again.
  if (!sameSongQuery(state.songs.find(s => s.id === songId), query)) return;
  const candidates = status === 200 && Array.isArray(body?.candidates) ? body.candidates : null;
  let found = false;
  // The original side upgrades an old MV only with something found; it never turns a playing video into "none".
  // A pick made without the song's length is provisional (searched again once the length is known).
  const apply = (media, now) => provisional ? withProvisionalOriginal(media, candidates, now) : side === 'mv' ? upgradeOriginal(media, candidates, now) : withCandidates(media, side, candidates, now);
  if (candidates) {
    try { validateMedia(apply(readMedia(song), new Date())); found = true; } catch { found = false; }
  }
  mark(found ? 'idle' : status === 429 ? 'quota' : status === 503 && body?.error === 'not-configured' ? 'not-configured' : 'failed');
  if (!found) return render();
  // Something the user chose meanwhile (a pasted link) is never overwritten by a late answer.
  if (!mediaNeeds(readMedia(state.songs.find(s => s.id === songId)))[side]) return render();
  await saveMedia(songId, media => apply(media, new Date()));
  if (onSongScreen(songId) && songUi.side === side) showCurrentVideo();
}

/** Sections (stored on the song when missing) and lyric lines (kept in memory only) from one lookup. */
async function loadSections() {
  const song = selectedSong();
  if (!song || lookupsInFlight.has(`${song.id}:sections`)) return;
  lookupsInFlight.add(`${song.id}:sections`);
  try { await lookupSections(song); } finally { lookupsInFlight.delete(`${song.id}:sections`); }
}

async function lookupSections(song) {
  const query = { title: song.title, artist: song.artist };
  // Lyrics the person picked by hand are asked for by their number; the song's name alone may not find them.
  const lyricsId = readMedia(song).sections?.lyricsId;
  const needsSections = readMedia(song).sections === null;
  songUi = { ...songUi, sections: needsSections ? 'loading' : songUi.sections, lyrics: 'loading' };
  render();
  let status = 0;
  let body = null;
  try {
    const response = await api.request(`/api/song-sections?${new URLSearchParams(lyricsId ? { ...query, lyricsId: String(lyricsId) } : query)}`);
    status = response.status;
    if (status === 200) body = await response.json();
  } catch { status = 0; }
  // A late answer for a renamed, deleted or other song is dropped.
  if (!sameSongQuery(state.songs.find(s => s.id === song.id), query)) return;
  let found = false;
  if (status === 200) {
    try { validateMedia(withSections(readMedia(song), body, new Date())); found = true; } catch { found = false; }
  }
  if (found) {
    const lines = (Array.isArray(body.lines) ? body.lines : []).filter(line => Number.isFinite(line?.t) && typeof line.text === 'string');
    if (lines.length) songLyrics.set(song.id, lines);
  }
  if (onSongScreen(song.id)) {
    const failed = !found && status !== 404;
    songUi = { ...songUi, sections: needsSections && failed ? 'busy' : 'idle', lyrics: found && songLyrics.has(song.id) ? 'idle' : failed ? 'busy' : 'none' };
  }
  if (found && needsSections) return saveMedia(song.id, media => withSections(media, body, new Date()));
  if (status === 404 && needsSections) return saveMedia(song.id, media => withNoTiming(media, new Date()));
  render();
}

function tickMedia() {
  const song = selectedSong();
  if (!song || page !== 'song-detail') return;
  const media = readMedia(song);
  const videoId = currentVideoId(song, songUi.side);
  const t = songPlayer.currentTime();
  if (t === null || !videoId || songPlayer.currentVideoId() !== videoId) return;
  const songTime = t - startOf(media, videoId);
  const sections = media.sections;
  if (sections?.items?.length) {
    const x = String(Math.min(1000, Math.max(0, songTime / sections.duration * 1000)));
    const head = document.querySelector('#media-head');
    head?.setAttribute('x1', x);
    head?.setAttribute('x2', x);
    const index = currentSectionIndex(sections.items, songTime);
    document.querySelectorAll('.media-chip').forEach(chip => chip.classList.toggle('now', Number(chip.dataset.id) === index));
  }
  document.querySelectorAll('.media-pin-list li[data-t]').forEach(li => li.classList.toggle('now', Math.abs(Number(li.dataset.t) - t) < 4));
  showLyric(song.id, media, songTime);
}

/** Puts the current lyric line in the subtitle and the full list; text and classes only, never a redraw. */
function showLyric(songId, media, songTime) {
  const lines = songLyrics.get(songId);
  if (!lines?.length) return;
  const index = lyricIndex(lines, songTime);
  const cur = document.querySelector('#lyric-cur');
  // Before the first line the hint stays; a fresh redraw (no marker) is filled again on the next tick.
  if (cur && cur.dataset.line !== String(index) && !(index === -1 && cur.dataset.line === undefined)) {
    const next = lines.findIndex((line, i) => i > index && line.text);
    const items = media.sections?.items ?? [];
    document.querySelector('#lyric-section').textContent = items[currentSectionIndex(items, songTime)]?.label ?? '';
    cur.textContent = index >= 0 && lines[index].text ? lines[index].text : '♪';
    document.querySelector('#lyric-next').textContent = next >= 0 ? lines[next].text : '';
    cur.dataset.line = String(index);
  }
  const full = document.querySelector('#lyrics-full');
  if (full && full.dataset.line !== String(index)) {
    full.querySelectorAll('.lyric-line').forEach(button => { const n = Number(button.dataset.id); button.classList.toggle('now', n === index); button.classList.toggle('past', n < index); });
    full.dataset.line = String(index);
    const now = full.querySelector('.lyric-line.now');
    // The list follows the song unless the user scrolled it in the last 3 seconds.
    if (now && !full.hidden && Date.now() - lyricsScrollAt > 3000) full.scrollTop = now.offsetTop - full.clientHeight / 2 + now.clientHeight / 2;
  }
}

function handlePlayerState(code, videoId) {
  // A pasted link is kept only once the player has it ready (cued) or playing.
  if (pendingPaste && pendingPaste.videoId === videoId && (code === 5 || code === 1)) {
    const { songId, side } = pendingPaste;
    pendingPaste = null;
    if (onSongScreen(songId)) songUi = { ...songUi, panel: null, pasteError: '', playerError: null };
    saveMedia(songId, media => withPasted(media, side, videoId, new Date()));
  }
}

const GONE_OR_BLOCKED = [100, 101, 150];

async function handlePlayerError(code, videoId) {
  if (pendingPaste && pendingPaste.videoId === videoId) {
    const { previous } = pendingPaste;
    pendingPaste = null;
    songUi = { ...songUi, playerError: { code, videoId } };
    render();
    songPlayer.show(document.querySelector('#song-player-slot'), previous);
    return;
  }
  // An error about a video no longer on screen (left behind while switching) changes nothing.
  if (videoId !== songPlayer.currentVideoId()) return;
  const song = selectedSong();
  const side = songUi.side;
  const entry = song && readMedia(song)[side];
  if (GONE_OR_BLOCKED.includes(code) && entry && !entry.none && entry.videoId === videoId) {
    // A found candidate that will not play gives way to the next one; a saved pasted link is cleared and explained.
    if (entry.source === 'pasted') songUi = { ...songUi, playerError: { code, videoId } };
    await saveMedia(song.id, media => dropCandidate(media, side, videoId, new Date()));
    return showCurrentVideo();
  }
  songUi = { ...songUi, playerError: { code, videoId } };
  render();
}

function pasteLink(form) {
  const song = selectedSong();
  if (!song || playerFor !== song.id) return;
  const raw = String(new FormData(form).get('link') ?? '');
  const videoId = parseYoutubeLink(raw);
  if (!videoId) {
    songUi = { ...songUi, pasteError: '유튜브 영상 링크를 붙여 넣어 주세요' };
    render();
    const input = document.querySelector('#media-link');
    if (input) { input.value = raw; input.focus(); }
    return;
  }
  if (videoId === currentVideoId(song, songUi.side)) {
    songUi = { ...songUi, panel: null, pasteError: '' };
    render();
    return toast('지금 보고 있는 영상이에요.');
  }
  dropSinging();
  pendingPaste = { songId: song.id, side: songUi.side, videoId, previous: currentVideoId(song, songUi.side) };
  songUi = { ...songUi, pasteError: '', playerError: null };
  render();
  songPlayer.show(document.querySelector('#song-player-slot'), videoId);
}

async function savePin(form) {
  const song = selectedSong();
  if (!song || !pinDraft) return;
  const text = String(new FormData(form).get('text') ?? '');
  let next;
  try { next = addPin(readMedia(song), { ...pinDraft, text }, crypto.randomUUID()); }
  catch (err) {
    songUi = { ...songUi, pinError: err.message };
    render();
    const input = document.querySelector('#media-pin-form input');
    if (input) { input.value = text; input.focus(); }
    return;
  }
  pinDraft = null;
  songUi = { ...songUi, panel: null, pinError: '' };
  await saveMedia(song.id, () => next);
}

// Finding the lyrics by hand (src/song-media-views.js): the person's words, records to pick, the picked number kept.
let lyricsSearchToken = 0;

async function searchLyricsBy(form) {
  const song = selectedSong();
  if (!song || !onSongScreen(song.id) || songUi.panel !== 'lyrics' || !hasCurrentConsent(state.settings)) return;
  const q = String(new FormData(form).get('q') ?? '').trim().slice(0, 120);
  if (!q) return document.querySelector('#lyrics-q')?.focus();
  const token = ++lyricsSearchToken;
  songUi = { ...songUi, lyricsSearch: { status: 'loading', query: q, candidates: [] } };
  render();
  let candidates = null;
  try {
    const response = await api.request(`/api/lyrics-search?${new URLSearchParams({ q })}`);
    if (response.ok) candidates = readLyricsCandidates(await response.json());
  } catch { candidates = null; }
  if (token !== lyricsSearchToken || !onSongScreen(song.id) || songUi.panel !== 'lyrics') return;
  songUi = { ...songUi, lyricsSearch: { status: candidates ? 'done' : 'busy', query: q, candidates: candidates ?? [] } };
  render();
}

/** The picked record's sections and lines; the number is saved with the sections, the lines stay in memory only. */
async function pickLyrics(index) {
  const song = selectedSong();
  const search = songUi.lyricsSearch;
  const candidate = search?.candidates?.[Number(index)];
  if (!song || !candidate || ['loading', 'picking'].includes(search.status) || !hasCurrentConsent(state.settings)) return;
  const token = ++lyricsSearchToken;
  const query = { title: song.title, artist: song.artist };
  songUi = { ...songUi, lyricsSearch: { ...search, status: 'picking' } };
  render();
  let body = null;
  try {
    const response = await api.request(`/api/song-sections?${new URLSearchParams({ ...query, lyricsId: String(candidate.id) })}`);
    if (response.status === 200) body = await response.json();
  } catch { body = null; }
  if (token !== lyricsSearchToken || !sameSongQuery(state.songs.find(s => s.id === song.id), query)) return;
  let usable = false;
  try { validateMedia(withSections(readMedia(song), body, new Date(), candidate.id)); usable = true; } catch { usable = false; }
  const lines = usable && Array.isArray(body.lines) ? body.lines.filter(line => Number.isFinite(line?.t) && typeof line.text === 'string') : [];
  if (!lines.length) {
    if (onSongScreen(song.id) && songUi.panel === 'lyrics') { songUi = { ...songUi, lyricsSearch: { ...search, status: 'pick-failed' } }; render(); }
    return;
  }
  songLyrics.set(song.id, lines);
  if (onSongScreen(song.id)) songUi = { ...songUi, panel: null, lyricsSearch: null, sections: 'idle', lyrics: 'idle' };
  await saveMedia(song.id, media => withSections(media, body, new Date(), candidate.id));
  // With a length known now, the original side can look for the audio track.
  if (onSongScreen(song.id)) loadOriginal(song.id);
}

async function handleMedia(action, id) {
  const song = selectedSong();
  if (!song || page !== 'song-detail') return;
  const media = readMedia(song);
  const videoId = currentVideoId(song, songUi.side);
  if (action === 'media-side') {
    if (!['mv', 'karaoke'].includes(id) || id === songUi.side) return;
    pendingPaste = null;
    dropSinging();
    songUi = { ...songUi, side: id, panel: null, pasteError: '', pinError: '', playerError: null };
    render();
    return showCurrentVideo();
  }
  if (action === 'media-consent') { consentReturn = 'song-detail'; return navigate('ai-consent'); }
  // Measuring and the report stay on the phone, so singing along needs no consent; only polishing the words does.
  if (action === 'media-sing-open') {
    songUi = { ...songUi, panel: 'sing', pasteError: '', pinError: '', singReport: songUi.singReport?.status === 'spots' ? songUi.singReport : null };
    return render();
  }
  if (action === 'media-sing-stop') return finishSinging();
  if (action === 'media-spot') {
    // Three seconds before the spot, on whichever video is shown (song time to that video's time).
    const t = Number(id);
    if (videoId && songPlayer.currentTime() === null) return toast('영상이 준비되면 다시 눌러 주세요.');
    if (Number.isFinite(t) && videoId) songPlayer.seekTo(toVideoTime(media, videoId, Math.max(0, t - 3)));
    return;
  }
  if (action === 'media-ask-yes' || action === 'media-ask-no') {
    const report = songUi.singReport;
    if (report?.status !== 'spots' || !report.result.spots.some(spot => spot.id === id)) return;
    songUi = { ...songUi, singReport: { ...report, answers: { ...report.answers, [id]: action === 'media-ask-yes' ? 'yes' : 'no' } } };
    return render();
  }
  if (action === 'media-polish') {
    if (!hasCurrentConsent(state.settings)) {
      // The report waits through the consent screen and comes back with the song.
      const key = id === 'karaoke' ? 'karaoke' : 'singReport';
      reportBeforeConsent = { songId: song.id, key, report: songUi[key] };
      consentReturn = 'song-detail';
      return navigate('ai-consent');
    }
    return polishWords(id === 'karaoke' ? 'karaoke' : 'singReport');
  }
  // Karaoke recording mode: the recording is analysed on the phone, kept in memory only while this song is open.
  if (action === 'media-karaoke-open') { songUi = { ...songUi, panel: 'karaoke', pasteError: '', pinError: '' }; return render(); }
  if (action === 'media-karaoke-close') { songUi = { ...songUi, panel: null }; return render(); }
  if (action === 'media-karaoke-file') return document.querySelector('#karaoke-file')?.click();
  if (action === 'media-karaoke-record') return startKaraokeRecording();
  if (action === 'media-karaoke-record-stop') return finishKaraokeRecording();
  if (action === 'media-karaoke-play') return playKaraokeAt(Number(id));
  // The picture: six seconds of the recording from just before the tapped time.
  if (action === 'media-karaoke-graph') return playKaraokeAt(karaokeGraphTime(Number(id), songUi.karaoke?.result?.seconds), { lead: 0.5, seconds: 6 });
  // The first-line check: "맞아요" ties the take's first voice to the song's first lyric line (a number, not the words).
  if (['media-karaoke-first-play', 'media-karaoke-first-yes', 'media-karaoke-first-no'].includes(action)) {
    const report = songUi.karaoke;
    const first = firstLyricLine(songLyrics.get(song.id));
    const voice = report?.result?.firstVoice;
    if (report?.status !== 'done' || !Number.isFinite(voice)) return;
    if (action === 'media-karaoke-first-play') return playKaraokeAt(voice, { lead: 0.5, seconds: 5 });
    if (action === 'media-karaoke-first-yes' && !first) return;
    songUi = { ...songUi, karaoke: action === 'media-karaoke-first-yes' ? { ...report, firstLine: 'yes', lineOffset: voice - first.t } : { ...report, firstLine: 'no' } };
    return render();
  }
  if (action === 'media-karaoke-high-yes' || action === 'media-karaoke-high-no') {
    const report = songUi.karaoke;
    if (report?.status !== 'done') return;
    if (action === 'media-karaoke-high-yes') {
      const suggestion = report.result.suggestion;
      if (!Number.isInteger(suggestion) || !state.settings.voice) return;
      const voice = { ...state.settings.voice, comfortableHighMidi: suggestion, method: 'manual', updatedAt: new Date().toISOString() };
      if (!(await persist({ ...state, settings: { ...state.settings, voice } }))) return;
      toast('편한 최고음을 바꿨어요.');
    }
    songUi = { ...songUi, karaoke: { ...songUi.karaoke, suggestionDone: true } };
    return render();
  }
  if (action === 'media-sing-start') {
    if (!videoId || singAlong || songUi.singCount) return;
    if (karaokeRecorder) return toast('노래방 녹음을 먼저 멈춰 주세요.');
    if (songPlayer.currentTime() === null) return toast('영상이 준비되면 다시 눌러 주세요.');
    const count = ++singCountToken;
    const songId = song.id;
    const ready = await countdown(n => { songUi = { ...songUi, singCount: n }; render(); }, { alive: () => count === singCountToken && onSongScreen(songId) && songPlayer.currentVideoId() === videoId });
    if (count === singCountToken) songUi = { ...songUi, singCount: null };
    if (!ready || singAlong) { if (onSongScreen(songId)) render(); return; }
    const singer = createSingAlong();
    singAlong = singer;
    singVideoId = videoId;
    singRequest++;
    songUi = { ...songUi, singing: true, singReport: null };
    render();
    // Only while this video is playing; a paused or switched video measures nothing.
    const videoTime = () => {
      const t = songPlayer.currentTime();
      return t !== null && songPlayer.playbackState() === 1 && songPlayer.currentVideoId() === videoId ? t : null;
    };
    let failure = null;
    const started = await singer.start(videoTime).catch(err => { failure = err; return false; });
    if (singAlong !== singer) return;
    if (!started) { dropSinging(); render(); return toast(microphoneError(failure)); }
    if (songPlayer.playbackState() !== 1) songPlayer.seekTo(songPlayer.currentTime() ?? 0);
    return;
  }
  if (action === 'media-change') {
    songUi = { ...songUi, panel: 'change', pasteError: '' };
    render();
    return document.querySelector('#media-link')?.focus();
  }
  if (action === 'media-panel-close' || action === 'media-pin-cancel') {
    pinDraft = null;
    lyricsSearchToken++;
    songUi = { ...songUi, panel: null, pasteError: '', pinError: '', lyricsSearch: null };
    return render();
  }
  if (action === 'media-lyrics-search') {
    if (!hasCurrentConsent(state.settings)) return;
    lyricsSearchToken++;
    songUi = { ...songUi, panel: 'lyrics', pasteError: '', pinError: '', lyricsSearch: { status: 'idle', query: lyricsSearchQuery(song), candidates: [] } };
    render();
    return document.querySelector('#lyrics-q')?.focus();
  }
  if (action === 'media-lyrics-pick') return pickLyrics(id);
  if (action === 'media-sections-retry') { await loadSections(); return onSongScreen(song.id) ? loadOriginal(song.id) : undefined; }
  if (action === 'media-align') {
    const t = songPlayer.currentTime();
    if (!canSetStart({ videoId, shownId: songPlayer.currentVideoId(), time: t, playerState: songPlayer.playbackState() })) return toast('영상을 먼저 틀어 주세요.');
    return saveMedia(song.id, current => setStart(current, videoId, t));
  }
  if (['media-section', 'media-seek', 'media-pin-go', 'media-lyric', 'media-spot'].includes(action) && videoId && songPlayer.currentTime() === null) return toast('영상이 준비되면 다시 눌러 주세요.');
  if (action === 'media-section') {
    const item = media.sections?.items?.[Number(id)];
    if (item && videoId) songPlayer.seekTo(toVideoTime(media, videoId, item.t));
    return;
  }
  if (action === 'media-seek') {
    const fraction = Number(id);
    if (!videoId || !media.sections?.duration || !Number.isFinite(fraction)) return;
    return songPlayer.seekTo(toVideoTime(media, videoId, Math.min(1, Math.max(0, fraction)) * media.sections.duration));
  }
  if (action === 'media-pin-open') {
    if (!videoId) return;
    pinDraft = { videoId, t: songPlayer.currentTime() ?? 0 };
    songUi = { ...songUi, panel: 'pin', pinError: '' };
    render();
    return document.querySelector('#media-pin-form input')?.focus();
  }
  if (action === 'media-pin-go') {
    const pin = media.pins.find(p => p.id === id);
    if (pin && videoId) songPlayer.seekTo(pinVideoTime(media, pin, videoId));
    return;
  }
  if (action === 'media-pin-delete') return saveMedia(song.id, current => removePin(current, id));
  if (action === 'media-lyrics-style') {
    if (!['karaoke', 'full'].includes(id)) return;
    lyricsStyle = id;
    songUi = { ...songUi, lyricsStyle: id };
    render();
    return tickMedia();
  }
  if (action === 'media-lyric') {
    const t = songLyrics.get(song.id)?.[Number(id)]?.t;
    if (Number.isFinite(t) && videoId) songPlayer.seekTo(toVideoTime(media, videoId, Math.max(0, t - 0.3)));
    return;
  }
  if (action === 'media-next') {
    dropSinging();
    songUi = { ...songUi, panel: null, playerError: null };
    await saveMedia(song.id, current => nextCandidate(current, songUi.side));
    return showCurrentVideo();
  }
}

function leaveOnboarding() {
  onboardingEpoch++;
  clearTimeout(searchTimer);
  lookupQueue = [];
}

function beginOnboarding(target) {
  onboarding = startOnboarding(state);
  leaveOnboarding();
  navigate(target);
}

// Partial updates keep focus in the search box while answers arrive.
function refreshPicks() {
  if (!['voice-pick', 'song-pick'].includes(page) || !onboarding) return;
  const picks = document.querySelector('#voice-picks');
  const actions = document.querySelector('#voice-actions');
  if (picks) picks.innerHTML = voicePicksHtml(onboarding);
  if (actions) actions.innerHTML = pickActionsHtml(onboarding);
  const title = document.querySelector('.voice-picked-title');
  if (title) title.textContent = '고른 곡 ' + onboarding.picks.length;
}

function refreshResults() {
  const box = document.querySelector('#voice-results');
  if (box && onboarding) box.innerHTML = searchResultsHtml(onboarding);
}

const setSearch = change => { onboarding = { ...onboarding, search: { ...onboarding.search, ...change } }; };

function scheduleSearch(query) {
  if (!onboarding) return;
  onboarding = { ...onboarding, query };
  clearTimeout(searchTimer);
  if (!query.trim()) { searchToken++; onboarding = { ...onboarding, search: emptySearch() }; refreshResults(); return; }
  searchTimer = setTimeout(() => runSearch({ term: query.trim() }), 400);
}

const SEARCH_FAILED = '곡 검색이 안 돼요. 잠시 후 다시 찾거나 아래에서 직접 적어 주세요.';

/** One search request. append adds the next page to the rows already shown. */
async function runSearch({ term, mode = 'search', page = 1, append = false, artistTitle = null, retried = false }) {
  if (!onboarding || !hasCurrentConsent(state.settings)) return;
  const token = ++searchToken;
  const epoch = onboardingEpoch;
  if (append) setSearch({ loadingMore: true });
  else onboarding = { ...onboarding, search: { ...emptySearch(), status: 'loading', term, mode, artistTitle } };
  refreshResults();
  // Past a few seconds the panel says it is taking long, so a slow answer never looks like no answer.
  const slow = setTimeout(() => {
    if (token === searchToken && epoch === onboardingEpoch && onboarding?.search.status === 'loading') { setSearch({ status: 'slow' }); refreshResults(); }
  }, SEARCH_SLOW_MS);
  let body = null;
  try {
    const response = await api.request(`/api/song-search?q=${encodeURIComponent(term)}&scope=${onboarding.scope}&mode=${mode}&page=${page}`);
    if (response.ok) body = await response.json();
  } catch { /* network failure: body stays null */ }
  clearTimeout(slow);
  if (token !== searchToken || epoch !== onboardingEpoch || !onboarding) return;
  // The server dropped this request for a newer one. If this is still the latest search (another tab or device
  // was the newer one), ask once more; a second drop shows the error so the panel never waits forever.
  if (body?.stale) {
    if (!retried) return runSearch({ term, mode, page, append, artistTitle, retried: true });
    body = null;
  }
  if (!body || !Array.isArray(body.results)) {
    if (append) { setSearch({ loadingMore: false }); toast(SEARCH_FAILED); }
    else setSearch({ status: 'error' });
    refreshResults();
    return;
  }
  const previous = onboarding.search;
  onboarding = { ...onboarding, search: {
    ...previous, status: 'done', loadingMore: false, page, mode, hasMore: Boolean(body.hasMore), source: body.source,
    results: append ? [...previous.results, ...body.results] : body.results,
    retriedWith: append ? previous.retriedWith : body.retriedWith ?? null,
    artist: append ? previous.artist : body.artist ?? null,
    shown: append ? previous.shown + 20 : 20,
  } };
  refreshResults();
}

// The term a follow-up request should use: an artist list keeps its own term, a search uses the term that found rows.
const followUpTerm = search => search.mode === 'artist' ? search.term : search.retriedWith ?? search.term;

function addOnboardingPick(song) {
  if (!onboarding || !song) return;
  const { onboarding: next, key } = addPick(onboarding, song);
  if (!key) return toast('이미 고른 곡이거나 20곡을 다 채웠어요.');
  onboarding = next;
  lookupQueue.push({ key, epoch: onboardingEpoch });
  pumpLookups();
  refreshPicks();
}

function pumpLookups() {
  while (lookupActive < LOOKUP_CONCURRENCY && lookupQueue.length) {
    const job = lookupQueue.shift();
    if (job.epoch !== onboardingEpoch) continue;
    lookupActive++;
    runLookup(job).finally(() => { lookupActive--; pumpLookups(); advanceWhenReady(); });
  }
}

async function runLookup(job) {
  const pick = onboarding?.picks.find(p => p.key === job.key);
  if (!pick) return;
  const slow = setTimeout(() => { if (job.epoch === onboardingEpoch && onboarding) { onboarding = markSlow(onboarding, job.key); refreshPicks(); } }, LOOKUP_SLOW_MS);
  try { await lookup(job, pick); } finally { clearTimeout(slow); }
}

async function lookup(job, pick) {
  // A song already saved with a checked top note needs no new AI call.
  const known = state.songs.find(song => sameSong(song, pick) && song.rangeQuote);
  let result = 'error';
  if (known) result = { highestMidi: known.highestMidi, falsettoHighestMidi: known.falsettoHighestMidi, lowestMidi: known.lowestMidi, sourceUrl: known.rangeSourceUrl, sourceQuote: known.rangeQuote, vocal: known.vocal };
  else {
    try {
      const response = await api.request('/api/song-range', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: pick.title, artist: pick.artist }) });
      if (response.status === 503) {
        if (!aiOffToastShown) { aiOffToastShown = true; toast('아직 AI가 설정되지 않았어요. 직접 입력을 써 주세요.'); }
      } else if (response.ok) result = (await response.json()).range ?? null;
    } catch { /* network failure leaves 'error' */ }
  }
  if (job.epoch !== onboardingEpoch || !onboarding) return;
  onboarding = applyLookup(onboarding, job.key, result);
  refreshPicks();
}

function advanceWhenReady() {
  if (!onboarding?.waiting || onboarding.picks.some(p => p.status === 'looking')) return;
  if (onboarding.kind === 'songs' && page === 'song-pick') return savePicked();
  if (onboarding.kind !== 'songs' && page === 'voice-pick') {
    onboarding = { ...onboarding, waiting: false };
    navigate('voice-result');
  }
}

function beginPicker(playlistId) {
  onboarding = startPicker(state, playlistId);
  leaveOnboarding();
  navigate('song-pick');
}

function openManualSongForm(playlistId) {
  songDraft = { status: 'want', keyOffset: 0, lowestMidi: null, highestMidi: null, playlistIds: state.playlists.some(p => p.id === playlistId) ? [playlistId] : [] };
  songError = '';
  onboarding = null;
  navigate('song-form');
}

async function savePicked() {
  let next;
  try { next = commitPicks(state, onboarding, new Date()); }
  catch (err) { onboarding = { ...onboarding, waiting: false }; refreshPicks(); return toast(err.message); }
  const { playlistId } = onboarding;
  const count = onboarding.picks.length;
  busy = 'saving'; render();
  const saved = await persist(next);
  busy = false;
  if (!saved) return render();
  onboarding = null;
  selectedPlaylistId = playlistId && state.playlists.some(p => p.id === playlistId) ? playlistId : null;
  navigate(selectedPlaylistId ? 'playlist' : 'all-songs');
  toast(`${count}곡을 담았어요.`);
}

async function saveVoice(next, message) {
  busy = 'saving'; render();
  const saved = await persist(next);
  busy = false;
  if (!saved) return render();
  onboarding = null;
  navigate('songs');
  toast(message);
}

async function persist(next = state) {
  state = next;
  if (demo) return true;
  if (!initialized || !store) {
    storageError = '기록 저장소를 열지 못했어요. 브라우저의 사이트 저장 공간을 허용하고 새로고침해 주세요. 체험 모드는 사용할 수 있어요.';
    render();
    return false;
  }
  try {
    await store.saveState(next);
    storageError = '';
    return true;
  } catch {
    storageError = '기기에 저장하지 못했어요. 화면의 기록은 유지하고 있어요. 저장 공간을 확인한 뒤 다시 저장해 주세요.';
    render();
    return false;
  }
}

async function initialize() {
  wakeServer();
  try {
    store = await openStore();
    const loadedState = await store.getState();
    // A user can enter the in-memory demo before IndexedDB finishes opening.
    // Restore loaded records after the demo instead of replacing its sandbox.
    if (demo) { liveState = loadedState; liveStorageError = ''; }
    else { state = loadedState; storageError = ''; }
    initialized = true;
    if (!demo) { const retired = retireDraft(state); if (retired !== state) await persist(retired); }
    // The days the app was opened (the last 60) decide when to ask for feedback.
    const today = localDay();
    const days = state.settings.openDays ?? [];
    if (!demo && !days.includes(today)) await persist({ ...state, settings: { ...state.settings, openDays: [...days, today].slice(-60) } });
  } catch {
    const message = '기록 저장소를 열지 못했어요. 브라우저의 사이트 저장 공간을 허용하고 새로고침해 주세요. 체험 모드는 사용할 수 있어요.';
    if (demo) liveStorageError = message;
    else storageError = message;
  }
  const app = inAppBrowser(navigator.userAgent);
  if (app) {
    // Stop before the invite code leaves the address: the default browser needs the whole link.
    outsideUrl = externalUrl(app, location.href);
    page = 'open-outside';
    render();
    return;
  }
  await checkInvite();
  render();
  backTrap.sync();
}

/** "그냥 여기서 쓸게요": carry on in the app's own browser. */
async function stayInside() {
  outsideUrl = null;
  page = 'home';
  await checkInvite();
  render(true);
  backTrap.sync();
}

/** The invite link's code is kept on this phone; a friend with a code never waits for the server here. */
async function checkInvite() {
  const linked = inviteFromHash(location.hash);
  if (linked) {
    api.invite.set(linked);
    history.replaceState(null, '', location.pathname + location.search);
  }
  if (api.invite.get()) {
    // The survey link arrives with the config; home is drawn again to show it.
    loadConfig().then(() => { if (page === 'home') render(); });
    // Counts today's visit; a code the server no longer takes brings the invite screen back (onInvite).
    api.request('/api/hello').catch(() => {});
    return;
  }
  const config = await loadConfig();
  if (config.inviteRequired && !demo) page = 'invite';
}

async function loadConfig() {
  try {
    const response = await api.request('/api/config');
    const body = response.ok ? await response.json() : null;
    if (body) appConfig = { inviteRequired: body.inviteRequired === true, feedbackUrl: typeof body.feedbackUrl === 'string' ? body.feedbackUrl : null };
  } catch { /* the server is out of reach: keep what we know */ }
  return appConfig;
}

function inviteRefused() {
  if (page === 'invite') return;
  inviteError = '';
  navigate('invite');
}

async function submitInvite(form) {
  if (busy) return;
  const code = inviteFromInput(new FormData(form).get('code'));
  const wrong = '초대 코드가 맞지 않아요. 다시 확인해 주세요.';
  if (!code) { inviteError = wrong; return render(); }
  api.invite.set(code);
  busy = 'invite';
  inviteError = '';
  render();
  const response = await api.request('/api/hello').catch(() => null);
  busy = false;
  if (response?.ok) { inviteError = ''; return navigate('home'); }
  if (response?.status === 401) inviteError = wrong;
  else { api.invite.clear(); inviteError = '잠시 후 다시 시도해 주세요.'; }
  page = 'invite';
  render();
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// How long a judged round stays on screen before the next one.
const ROUND_PAUSE_MS = 1800;

/** "잘못 눌렀어요": today's pain is taken back, so practice opens again. */
async function undoPainToday() {
  if (drillRunner) return;
  if (!(await persist({ ...state, drills: undoPain(state.drills ?? [], localDay()) }))) return;
  drillResult = null;
  navigate('practice-home');
  toast('다시 연습할 수 있어요.');
}

const SPEAK_FIRST = "평소 말하듯 '안녕하세요'를 두 번 말해 주세요";
const SPEAK_AGAIN = "말소리가 잘 안 들렸어요. 한 번 더 '안녕하세요'라고 말해 주세요.";
const SPEAK_NONE = '말소리가 잘 안 들렸어요. 조용한 곳에서 다시 시작해 주세요.';

/**
 * The scale climb: open the microphone, hear where the speaking voice sits (twice at most), start two semitones above
 * it (or, unheard, under the comfortable top), then round after round until it ends or the singer stops it. The climb
 * exists from the start, so the ways out work while the voice is listened to.
 */
async function startScale() {
  if (busy || drillRunner) return;
  if (painToday(state, localDay())) return render();
  drillClimb = startClimb(null, drillPattern);
  drillSpeech = null;
  drillStartedAt = new Date();
  drillResult = null;
  navigate('drill');
  const runner = createDrillRunner({ stage: document.querySelector('#drill-stage') });
  drillRunner = runner;
  try { await runner.open(); }
  catch (err) {
    if (drillRunner !== runner) return;
    runner.stop();
    drillRunner = null;
    drillClimb = null;
    navigate('practice-home');
    error = microphoneError(err);
    return render();
  }
  let readings = await runner.listenSpeech(SPEAK_FIRST);
  if (!readings || drillRunner !== runner) return;
  let speech = speechPitch(readings);
  if (speech === null) {
    readings = await runner.listenSpeech(SPEAK_AGAIN);
    if (!readings || drillRunner !== runner) return;
    speech = speechPitch(readings);
  }
  let top;
  if (speech !== null) {
    drillSpeech = speech;
    top = speechStartTop(speech, drillClimb.pattern);
  } else {
    top = scaleStartTop(state.settings.voice);
    if (top === null) {
      runner.stop();
      drillRunner = null;
      drillClimb = null;
      navigate('practice-home');
      error = SPEAK_NONE;
      return render();
    }
  }
  // A first round the piano cannot play moves inside its notes.
  const lowestTop = DRILL.minMidi + Math.max(...PATTERNS[drillClimb.pattern].offsets);
  drillClimb = { ...drillClimb, top: Math.max(lowestTop, Math.min(DRILL.maxMidi, top)) };
  // 3·2·1 before the first round, its piano fetched meanwhile; the rounds after it follow on their own.
  runner.prepare(roundTargets(drillClimb.top, drillClimb.pattern));
  const line = speech !== null ? `말할 때 높이는 ${koreanNote(speech)}예요. 곧 피아노가 나와요.` : '곧 피아노가 나와요.';
  if (!(await countdown(n => runner.countIn(n, line), { alive: () => drillRunner === runner }))) return;
  while (drillRunner === runner && drillClimb.status === 'running') {
    const targets = roundTargets(drillClimb.top, drillClimb.pattern);
    const frames = await runner.runRound(targets);
    if (!frames || drillRunner !== runner) return;
    const judged = judgeRound(targets, frames, drillClimb.pattern);
    drillClimb = nextClimb(drillClimb, judged);
    runner.showRound(judged, roundLine(judged, drillClimb, frames.some(frame => frame.midi !== null)));
    if (drillClimb.status === 'running' && !judged.passed) {
      const choice = await chooseAfterMiss();
      if (drillRunner !== runner) return;
      if (choice === 'manual') return finishDrill('manual');
    } else await wait(ROUND_PAUSE_MS);
  }
  if (drillRunner === runner) finishDrill(drillClimb.endReason);
}

/** A miss with chances left: the same round again or the top by hand, shown under the stage until one is tapped. */
function chooseAfterMiss() {
  const place = document.querySelector('#drill-choice');
  if (place) place.innerHTML = missChoice(drillClimb);
  return new Promise(resolve => {
    drillChoice = choice => {
      drillChoice = null;
      const shown = document.querySelector('#drill-choice');
      if (shown) shown.innerHTML = '';
      resolve(choice);
    };
  });
}

/** The comfortable top typed in by hand (the scale too hard to pass, or chosen after a miss); back goes to `backTo`. */
function openManualTop(backTo) {
  onboarding = { ...startOnboarding(state), direct: true, backTo };
  leaveOnboarding();
  navigate('voice-manual');
}

/**
 * Ends the drill: the microphone goes, the climb is kept as numbers (when a round was judged, or when it hurt, so
 * today stays a rest day), and the result shows unless the singer already went elsewhere.
 */
async function finishDrill(reason) {
  const runner = drillRunner;
  if (!runner || !drillClimb) return;
  drillRunner = null;
  drillChoice?.('stop');
  runner.stop();
  const climb = endClimb(drillClimb, reason);
  drillClimb = null;
  const record = scaleRecord(climb, { id: crypto.randomUUID(), startedAt: drillStartedAt.toISOString(), endedAt: new Date().toISOString(), day: localDay(drillStartedAt) });
  const keep = record.rounds.length > 0 || record.endReason === 'pain';
  if (keep) {
    let next = { ...state, drills: [...(state.drills ?? []), record] };
    if (drillCounts(record)) next = addActivity(next, 'practice', record.id);
    await persist(next);
  }
  if (page !== 'drill') return;
  if (reason === 'manual') return openManualTop('practice-home');
  if (!keep) return navigate('practice-home');
  drillResult = { record, suggestion: topSuggestion(state.settings.voice, record.topMidi), suggestionDone: false, speechMidi: drillSpeech, keyChoice: keyFromSpeech(drillSpeech), saved: false };
  navigate('drill-result');
}

/**
 * The result's question about the comfortable top: saved (a first one, with the key chosen on the card), raised or
 * lowered only when asked, kept as measured by the scale.
 */
async function answerTop(accept) {
  if (!drillResult || drillResult.suggestionDone) return;
  const { suggestion } = drillResult;
  let saved = false;
  if (accept && suggestion) {
    const old = state.settings.voice;
    const voice = { ...(old ?? { basis: [] }), comfortableHighMidi: suggestion.midi, voiceType: old?.voiceType ?? drillResult.keyChoice, method: 'scale', updatedAt: new Date().toISOString() };
    try { validateVoice(voice); } catch { return toast('편한 최고음을 저장하지 못했어요.'); }
    if (!(await persist({ ...state, settings: { ...state.settings, voice } }))) return;
    toast(old ? '편한 최고음을 바꿨어요.' : '편한 최고음을 저장했어요.');
    saved = true;
  }
  drillResult = { ...drillResult, suggestionDone: true, saved };
  render();
}

async function recordActivity(type) {
  if (busy) return;
  busy = 'saving'; render();
  const saved = await persist(addActivity(state, type));
  busy = false;
  if (saved) { navigate('home'); toast(type === 'learn' ? '오늘의 배움을 기록했어요.' : '오늘의 휴식을 기록했어요.'); }
  else render();
}

function enterDemo() {
  if (demo) return navigate('check');
  cancelCapture();
  liveState = state;
  liveStorageError = storageError;
  state = defaultState();
  demo = true;
  session = null;
  storageError = '';
  navigate('check');
}

function exitDemo() {
  cancelCapture();
  demo = false;
  state = liveState || defaultState();
  storageError = liveStorageError;
  liveState = null;
  session = null;
  songDraft = null;
  selectedSongId = null;
  selectedPlaylistId = null;
  playlistDraft = null;
  songQuery = '';
  navigate('home');
}

function readSongForm(form) {
  const data = new FormData(form);
  songDraft = { ...songDraft, ...Object.fromEntries(data), playlistIds: data.getAll('playlistIds') };
}

async function saveSong(form) {
  if (busy) return;
  readSongForm(form);
  songError = '';
  let song;
  try {
    const midiOrNull = value => value === '' || value === null || value === undefined ? null : Number(value);
    const fields = { ...songDraft, keyOffset: Number(songDraft.keyOffset), lowestMidi: midiOrNull(songDraft.lowestMidi), highestMidi: midiOrNull(songDraft.highestMidi), falsettoHighestMidi: midiOrNull(songDraft.falsettoHighestMidi), octaveShift: Number(songDraft.octaveShift ?? 0) };
    const existing = state.songs.find(s => s.id === songDraft.id);
    // Saving the form makes every value the user's own; a hand-edited range no longer matches its source.
    fields.origin = 'user';
    const sourced = songDraft.sourcedRange ?? (existing?.rangeQuote ? { highestMidi: existing.highestMidi, falsettoHighestMidi: existing.falsettoHighestMidi, lowestMidi: existing.lowestMidi } : null);
    if (!sourced || fields.highestMidi !== sourced.highestMidi || fields.falsettoHighestMidi !== sourced.falsettoHighestMidi || fields.lowestMidi !== sourced.lowestMidi) {
      fields.rangeSourceUrl = '';
      fields.rangeQuote = '';
    }
    song = existing ? updateSong(existing, fields) : createSong(fields);
    if (!existing && state.songs.length >= 500) throw new Error('곡은 500곡까지 담을 수 있어요.');
  } catch (err) {
    songError = err.message;
    render();
    document.querySelector('#song-form [role="alert"]')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  songDraft = { ...song, playlistIds: songDraft.playlistIds };
  busy = 'saving'; render();
  const exists = state.songs.some(s => s.id === song.id);
  const playlists = applyMembership(state.playlists, song.id, songDraft.playlistIds || [], new Date());
  const saved = await persist({ ...state, songs: exists ? state.songs.map(s => s.id === song.id ? song : s) : [...state.songs, song], playlists });
  busy = false;
  // Lyrics fetched for the old title may belong to another song; they are fetched again on the next visit.
  if (saved) { songLyrics.delete(song.id); selectedSongId = song.id; navigate('song-detail'); toast('곡을 저장했어요.'); }
  else render();
}

async function deleteSong(id) {
  const song = state.songs.find(s => s.id === id);
  if (!song || !confirm(`‘${song.title}’을(를) 삭제할까요? 담긴 플레이리스트에서도 빠져요.`)) return;
  busy = 'saving'; render();
  const previous = state;
  const next = { ...state, songs: state.songs.filter(s => s.id !== id), playlists: removeSongEverywhere(state.playlists, id) };
  state = next;
  try {
    if (!demo) await store.saveState(next);
    storageError = '';
    busy = false;
    navigate(state.playlists.some(p => p.id === selectedPlaylistId) ? 'playlist' : 'songs');
    toast('곡을 삭제했어요.');
  } catch {
    state = previous;
    busy = false;
    render();
    toast('삭제를 저장하지 못해 곡을 그대로 두었어요. 잠시 후 다시 시도해 주세요.');
  }
}

async function savePlaylist(form) {
  if (busy) return;
  const name = String(new FormData(form).get('name') ?? '');
  playlistDraft = { ...playlistDraft, name };
  let playlists;
  let id = playlistDraft.id;
  try {
    if (id) playlists = renamePlaylist(state.playlists, id, name);
    else {
      const created = createPlaylist(state.playlists, name);
      id = created.id;
      playlists = [...state.playlists, created];
    }
  } catch (err) {
    playlistError = err.message;
    render();
    return;
  }
  const renamed = Boolean(playlistDraft.id);
  playlistError = '';
  busy = 'saving'; render();
  const saved = await persist({ ...state, playlists });
  busy = false;
  if (!saved) return render();
  selectedPlaylistId = id;
  playlistDraft = null;
  navigate('playlist');
  toast(renamed ? '이름을 바꿨어요.' : '플레이리스트를 만들었어요.');
}

async function deletePlaylist(id) {
  const playlist = state.playlists.find(p => p.id === id);
  if (!playlist || !confirm(`‘${playlist.name}’ 플레이리스트를 삭제할까요? 담긴 곡은 ‘모든 곡’에 남아요.`)) return;
  busy = 'saving'; render();
  const saved = await persist({ ...state, playlists: state.playlists.filter(p => p.id !== id) });
  busy = false;
  if (!saved) return render();
  selectedPlaylistId = null;
  navigate('songs');
  toast('플레이리스트를 삭제했어요.');
}

async function removeFromPlaylist(songId) {
  busy = 'saving'; render();
  await persist({ ...state, playlists: state.playlists.map(p => p.id === selectedPlaylistId ? removeSong(p, songId) : p) });
  busy = false;
  render();
}

const RECOMMEND_FAILED = '지금은 추천을 불러오지 못했어요.';
const RECOMMEND_NO_MATCH = '조건에 맞는 곡을 못 찾았어요.';
const INTENTS = ['comfortable', 'challenge', 'any'];

async function requestRecommendations(id) {
  if (recLoading) return;
  if (!hasCurrentConsent(state.settings)) { selectedPlaylistId = id; consentReturn = 'playlist'; return navigate('ai-consent'); }
  let request;
  try { request = buildRecommendationRequest(state, id); }
  catch (err) { recError = { id, message: err.message }; return render(); }
  recLoading = id;
  recError = null;
  render();
  let payload = null;
  let message = RECOMMEND_FAILED;
  try {
    const response = await api.request('/api/recommend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
    if (response.ok) payload = await response.json();
    else if (response.status === 503) message = '아직 AI 추천이 설정되지 않았어요.';
  } catch { /* network failure keeps the generic message */ }
  const items = payload?.items;
  if (Array.isArray(items) && items.length === 0) message = RECOMMEND_NO_MATCH;
  recLoading = null;
  // The list may have been deleted or changed while waiting; apply the answer to the current state only.
  // Re-render only the playlist page; other pages (e.g. a half-typed form) keep their input.
  const refresh = () => { if (page === 'playlist') render(); };
  if (!state.playlists.some(p => p.id === id)) return refresh();
  const valid = Array.isArray(items) ? items.filter(isValidRecItem).slice(0, PLAYLIST_LIMITS.recCount) : [];
  if (!valid.length) { recError = { id, message }; return refresh(); }
  const meta = { intent: INTENTS.includes(payload.intent) ? payload.intent : 'any', fallback: payload.fallback === true, when: request.when };
  await persist({ ...state, playlists: state.playlists.map(p => p.id === id ? setRecommendations(p, valid, new Date(), meta) : p) });
  refresh();
}

async function lookupSongRange() {
  if (busy) return;
  const form = document.querySelector('#song-form');
  if (form) readSongForm(form);
  const title = String(songDraft?.title ?? '').trim();
  if (!title) return toast('노래 제목을 먼저 적어 주세요.');
  if (!hasCurrentConsent(state.settings)) { consentReturn = 'song-form'; return navigate('ai-consent'); }
  const token = ++rangeToken;
  const askedFor = { id: songDraft.id ?? null, title };
  busy = 'range'; render();
  let message = '지금은 최고음을 찾지 못했어요.';
  try {
    const response = await api.request('/api/song-range', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, artist: String(songDraft.artist ?? '').trim() }) });
    if (response.status === 503) message = '아직 AI 추천이 설정되지 않았어요.';
    else if (response.ok) {
      const { range } = await response.json();
      if (!stillAsking()) return;
      if (range && Number.isInteger(range.highestMidi)) {
        // Fill the form only; the user decides whether to save. A lowest note above the new top note is dropped.
        const current = songDraft.lowestMidi === '' || songDraft.lowestMidi == null ? null : Number(songDraft.lowestMidi);
        const lowestMidi = range.lowestMidi ?? (current !== null && current <= range.highestMidi ? current : null);
        const sourcedRange = { highestMidi: range.highestMidi, falsettoHighestMidi: range.falsettoHighestMidi ?? null, lowestMidi };
        songDraft = { ...songDraft, ...sourcedRange, rangeSourceUrl: range.sourceUrl, rangeQuote: range.sourceQuote, vocal: range.vocal ?? songDraft.vocal ?? null, sourcedRange };
        message = '출처에서 확인한 최고음을 채웠어요. 확인하고 저장해 주세요.';
      } else message = '출처에서 확인된 최고음을 찾지 못했어요.';
    }
  } catch { /* network failure keeps the generic message */ }
  finally { if (busy === 'range') busy = false; }
  if (!stillAsking()) return;
  render();
  toast(message);

  // The user may have left the form, opened another song, or changed the title while waiting.
  function stillAsking() {
    return token === rangeToken && page === 'song-form' && (songDraft?.id ?? null) === askedFor.id && String(songDraft?.title ?? '').trim() === askedFor.title;
  }
}

async function addRecommendation(index) {
  const playlist = state.playlists.find(p => p.id === selectedPlaylistId);
  if (!playlist || busy) return;
  if (state.songs.length >= 500) return toast('곡은 500곡까지 담을 수 있어요.');
  const { item, playlist: remaining } = takeRecommendation(playlist, Number(index));
  const existing = state.songs.find(song => sameSong(song, item));
  if (existing) {
    busy = 'saving'; render();
    const linked = await persist({ ...state, playlists: state.playlists.map(p => p.id === playlist.id ? addSong(remaining, existing.id) : p) });
    busy = false;
    render();
    if (linked) toast(`이미 담아둔 ‘${existing.title}’을(를) 이 리스트에 넣었어요.`);
    return;
  }
  const byId = new Map(state.songs.map(song => [song.id, song]));
  const listSongs = playlist.songIds.map(songId => byId.get(songId)).filter(Boolean);
  // With my range the song goes in at the original key: a challenge list keeps its challenge.
  const voice = state.settings.voice;
  const range = item.range;
  const checked = Boolean(range?.sourceQuote);
  const vocal = item.vocal ?? null;
  const song = createSong({
    title: item.title, artist: item.artist,
    keyOffset: voice ? 0 : suggestKey(listSongs, range?.highestMidi ?? null) ?? 0,
    lowestMidi: range?.lowestMidi ?? null, highestMidi: range?.highestMidi ?? null,
    falsettoHighestMidi: checked ? range.falsettoHighestMidi : null,
    rangeSourceUrl: range?.sourceUrl ?? '', rangeQuote: checked ? range.sourceQuote : '',
    vocal, octaveShift: voice ? candidateShift(voice.voiceType, vocal) : 0, origin: 'ai',
  });
  busy = 'saving'; render();
  const saved = await persist({ ...state, songs: [...state.songs, song], playlists: state.playlists.map(p => p.id === playlist.id ? addSong(remaining, song.id) : p) });
  busy = false;
  render();
  if (saved) toast(`‘${item.title}’을(를) 담았어요.`);
}

async function rejectRecommendationAt(index) {
  const playlist = state.playlists.find(p => p.id === selectedPlaylistId);
  if (!playlist || busy) return;
  busy = 'saving'; render();
  const saved = await persist({ ...state, playlists: state.playlists.map(p => p.id === playlist.id ? rejectRecommendation(p, Number(index)) : p) });
  busy = false;
  render();
  if (saved) toast('알겠어요. 다음 추천에 반영할게요.');
}

async function deleteSession(id) {
  if (!confirm('이 레슨 기록과 연결된 녹음을 삭제할까요? 되돌릴 수 없어요.')) return;
  busy = 'saving';
  const removed = state.sessions.find(s => s.id === id);
  const next = { ...state, sessions: state.sessions.filter(s => s.id !== id), activities: state.activities.filter(a => a.sessionId !== id) };
  if (!demo && removed) {
    const ids = [...removed.attempts.map(a => a.recordingId), removed.practice?.recordingId].filter(Boolean);
    await store.saveState(next, { deleteRecordings: ids });
  }
  state = next;
  busy = false;
  render(); toast('레슨 기록을 삭제했어요.');
}

async function exportBackup() {
  const json = await store.exportData();
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `sing-backup-${localDay()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('백업 파일에 녹음이 포함될 수 있어요. 개인 보관해 주세요.');
  await markNow('lastBackupAt');
}

/** Records "now" in one of the reminder settings and redraws (home's card changes). */
async function markNow(key) {
  if (!initialized || demo) return;
  await persist({ ...state, settings: { ...state.settings, [key]: new Date().toISOString() } });
  render();
}

async function openFeedback() {
  const link = feedbackLink(appConfig.feedbackUrl, usageSummary(demo && liveState ? liveState : state, surveyTag));
  if (!link) return;
  // Opened before anything is awaited, so the browser counts it as the tap's own window.
  window.open(link, '_blank', 'noopener');
  await markNow('feedbackAt');
}

async function addToHomeScreen() {
  const prompt = installPrompt;
  installPrompt = null;
  if (prompt) {
    try {
      // Chrome's own dialog; it can be refused (no tap behind it, already shown), then the words below explain instead.
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice?.outcome === 'accepted') return markNow('installNudgeAt');
      return render();
    } catch { /* fall through to the explanation */ }
  }
  installHelp = installHelpFor(platform(navigator.userAgent, { maxTouchPoints: navigator.maxTouchPoints }));
  render();
}

async function importBackup(file) {
  if (!file) return;
  if (file.size > 25 * 1024 * 1024) throw new Error('백업은 25 MB까지 가져올 수 있어요.');
  if (!confirm('현재 기록과 녹음을 이 백업의 내용으로 바꿀까요? 현재 자료는 먼저 백업해 주세요.')) return;
  state = await store.importData(await file.text());
  songLyrics.clear();
  session = null;
  storageError = '';
  navigate('history');
  toast('백업 기록을 가져왔어요.');
}

async function playSaved(id) {
  const blob = await store.getRecording(id);
  if (!blob) { toast('이 녹음 파일을 찾을 수 없어요.'); return; }
  releasePlayback();
  savedPlayUrl = URL.createObjectURL(blob);
  const container = document.querySelector('#saved-playback');
  if (!container) return;
  const player = document.createElement('audio');
  player.controls = true;
  player.className = 'audio-player';
  player.src = savedPlayUrl;
  container.replaceChildren(player);
  await player.play();
}

async function handleVoice(action, id) {
  if (action === 'pick-manual') {
    const count = onboarding?.picks.length ?? 0;
    if (count && !confirm(`고른 곡 ${count}개는 담지 않고 곡 정보 입력 화면으로 갈까요?`)) return;
    return openManualSongForm(onboarding?.playlistId ?? null);
  }
  if (action === 'pick-save' || action === 'pick-save-now') {
    if (!onboarding || onboarding.kind !== 'songs' || busy) return;
    if (action === 'pick-save' && onboarding.picks.some(p => p.status === 'looking')) { onboarding = { ...onboarding, waiting: true }; return refreshPicks(); }
    return savePicked();
  }
  if (action === 'voice-start') return beginOnboarding(state.settings.voice && hasCurrentConsent(state.settings) ? 'voice-pick' : 'voice-intro');
  if (!onboarding) onboarding = startOnboarding(state);
  if (action === 'voice-intro') return navigate('voice-intro');
  if (action === 'voice-begin') return navigate(hasCurrentConsent(state.settings) ? 'voice-pick' : 'voice-intro');
  if (action === 'voice-consent-accept') {
    if (!(await persist({ ...state, settings: withConsent(state.settings, new Date()) }))) return;
    return navigate('voice-pick');
  }
  if (action === 'voice-later') {
    if (!state.settings.voice && !state.settings.voiceOnboardingDismissedAt && !demo) await persist(dismissOnboarding(state, new Date()));
    onboarding = null;
    return navigate('songs');
  }
  if (action === 'voice-type') { onboarding = setVoiceType(onboarding, id); return render(); }
  if (action === 'voice-add') return addOnboardingPick(onboarding.search.results[Number(id)]);
  if (action === 'search-artist') return runSearch({ term: followUpTerm(onboarding.search), mode: 'artist', artistTitle: onboarding.search.artist });
  if (action === 'search-more') {
    const search = onboarding.search;
    if (search.shown < search.results.length) { setSearch({ shown: search.shown + 20 }); return refreshResults(); }
    if (search.hasMore) return runSearch({ term: followUpTerm(search), mode: search.mode, page: search.page + 1, append: true });
    return;
  }
  if (action === 'voice-remove') { onboarding = removePick(onboarding, id); return refreshPicks(); }
  if (action === 'voice-octave') { onboarding = toggleOctave(onboarding, id); return refreshPicks(); }
  if (action === 'voice-result') {
    if (onboarding.picks.some(p => p.status === 'looking')) { onboarding = { ...onboarding, waiting: true }; return refreshPicks(); }
    return navigate('voice-result');
  }
  if (action === 'voice-edit') {
    // From the songs' card: straight to the manual entry with the saved top; only the top is saved from there.
    onboarding = { ...startOnboarding(state), direct: true };
    leaveOnboarding();
    return navigate('voice-manual');
  }
  if (action === 'voice-manual') {
    const { midi } = onboardingResult(onboarding);
    if (midi !== null) onboarding = { ...onboarding, manualMidi: midi };
    return navigate('voice-manual');
  }
  if (action === 'voice-step') {
    onboarding = { ...onboarding, manualMidi: Math.max(RANGE_BOUNDS.min, Math.min(RANGE_BOUNDS.max, onboarding.manualMidi + Number(id))) };
    return render();
  }
  if (action === 'voice-listen' && !busy) {
    const token = ++operation;
    busy = 'tone'; render();
    try { await audio.tone(Number(id)); }
    finally { if (token === operation) { busy = false; if (page.startsWith('voice-')) render(); } }
    return;
  }
  if (action === 'voice-save' || action === 'voice-manual-save') {
    let next;
    try {
      next = action === 'voice-save'
        ? commitOnboarding(state, onboarding, new Date())
        : onboarding.direct || !onboarding.picks.length
          ? commitManual(state, { midi: onboarding.manualMidi, voiceType: onboarding.voiceType }, new Date())
          : commitOnboarding(state, onboarding, new Date(), { manualMidi: onboarding.manualMidi });
    } catch (err) { return toast(err.message); }
    return saveVoice(next, '내 음역을 저장했어요.');
  }
}

async function handle(action, id) {
  // Persistence writes must finish before navigating or changing their source state.
  if (busy === 'saving') return;
  // The invite screen has only its form; the open-outside screen only its two buttons.
  if (page === 'invite') return;
  if (page === 'open-outside') {
    if (action === 'open-outside' && outsideUrl) location.href = outsideUrl;
    if (action === 'stay-inside') await stayInside();
    return;
  }
  if (action === 'songs') selectedPlaylistId = null;
  // Tapping the tab you are already on keeps an onboarding in progress instead of starting it over.
  if (action === 'songs' && page.startsWith('voice-') && onboarding) return;
  if (action === 'songs' && shouldShowOnboarding(state, { demo, initialized })) return beginOnboarding('voice-intro');
  if (/^(voice|search|pick)-/.test(action)) return handleVoice(action, id);
  if (action.startsWith('media-')) return handleMedia(action, id);
  if (['home', 'learn', 'history', 'songs', 'all-songs'].includes(action)) return navigate(action);
  if (action === 'playlist-new' || action === 'playlist-rename') {
    if (!initialized && !demo) return toast('저장소가 준비되지 않았어요. 체험 모드에서 먼저 둘러볼 수 있어요.');
    playlistDraft = action === 'playlist-rename' ? { id, name: state.playlists.find(p => p.id === id)?.name ?? '' } : { name: '' };
    playlistError = '';
    return navigate('playlist-form');
  }
  if (action === 'playlist-open') { selectedPlaylistId = id; return navigate('playlist'); }
  if (action === 'playlist-delete') return deletePlaylist(id);
  if (action === 'playlist-remove-song') return removeFromPlaylist(id);
  if (action === 'rec-fetch') return requestRecommendations(id);
  if (action === 'rec-add') return addRecommendation(id);
  if (action === 'rec-nope') return rejectRecommendationAt(id);
  if (action === 'song-range') return lookupSongRange();
  if (action === 'consent-back') {
    if (consentReturn === 'result' || consentReturn === 'detail') return navigate(consentReturn);
    if (consentReturn === 'song-pick') return openManualSongForm(pendingPickList);
    if (consentReturn === 'song-detail') return navigate('song-detail');
    return navigate(consentReturn === 'song-form' ? 'song-form' : state.playlists.some(p => p.id === selectedPlaylistId) ? 'playlist' : 'songs');
  }
  if (action === 'ai-consent-accept') {
    if (!(await persist({ ...state, settings: withConsent(state.settings, new Date()) }))) return;
    if (consentReturn === 'result' || consentReturn === 'detail') { navigate(consentReturn); return requestHummingFeedback(); }
    if (consentReturn === 'song-form') { navigate('song-form'); return lookupSongRange(); }
    if (consentReturn === 'song-pick') return beginPicker(pendingPickList);
    if (consentReturn === 'song-detail') {
      // Back to the song; a report that was waiting for consent now gets its words polished.
      const waiting = reportBeforeConsent?.songId === selectedSongId ? reportBeforeConsent.key : null;
      navigate('song-detail');
      if (waiting) polishWords(waiting);
      return;
    }
    navigate('playlist');
    return requestRecommendations(selectedPlaylistId);
  }
  if (action === 'ai-consent-revoke') {
    await persist({ ...state, settings: withoutConsent(state.settings) });
    render();
    return toast('AI 추천·곡 검색·영상 찾기 동의를 철회했어요.');
  }
  if (action === 'song-add') {
    if (!initialized && !demo) return toast('저장소가 준비되지 않았어요. 체험 모드에서 먼저 둘러볼 수 있어요.');
    const listId = state.playlists.some(p => p.id === id) ? id : null;
    if (!hasCurrentConsent(state.settings)) { pendingPickList = listId; consentReturn = 'song-pick'; return navigate('ai-consent'); }
    return beginPicker(listId);
  }
  if (action === 'song-edit') {
    if (!initialized && !demo) return toast('저장소가 준비되지 않았어요. 체험 모드에서 먼저 둘러볼 수 있어요.');
    songDraft = { ...state.songs.find(s => s.id === id), playlistIds: state.playlists.filter(p => p.songIds.includes(id)).map(p => p.id) };
    songError = '';
    return navigate('song-form');
  }
  if (action === 'song-detail') { selectedSongId = id; return navigate('song-detail'); }
  if (action === 'song-back') return navigate(state.playlists.some(p => p.id === selectedPlaylistId) ? 'playlist' : 'songs');
  if (action === 'song-delete') return deleteSong(id);
  if (action === 'demo') return enterDemo();
  if (action === 'exit-demo') return exitDemo();
  if (action === 'begin') { if (!initialized && !demo) return toast('저장소가 준비되지 않았어요. 체험 모드를 먼저 둘러볼 수 있어요.'); return navigate((state.drills ?? []).some(d => d.day === localDay()) ? 'practice-home' : 'check'); }
  if (action === 'well' || action === 'practice-home') return navigate('practice-home');
  if (action === 'drill-pattern' && Object.hasOwn(PATTERNS, id)) { drillPattern = id; return render(); }
  if (action === 'drill-scale') return startScale();
  if (action === 'drill-pain-undo') return undoPainToday();
  if (action === 'drill-retry') return drillChoice?.('retry');
  if (action === 'drill-manual') return drillChoice?.('manual');
  if (action === 'top-manual') return openManualTop(page === 'home' ? 'home' : 'practice-home');
  // The result's challenge: the eight-note scale chosen, started from the practice home.
  if (action === 'drill-octave') { drillPattern = 'octave'; return navigate('practice-home'); }
  if (action === 'drill-leave' && !drillRunner) return navigate('practice-home');
  if (['drill-hard', 'drill-pain', 'drill-leave'].includes(action)) return finishDrill({ 'drill-hard': 'hard', 'drill-pain': 'pain', 'drill-leave': 'left' }[action]);
  if (action === 'drill-key' && drillResult && ['male', 'female'].includes(id)) { drillResult = { ...drillResult, keyChoice: id }; return render(); }
  if (action === 'drill-high-yes' || action === 'drill-high-no') return answerTop(action === 'drill-high-yes');
  if (action === 'rest') return navigate('rest');
  if (action === 'learn-complete') return recordActivity('learn');
  if (action === 'learn-column') { learnColumnId = id; return render(true); }
  // The report's exercise links to the column it was shortened from.
  if (action === 'spot-column') { navigate('learn'); learnColumnId = id; return render(true); }
  if (action === 'rest-complete') return recordActivity('rest');
  if (action === 'detail') { session = state.sessions.find(s => s.id === id); if (session) navigate('detail'); return; }
  if (action === 'delete-session') return deleteSession(id);
  if (action === 'play-saved') return playSaved(id);
  if (action === 'export') return exportBackup();
  if (action === 'nudge-later' && ['feedback', 'install', 'backup'].includes(id)) return markNow(`${id}NudgeAt`);
  if (action === 'feedback-open') return openFeedback();
  if (action === 'install') return addToHomeScreen();
  if (action === 'import') return document.querySelector('#backup-file').click();
  if (action === 'clear') {
    if (!confirm('이 기기의 모든 연습 기록, 녹음, 곡과 플레이리스트를 지울까요? 이 작업은 되돌릴 수 없어요.')) return;
    await store.clear(); state = defaultState(); session = null; navigate('history'); return toast('모든 기록을 삭제했어요.');
  }
  if (action === 'retry-storage') {
    if (!initialized) return initialize();
    if (await persist()) { render(); toast('기기에 저장했어요.'); }
  }
}

root.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  let id = target.dataset.id;
  // The song timeline passes where it was tapped, as a fraction of its width.
  if (['media-seek', 'media-karaoke-graph'].includes(target.dataset.action)) { const box = target.getBoundingClientRect(); id = String((event.clientX - box.left) / box.width); }
  try { await handle(target.dataset.action, id); }
  catch (err) {
    busy = false;
    render();
    toast(err?.message?.startsWith('Invalid') ? '백업 형식이 맞지 않아요. 기존 기록은 유지했어요.' : err.message || '작업을 마치지 못했어요. 다시 시도해 주세요.');
  }
});

root.addEventListener('change', async event => {
  try {
    if (event.target.closest('#song-form')) readSongForm(event.target.form);
    if (event.target.name === 'pickKey' && onboarding) onboarding = setPickKey(onboarding, event.target.dataset.key, event.target.value);
    if (event.target.id === 'voice-create-list' && onboarding) onboarding = { ...onboarding, createList: event.target.checked };
    if (event.target.id === 'search-pop' && onboarding) {
      onboarding = { ...onboarding, scope: event.target.checked ? 'all' : 'kor' };
      const search = onboarding.search;
      if (search.term) runSearch({ term: search.term, mode: search.mode, artistTitle: search.artistTitle });
    }
    if (event.target.id === 'backup-file') await importBackup(event.target.files[0]);
  } catch {
    toast('백업을 가져오지 못했어요. 파일 형식을 확인해 주세요. 기존 기록은 유지했어요.');
  }
});

// The karaoke file input sits outside the redrawn page (index.html): the song screen redraws whenever a lookup
// finishes, and a redraw while the phone's file picker is open would leave the chosen file on a detached input.
document.querySelector('#karaoke-file')?.addEventListener('change', async event => {
  const picked = event.target.files[0];
  event.target.value = '';
  await analyzeKaraokeFile(picked).catch(() => { songUi = { ...songUi, karaoke: { status: 'problem', problem: 'error' } }; render(); });
});

// Scrolling the full lyrics by hand pauses its follow-along for a moment.
for (const type of ['wheel', 'touchmove']) root.addEventListener(type, event => { if (event.target.closest?.('#lyrics-full')) lyricsScrollAt = Date.now(); }, { passive: true });

root.addEventListener('input', event => {
  if (event.target.id === 'voice-search') scheduleSearch(event.target.value);
  if (event.target.id === 'song-search') {
    songQuery = event.target.value;
    document.querySelector('#song-results').innerHTML = playlistHomeResults(state, songQuery);
  }
  if (event.target.closest('#song-form')) readSongForm(event.target.form);
});

root.addEventListener('submit', async event => {
  if (event.target.id === 'invite-form') { event.preventDefault(); return submitInvite(event.target); }
  if (event.target.id === 'voice-direct-form') {
    event.preventDefault();
    const data = new FormData(event.target);
    addOnboardingPick({ title: String(data.get('title') ?? ''), artist: String(data.get('artist') ?? '') });
    event.target.reset();
    return;
  }
  if (event.target.id === 'playlist-form') {
    event.preventDefault();
    await savePlaylist(event.target);
    return;
  }
  if (event.target.id === 'media-paste-form') { event.preventDefault(); return pasteLink(event.target); }
  if (event.target.id === 'media-pin-form') { event.preventDefault(); return savePin(event.target); }
  if (event.target.id === 'lyrics-search-form') { event.preventDefault(); return searchLyricsBy(event.target); }
  if (event.target.id !== 'song-form') return;
  event.preventDefault();
  await saveSong(event.target);
});

// A drill stops when the screen is left (switched off, another app); what was judged is kept.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && drillRunner) finishDrill('left');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && singAlong) { dropSinging(); render(); toast('화면을 벗어나 따라 부르기를 멈췄어요.'); }
});
// A karaoke recording stops when the screen is left (switched off, another app) and what was heard is analysed.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && karaokeRecorder) finishKaraokeRecording('left');
});
// Coming back after a while: the server may have fallen asleep meanwhile.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - lastAwake > WAKE_AGAIN_MS) wakeServer();
});
window.addEventListener('pagehide', () => { audio.cancel(); dropSinging(); discardKaraokeRecording(); if (drillRunner) finishDrill('left'); });

render();
initialize();
// The app's files are kept on the phone (sw.js) so a sleeping server does not hold the first screen.
// Only on HTTPS: during development on http://localhost old files would linger.
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
