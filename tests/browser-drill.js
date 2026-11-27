// A manual check of src/drill-runner.js in a real browser: the microphone is replaced by a tone that follows a
// script, so one round can be run without singing. See tests/browser-drill.html for the modes.
import { createDrillRunner } from '../src/drill-runner.js';
import { DRILL, roundTargets, judgeRound } from '../src/drill.js';

const MODES = { sing: 1, late: 3.5, bleed: null, octave: 1 };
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
  const targets = roundTargets(67, 'five');
  const { context, tone, level } = window.voice;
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
