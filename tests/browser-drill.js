// A manual check of src/drill-runner.js in a real browser: the microphone is replaced by a tone that follows a
// script, so one round can be run without singing. See tests/browser-drill.html for the two modes.
import { createDrillRunner } from '../src/drill-runner.js';
import { DRILL, roundTargets, judgeRound } from '../src/drill.js';

const mode = new URLSearchParams(location.search).get('mode') === 'bleed' ? 'bleed' : 'sing';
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
  // The runner starts the piano 0.3 s after runRound; singing follows the guide and the count-in.
  const guideAt = context.currentTime + 0.3;
  const singAt = guideAt + targets.length * DRILL.guideSeconds + DRILL.countIn * DRILL.beatSeconds + 0.1;
  const steps = mode === 'bleed'
    ? targets.map((target, i) => [guideAt + i * DRILL.guideSeconds, target.midi])
    : targets.map(target => [singAt + target.start, target.midi]);
  for (const [at, midi] of steps) { tone.frequency.setValueAtTime(hz(midi), at); level.gain.setValueAtTime(0.3, at); }
  const last = mode === 'bleed' ? guideAt + targets.length * DRILL.guideSeconds : singAt + targets.at(-1).end;
  level.gain.setValueAtTime(0, last);
  const frames = await runner.runRound(targets);
  const judged = judgeRound(targets, frames, 'five');
  runner.showRound(judged, `${judged.total}음 중 ${judged.hits}음 맞았어요`);
  window.result = { mode, hits: judged.hits, frames: frames.length, voiced: frames.filter(frame => frame.midi !== null).length };
  summary.textContent = JSON.stringify(window.result);
  runner.stop();
});
