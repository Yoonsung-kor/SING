// The piano reference note (onboarding's "listen"). The microphone is the pitch practice's own (src/drill-runner.js).
import { PianoBank } from './piano.js';

export class AudioEngine {
  constructor({ piano = new PianoBank() } = {}) {
    this.piano = piano;
    this.generation = 0;
    this.context = null;
    this.cancelPending = null;
    this.playback = null;
  }
  async contextForGesture() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) throw new Error('이 브라우저에서 소리 기능을 지원하지 않아요. Chrome에서 열어 주세요.');
    if (!this.context || this.context.state === 'closed') this.context = new Context();
    if (this.context.state === 'suspended') await this.context.resume();
    return this.context;
  }
  cancel() {
    this.generation++;
    this.cancelPending?.();
    this.cancelPending = null;
    this.playback?.pause();
    this.playback = null;
    if (this.context && this.context.state !== 'closed') this.context.close().catch(() => {});
    this.context = null;
  }
  async tone(midi, duration = 1600) {
    this.cancel();
    const generation = this.generation;
    const context = await this.contextForGesture();
    if (generation !== this.generation) return false;
    let sample;
    try { sample = await this.piano.load(context, midi); }
    catch (error) {
      if (generation !== this.generation) return false;
      this.cancel();
      throw error;
    }
    if (generation !== this.generation) return false;
    const source = context.createBufferSource();
    source.buffer = sample.buffer;
    source.playbackRate.value = sample.playbackRate;
    const volume = context.createGain();
    volume.gain.setValueAtTime(0, context.currentTime);
    volume.gain.linearRampToValueAtTime(0.7, context.currentTime + 0.005);
    volume.gain.setValueAtTime(0.7, context.currentTime + duration / 1000 - 0.3);
    volume.gain.linearRampToValueAtTime(0, context.currentTime + duration / 1000);
    source.connect(volume);
    volume.connect(context.destination);
    return new Promise(resolve => {
      let settled = false;
      const end = () => {
        if (settled) return;
        settled = true;
        source.disconnect();
        volume.disconnect();
        this.cancelPending = null;
        resolve(generation === this.generation);
      };
      source.onended = end;
      this.cancelPending = end;
      source.start();
      source.stop(context.currentTime + duration / 1000 + 0.02);
    });
  }
}

export function microphoneError(error) {
  if (['NotAllowedError', 'SecurityError'].includes(error?.name)) return '마이크 권한이 꺼져 있어요. 주소창의 사이트 설정에서 마이크를 허용한 뒤 다시 시도해 주세요.';
  if (error?.name === 'NotFoundError') return '마이크를 찾지 못했어요. 연결된 마이크가 있는지 확인해 주세요.';
  if (error?.name === 'NotReadableError') return '다른 앱이 마이크를 사용 중일 수 있어요. 통화를 마치거나 마이크 연결을 확인해 주세요.';
  return error?.message || '녹음을 시작하지 못했어요. 연결과 권한을 확인해 주세요.';
}
