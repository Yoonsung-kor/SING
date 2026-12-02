// The pitch practice while it runs: the microphone read every 40 ms, a spoken greeting listened to first (where the
// voice sits), then each round: the piano playing it, a wait for the voice, the round sung against its bars from the
// moment the voice starts, drawn on a canvas in #drill-stage. It keeps no sound: only readings go back to the app, as
// numbers, and src/drill.js judges them.
import { DRILL } from './drill.js';
import { detectPitch, frequencyToMidi } from './pitch.js';
import { koreanNote } from './notes.js';
import { PianoBank } from './piano.js';
import { MicrophoneLease } from './capture.js';

const SENSE_MS = 40;
// The piano's own tail after its last note, before the quiet margin starts counting.
const PIANO_TAIL = 0.4;
// The spoken greeting is drawn on E2..C5, where speaking voices sit.
const SPEECH_RANGE = Object.freeze({ lo: 40, hi: 72 });
const COLORS = { ink: '#183e3b', green: '#246c62', muted: '#8a9b96', grid: '#e7ede8', bar: 'rgba(36,108,98,.16)', now: 'rgba(36,108,98,.32)', hit: 'rgba(36,108,98,.55)', miss: 'rgba(196,122,58,.35)', voice: '#9bb3ad' };

/** A reading: the middle of the last three, so one octave slip does not move it; silence clears them. */
export function smoothReading(recent, midi) {
  if (!Number.isFinite(midi)) return { recent: [], midi: null };
  const next = [...recent, midi].slice(-3);
  return { recent: next, midi: [...next].sort((a, b) => a - b)[Math.floor(next.length / 2)] };
}

/** While the piano plays, and for a moment after, the microphone hears it: nothing is read then. */
export const quietAt = (quietUntil, t) => t < quietUntil + DRILL.quietAfter;

/**
 * Waiting for the singer: readings with a pitch in a row (`run`); once there are `need` of them the voice started at the
 * first. A reading without a pitch clears the run, so a blip of noise starts nothing.
 */
export function voiceOnset(run, t, midi, need = DRILL.voiceStart) {
  if (!Number.isFinite(midi)) return { run: [], onset: null };
  const next = [...run, { t, midi }];
  return { run: next, onset: next.length >= need ? next[0].t : null };
}

/** Where a reading is drawn: an octave off its bar (within three semitones once moved) is drawn on it, as folded. */
export function shownMidi(midi, target) {
  for (const shift of [12, -12]) if (Math.abs(midi + shift - target) <= 3) return { midi: midi + shift, folded: true };
  return { midi, folded: false };
}

/**
 * How long a guide note sounds, from its start (seconds): each note holds into the next and fades under it, so the round
 * is heard as one line; the last fades within the piano's tail, before the microphone listens.
 */
export function guideEnvelope(index, count, guideSeconds) {
  return index < count - 1
    ? { holdUntil: guideSeconds + 0.05, silentAt: guideSeconds + 0.15 }
    : { holdUntil: guideSeconds, silentAt: guideSeconds + 0.3 };
}

export function createDrillRunner({ stage, lease = new MicrophoneLease(), piano = new PianoBank(), makeContext = () => new (globalThis.AudioContext || globalThis.webkitAudioContext)(), now = () => performance.now() / 1000, tunables = DRILL } = {}) {
  let context = null;
  let source = null;
  let analyser = null;
  let samples = null;
  let canvas = null;
  let pen = null;
  let hint = null;
  let running = false;
  let frame = 0;
  let timer = 0;
  let recent = [];
  let quietUntil = 0;
  let view = null;
  let pending = null;

  const say = text => { if (hint && hint.textContent !== text) hint.textContent = text; };

  function fit() {
    const ratio = globalThis.devicePixelRatio || 1;
    const width = canvas.getBoundingClientRect().width || 340;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(width * 0.56 * ratio);
  }

  /**
   * Where the greeting or the round is at time t. The greeting: 'wait' for the voice, 'speak' (`speakSeconds` from its
   * start), then 'done' with its readings. The round: 'guide' (the piano, and the quiet after it), 'wait' (listening for
   * the voice), 'sing' (from the voice's start, the round's length), then 'done': the frames go back to the app, none
   * when no voice came.
   */
  function advance(t) {
    if (!view || view.kind === 'count' || view.phase === 'shown' || view.phase === 'done') return;
    if (view.kind === 'speech') {
      view.phase = view.singStart === null ? (t < view.waitEnd ? 'wait' : 'done')
        : t < view.singStart + tunables.speakSeconds ? 'speak' : 'done';
      if (view.phase === 'done') { const resolve = pending; pending = null; resolve?.(view.frames.map(reading => reading.midi)); }
      return;
    }
    const phase = t < view.listenAt ? 'guide'
      : view.singStart === null ? (t < view.waitEnd ? 'wait' : 'done')
        : t < view.singStart + view.length ? 'sing' : 'done';
    view.phase = phase;
    if (phase === 'guide') say('피아노를 먼저 들어요');
    else if (phase === 'wait') say('첫 음부터 불러요');
    else if (phase === 'sing') say('따라 불러요');
    else { const resolve = pending; pending = null; resolve?.(view.frames); }
  }

  function sense() {
    if (!analyser) return;
    const t = now();
    advance(t);
    let midi = null;
    if (!quietAt(quietUntil, t)) {
      analyser.getFloatTimeDomainData(samples);
      const found = detectPitch(samples, context.sampleRate);
      const next = smoothReading(recent, found ? frequencyToMidi(found.frequency) : null);
      recent = next.recent;
      midi = next.midi;
    } else recent = [];
    if (view?.phase === 'wait') {
      const next = voiceOnset(view.run, t, midi, tunables.voiceStart);
      view.run = next.run;
      if (next.onset !== null) {
        view.singStart = next.onset;
        view.frames = next.run.map(reading => ({ t: reading.t - next.onset, midi: reading.midi }));
        view.phase = view.kind === 'speech' ? 'speak' : 'sing';
        say(view.kind === 'speech' ? '듣고 있어요' : '따라 불러요');
      }
    } else if (view?.phase === 'sing' || view?.phase === 'speak') view.frames.push({ t: t - view.singStart, midi });
  }

  /** The note grid from lo to hi, a name every `every` semitones; the y of a note on it, and where the drawing starts. */
  function grid(lo, hi, every, W, H, ratio) {
    const left = 46 * ratio;
    const right = 10 * ratio;
    const y = midi => 8 * ratio + ((hi - midi) / (hi - lo)) * (H - 16 * ratio);
    pen.font = `${10 * ratio}px 'Noto Sans KR', sans-serif`;
    pen.textAlign = 'right';
    pen.textBaseline = 'middle';
    for (let midi = Math.ceil(lo); midi <= hi; midi++) {
      pen.strokeStyle = COLORS.grid;
      pen.lineWidth = ratio;
      pen.beginPath(); pen.moveTo(left, y(midi)); pen.lineTo(W - right, y(midi)); pen.stroke();
      if ((midi - Math.ceil(lo)) % every === 0) { pen.fillStyle = COLORS.muted; pen.fillText(koreanNote(midi), left - 6 * ratio, y(midi)); }
    }
    pen.lineCap = 'round';
    pen.lineWidth = 4 * ratio;
    return { y, left, right, clamp: midi => Math.min(H - 2 * ratio, Math.max(2 * ratio, y(midi))) };
  }

  /** The greeting: no bars, only the voice's line across `speakSeconds`. */
  function drawSpeech(W, H, ratio) {
    const { left, right, clamp } = grid(SPEECH_RANGE.lo, SPEECH_RANGE.hi, 4, W, H, ratio);
    const x = seconds => left + (seconds / tunables.speakSeconds) * (W - left - right);
    pen.strokeStyle = COLORS.green;
    for (let i = 1; i < view.frames.length; i++) {
      const a = view.frames[i - 1];
      const b = view.frames[i];
      if (a.midi === null || b.midi === null || Math.abs(a.midi - b.midi) > 2) continue;
      pen.beginPath(); pen.moveTo(x(a.t), clamp(a.midi)); pen.lineTo(x(b.t), clamp(b.midi)); pen.stroke();
    }
  }

  function draw() {
    if (!pen) return;
    const t = now();
    const W = canvas.width;
    const H = canvas.height;
    const ratio = globalThis.devicePixelRatio || 1;
    pen.clearRect(0, 0, W, H);
    if (!view) return;
    if (view.kind === 'speech') return drawSpeech(W, H, ratio);
    if (view.kind === 'count') {
      pen.fillStyle = COLORS.green;
      pen.font = `800 ${Math.round(H * 0.45)}px 'Noto Sans KR', sans-serif`;
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.fillText(String(view.n), W / 2, H / 2);
      return;
    }
    const { targets } = view;
    const n = targets.length;
    const lo = Math.min(...targets.map(x => x.midi)) - 2;
    const hi = Math.max(...targets.map(x => x.midi)) + 2;
    const { y, left, right, clamp } = grid(lo, hi, 2, W, H, ratio);
    const x = units => left + (units / n) * (W - left - right);
    const band = tunables.band / 100;
    // Where the round is now, in notes: through the guide at its pace, on the first note while waiting for the voice,
    // through the singing at the singing pace.
    const at = view.phase === 'guide' ? (t - view.start) / tunables.guideSeconds
      : view.phase === 'wait' ? 0
        : view.phase === 'sing' ? (t - view.singStart) / tunables.noteSeconds : null;
    targets.forEach((target, i) => {
      const judged = view.judged?.notes[i];
      pen.fillStyle = judged ? (judged.hit ? COLORS.hit : COLORS.miss) : at !== null && Math.floor(at) === i ? COLORS.now : COLORS.bar;
      pen.fillRect(x(i) + 2 * ratio, y(target.midi + band), x(i + 1) - x(i) - 4 * ratio, y(target.midi - band) - y(target.midi + band));
    });
    // The voice over the bars, from the singing phase; an octave off its bar is drawn on it, dashed and pale.
    for (let i = 1; i < view.frames.length; i++) {
      const a = view.frames[i - 1];
      const b = view.frames[i];
      if (a.midi === null || b.midi === null || Math.abs(a.midi - b.midi) > 2) continue;
      const target = targets[Math.min(n - 1, Math.max(0, Math.floor(b.t / tunables.noteSeconds)))];
      const from = shownMidi(a.midi, target.midi);
      const to = shownMidi(b.midi, target.midi);
      const folded = from.folded || to.folded;
      pen.setLineDash(folded ? [3 * ratio, 6 * ratio] : []);
      pen.strokeStyle = !folded && Math.abs(b.midi - target.midi) <= band ? COLORS.green : COLORS.voice;
      pen.beginPath(); pen.moveTo(x(a.t / tunables.noteSeconds), clamp(from.midi)); pen.lineTo(x(b.t / tunables.noteSeconds), clamp(to.midi)); pen.stroke();
    }
    pen.setLineDash([]);
    if (at !== null && at >= 0 && at <= n) {
      pen.strokeStyle = COLORS.ink;
      pen.lineWidth = 1.5 * ratio;
      pen.beginPath(); pen.moveTo(x(at), 4 * ratio); pen.lineTo(x(at), H - 4 * ratio); pen.stroke();
    }
  }

  function loop() {
    advance(now());
    draw();
    if (running) frame = requestAnimationFrame(loop);
  }

  /** The round's piano notes (from the bank once fetched); null when they cannot be had. */
  async function loadGuide(targets) {
    try { return await Promise.all(targets.map(target => piano.load(context, target.midi))); } catch { return null; }
  }

  /** Plays the loaded round from `start`, a note every `guideSeconds`, each into the next. */
  function playGuide(loaded, start) {
    loaded.forEach((sample, i) => {
      const at = start + i * tunables.guideSeconds;
      const when = context.currentTime + Math.max(0, at - now());
      const note = context.createBufferSource();
      note.buffer = sample.buffer;
      note.playbackRate.value = sample.playbackRate;
      const { holdUntil, silentAt } = guideEnvelope(i, loaded.length, tunables.guideSeconds);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.7, when);
      gain.gain.setValueAtTime(0.7, when + holdUntil);
      gain.gain.linearRampToValueAtTime(0, when + silentAt);
      note.connect(gain).connect(context.destination);
      note.start(when);
      note.stop(when + silentAt + 0.02);
    });
  }

  return {
    get running() { return running; },

    /** Opens the sound and the microphone, and the stage's canvas. Throws when the microphone cannot be had. */
    async open() {
      context = makeContext();
      if (context.state === 'suspended') await context.resume();
      const stream = await lease.acquire();
      if (!stream) throw new Error('마이크를 열지 못했어요. 다시 시작해 주세요.');
      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 4096;
      samples = new Float32Array(analyser.fftSize);
      source.connect(analyser);
      stage.innerHTML = '<canvas class="drill-canvas" aria-label="목표 음 막대와 내 음높이 선"></canvas><p class="drill-hint" role="status"></p>';
      canvas = stage.querySelector('canvas');
      pen = canvas.getContext('2d');
      hint = stage.querySelector('.drill-hint');
      fit();
      running = true;
      timer = setInterval(sense, SENSE_MS);
      frame = requestAnimationFrame(loop);
    },

    /**
     * Listens for a spoken greeting: `prompt` asks for it, and from the moment the voice starts, `speakSeconds` of
     * readings (a pitch or null) go back to the app as numbers; none when no voice came in `waitVoice` seconds, null
     * when stopped.
     */
    async listenSpeech(prompt) {
      if (!running) return null;
      say(prompt);
      quietUntil = 0;
      recent = [];
      view = { kind: 'speech', waitEnd: now() + tunables.waitVoice, singStart: null, run: [], frames: [], phase: 'wait' };
      return new Promise(resolve => { pending = resolve; });
    },

    /** A line under the stage; the drawing stays. */
    tell(text) { say(text); },

    /**
     * One round: the piano plays it, then the voice is waited for (`waitVoice` seconds) and the round is sung from the
     * moment it starts. The singing's readings (none when no voice came), or null when stopped.
     */
    async runRound(targets) {
      if (!running) return null;
      // The notes are loaded before the round's clock starts: a slow first load used to let them sound all at once.
      const loaded = await loadGuide(targets);
      if (!running) return null;
      say('피아노를 먼저 들어요');
      const start = now() + 0.3;
      const guideEnd = start + targets.length * tunables.guideSeconds;
      quietUntil = guideEnd + PIANO_TAIL;
      const listenAt = quietUntil + DRILL.quietAfter;
      view = { kind: 'round', targets, start, listenAt, waitEnd: listenAt + tunables.waitVoice, length: targets.at(-1).end + tunables.lag, singStart: null, run: [], frames: [], judged: null, phase: 'guide' };
      const done = new Promise(resolve => { pending = resolve; });
      if (loaded) playGuide(loaded, start);
      else say('피아노 소리를 불러오지 못했어요. 막대를 보고 따라 해 주세요.');
      return done;
    },

    /** Fetches a round's piano notes ahead (during the count before it); a failure is met again when it is played. */
    prepare(targets) { if (running) loadGuide(targets); },

    /** The count before the first round: a big number on the stage and a line under it. */
    countIn(n, text) {
      view = { kind: 'count', n };
      say(text);
      draw();
    },

    /** The judged round on its bars (hit green, missed orange) and a line under it. */
    showRound(judged, message) {
      if (!view) return;
      view.judged = judged;
      view.phase = 'shown';
      say(message);
      draw();
    },

    /** Stops everything and lets the microphone go; a round still running ends with null. Safe to call twice. */
    stop() {
      running = false;
      clearInterval(timer);
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      try { source?.disconnect(); } catch { /* already gone */ }
      source = analyser = null;
      lease.release();
      if (context && context.state !== 'closed') context.close().catch(() => {});
      context = null;
      const resolve = pending;
      pending = null;
      resolve?.(null);
    },
  };
}
