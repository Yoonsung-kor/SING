import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine } from '../src/audio.js';

class Context {
  state = 'running'; sampleRate = 48000;
  currentTime = 0; destination = {};
  createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
  createBufferSource() {
    const source = { playbackRate: {value:1}, started:false, connect(){}, disconnect(){}, start(){this.started=true;}, stop(){} };
    this.source = source;
    return source;
  }
  createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  createAnalyser() { return { fftSize: 4096, getFloatTimeDomainData(samples) { samples.fill(0); }, disconnect() {} }; }
  close() { this.state = 'closed'; return Promise.resolve(); }
}
async function tick() { await new Promise(resolve => setImmediate(resolve)); }
function browserAudio(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  globalThis.AudioContext = Context;
  t.after(() => { delete globalThis.AudioContext; });
}

test('piano reference plays a recorded buffer at the requested tuning and resolves at note end', async t => {
  browserAudio(t);
  const buffer = { duration: 2 };
  const engine = new AudioEngine({ piano: { load: async () => ({ buffer, playbackRate: 2 ** (1 / 12) }) } });
  t.after(() => engine.cancel());
  const played = engine.tone(61);
  await tick();
  const source = engine.context.source;
  assert.equal(source.buffer, buffer);
  assert.equal(source.started, true);
  assert.equal(source.playbackRate.value, 2 ** (1 / 12));
  source.onended();
  assert.equal(await played, true);
});

test('cancelling a reference while its piano sample loads prevents late sound', async t => {
  browserAudio(t);
  let ready;
  const engine = new AudioEngine({ piano: { load: () => new Promise(resolve => { ready = resolve; }) } });
  const played = engine.tone(60);
  await tick();
  const context = engine.context;
  engine.cancel();
  ready({ buffer: {}, playbackRate: 1 });
  assert.equal(await played, false);
  assert.equal(context.source, undefined);
});
