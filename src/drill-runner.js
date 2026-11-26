// The pitch practice while it runs: the microphone read every 40 ms, the piano playing the round first, a count-in,
// then the round sung against its bars, drawn on a canvas in #drill-stage. It keeps no sound: only the readings of the
// singing phase go back to the app, as { t, midi } numbers, and src/drill.js judges them.
import { DRILL } from './drill.js';
import { detectPitch, frequencyToMidi } from './pitch.js';
import { koreanNote } from './notes.js';
import { PianoBank } from './piano.js';
import { MicrophoneLease } from './capture.js';

const SENSE_MS = 40;
// The piano's own tail after its last note, before the quiet margin starts counting.
const PIANO_TAIL = 0.4;
const COLORS = { ink: '#183e3b', green: '#246c62', muted: '#8a9b96', grid: '#e7ede8', bar: 'rgba(36,108,98,.16)', now: 'rgba(36,108,98,.32)', hit: 'rgba(36,108,98,.55)', miss: 'rgba(196,122,58,.35)', voice: '#9bb3ad' };

/** A reading: the middle of the last three, so one octave slip does not move it; silence clears them. */
export function smoothReading(recent, midi) {
  if (!Number.isFinite(midi)) return { recent: [], midi: null };
  const next = [...recent, midi].slice(-3);
  return { recent: next, midi: [...next].sort((a, b) => a - b)[Math.floor(next.length / 2)] };
}

/** While the piano plays, and for a moment after, the microphone hears it: nothing is read then. */
export const quietAt = (quietUntil, t) => t < quietUntil + DRILL.quietAfter;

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

  /** Where the round is at time t: 'guide', 'count', 'sing', then 'done' (the frames go back to the app). */
  function advance(t) {
    if (!view || view.phase === 'shown' || view.phase === 'done') return;
    const phase = t < view.guideEnd ? 'guide' : t < view.countEnd ? 'count' : t < view.singEnd ? 'sing' : 'done';
    view.phase = phase;
    if (phase === 'guide') say('피아노를 먼저 들어요');
    else if (phase === 'count') say(`준비… ${Math.max(1, Math.ceil((view.countEnd - t) / tunables.beatSeconds))}`);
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
    if (view?.phase === 'sing') view.frames.push({ t: t - view.countEnd, midi });
  }

  function draw() {
    if (!pen) return;
    const t = now();
    const W = canvas.width;
    const H = canvas.height;
    const ratio = globalThis.devicePixelRatio || 1;
    pen.clearRect(0, 0, W, H);
    if (!view) return;
    const { targets } = view;
    const n = targets.length;
    const lo = Math.min(...targets.map(x => x.midi)) - 2;
    const hi = Math.max(...targets.map(x => x.midi)) + 2;
    const left = 46 * ratio;
    const right = 10 * ratio;
    const y = midi => 8 * ratio + ((hi - midi) / (hi - lo)) * (H - 16 * ratio);
    const x = units => left + (units / n) * (W - left - right);
    const band = tunables.band / 100;
    pen.font = `${10 * ratio}px 'Noto Sans KR', sans-serif`;
    pen.textAlign = 'right';
    pen.textBaseline = 'middle';
    for (let midi = Math.ceil(lo); midi <= hi; midi++) {
      pen.strokeStyle = COLORS.grid;
      pen.lineWidth = ratio;
      pen.beginPath(); pen.moveTo(left, y(midi)); pen.lineTo(W - right, y(midi)); pen.stroke();
      if ((midi - Math.ceil(lo)) % 2 === 0) { pen.fillStyle = COLORS.muted; pen.fillText(koreanNote(midi), left - 6 * ratio, y(midi)); }
    }
    // Where the round is now, in notes: through the guide at its pace, through the singing at the singing pace.
    const at = view.phase === 'guide' ? (t - view.start) / tunables.guideSeconds
      : view.phase === 'sing' ? (t - view.countEnd) / tunables.noteSeconds : null;
    targets.forEach((target, i) => {
      const judged = view.judged?.notes[i];
      pen.fillStyle = judged ? (judged.hit ? COLORS.hit : COLORS.miss) : at !== null && Math.floor(at) === i ? COLORS.now : COLORS.bar;
      pen.fillRect(x(i) + 2 * ratio, y(target.midi + band), x(i + 1) - x(i) - 4 * ratio, y(target.midi - band) - y(target.midi + band));
    });
    // The voice over the bars, from the singing phase.
    pen.lineCap = 'round';
    pen.lineWidth = 4 * ratio;
    const clamp = midi => Math.min(H - 2 * ratio, Math.max(2 * ratio, y(midi)));
    for (let i = 1; i < view.frames.length; i++) {
      const a = view.frames[i - 1];
      const b = view.frames[i];
      if (a.midi === null || b.midi === null || Math.abs(a.midi - b.midi) > 2) continue;
      const target = targets[Math.min(n - 1, Math.max(0, Math.floor(b.t / tunables.noteSeconds)))];
      pen.strokeStyle = Math.abs(b.midi - target.midi) <= band ? COLORS.green : COLORS.voice;
      pen.beginPath(); pen.moveTo(x(a.t / tunables.noteSeconds), clamp(a.midi)); pen.lineTo(x(b.t / tunables.noteSeconds), clamp(b.midi)); pen.stroke();
    }
    if (at !== null && at >= 0 && at <= n) {
      pen.strokeStyle = COLORS.ink;
      pen.lineWidth = 1.5 * ratio;
      pen.beginPath(); pen.moveTo(x(at), 4 * ratio); pen.lineTo(x(at), H - 4 * ratio); pen.stroke();
    }
    if (view.phase === 'count') {
      pen.fillStyle = COLORS.ink;
      pen.textAlign = 'center';
      pen.font = `800 ${34 * ratio}px 'Noto Sans KR', sans-serif`;
      pen.fillText(String(Math.max(1, Math.ceil((view.countEnd - t) / tunables.beatSeconds))), W / 2, H / 2);
    }
  }

  function loop() {
    advance(now());
    draw();
    if (running) frame = requestAnimationFrame(loop);
  }

  /** Plays the round on the piano from `start`, a note every `guideSeconds`; missing samples leave it silent. */
  async function playGuide(targets, start) {
    try {
      const loaded = await Promise.all(targets.map(target => piano.load(context, target.midi)));
      loaded.forEach((sample, i) => {
        const at = start + i * tunables.guideSeconds;
        const when = context.currentTime + Math.max(0, at - now());
        const note = context.createBufferSource();
        note.buffer = sample.buffer;
        note.playbackRate.value = sample.playbackRate;
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.7, when);
        gain.gain.setValueAtTime(0.7, when + tunables.guideSeconds * 0.8);
        gain.gain.linearRampToValueAtTime(0, when + tunables.guideSeconds);
        note.connect(gain).connect(context.destination);
        note.start(when);
        note.stop(when + tunables.guideSeconds + 0.02);
      });
    } catch { say('피아노 소리를 불러오지 못했어요. 막대를 보고 따라 해 주세요.'); }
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

    /** One round: the piano plays it, a count-in, then it is sung. The singing's readings, or null when stopped. */
    async runRound(targets) {
      if (!running) return null;
      say('피아노를 먼저 들어요');
      const start = now() + 0.3;
      const guideEnd = start + targets.length * tunables.guideSeconds;
      const countEnd = guideEnd + tunables.countIn * tunables.beatSeconds;
      view = { targets, start, guideEnd, countEnd, singEnd: countEnd + targets.at(-1).end + tunables.lag, frames: [], judged: null, phase: 'guide' };
      quietUntil = guideEnd + PIANO_TAIL;
      const done = new Promise(resolve => { pending = resolve; });
      playGuide(targets, start);
      return done;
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
