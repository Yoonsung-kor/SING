// A manual check of src/drill-runner.js in a real browser: the microphone is replaced by a tone that follows a
// script, so one round (or the spoken greeting) can be run without singing. See tests/browser-drill.html for the modes.
import { createDrillRunner } from '../src/drill-runner.js';
import { DRILL, roundTargets, judgeRound, speechPitch, speechStartTop } from '../src/drill.js';

const MODES = { sing: 1, late: 3.5, bleed: null, octave: 1, speech: 1 };
const asked = new URLSearchParams(location.search).get('mode');
const mode = asked in MODES ? asked : 'sing';
const hz = midi => 440 * 2 ** ((midi - 69) / 12);

navigator.mediaDevices.getUserMedia = async () => {
  const context = new AudioContext();
  const tone = context.createOscillator();
  tone.type = 'triangle';
  const level = context.createGain();
  level.gain.value = 0;
  const out = context.createMediaStreamDestination();
  tone.connect(level).connect(out);
  tone.start();
  window.voice = { context, tone, level };
  return out.stream;
};

document.getElementById('go').addEventListener('click', async () => {
  const summary = document.getElementById('summary');
  const runner = createDrillRunner({ stage: document.getElementById('drill-stage') });
  await runner.open();
  const { context, tone, level } = window.voice;
  if (mode === 'speech') {
    // A speaking voice around A2 (45), gliding a semitone up and down, from a second after listening starts, for 2.5 s.
    const from = context.currentTime + MODES.speech;
    for (let i = 0; i < 13; i++) tone.frequency.setValueAtTime(hz(i % 2 ? 45.5 : 44.5), from + i * 0.2);
    level.gain.setValueAtTime(0.3, from);
    level.gain.setValueAtTime(0, from + 2.5);
    const asked = performance.now();
    const readings = await runner.listenSpeech("평소 말하듯 '안녕하세요'를 두 번 말해 주세요");
    const speech = speechPitch(readings);
    window.result = { mode, speech, top: speech === null ? null : speechStartTop(speech, 'five'), readings: readings.length, seconds: Math.round((performance.now() - asked) / 100) / 10 };
    summary.textContent = JSON.stringify(window.result);
    runner.stop();
    return;
  }
  const targets = roundTargets(67, 'five');
  // The runner starts the piano 0.3 s after runRound and listens 0.7 s after it ends; the singer starts some time
  // after that (MODES), or only the piano leaks in (bleed).
  const guideAt = context.currentTime + 0.3;
  const listenAt = guideAt + targets.length * DRILL.guideSeconds + 0.4 + DRILL.quietAfter;
  const singAt = listenAt + (MODES[mode] ?? 0);
  const shift = mode === 'octave' ? -12 : 0;
  const steps = mode === 'bleed'
    ? targets.map((target, i) => [guideAt + i * DRILL.guideSeconds, target.midi])
    : targets.map(target => [singAt + target.start, target.midi + shift]);
  for (const [at, midi] of steps) { tone.frequency.setValueAtTime(hz(midi), at); level.gain.setValueAtTime(0.3, at); }
  const last = mode === 'bleed' ? guideAt + targets.length * DRILL.guideSeconds : singAt + targets.at(-1).end;
  level.gain.setValueAtTime(0, last);
  const asked = performance.now();
  const frames = await runner.runRound(targets);
  const judged = judgeRound(targets, frames, 'five');
  runner.showRound(judged, `${judged.total}음 중 ${judged.hits}음 맞았어요`);
  window.result = { mode, hits: judged.hits, octaveBelow: judged.octaveBelow, frames: frames.length, voiced: frames.filter(frame => frame.midi !== null).length, seconds: Math.round((performance.now() - asked) / 100) / 10 };
  summary.textContent = JSON.stringify(window.result);
  runner.stop();
});
