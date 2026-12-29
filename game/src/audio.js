// audio.js — synthesized rink sound with WebAudio: granite clacks, the brush
// hiss of sweeping, and a soft chime when an end is scored. No audio files.

export class RinkAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.sweepGain = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (!this.enabled) this.setSweeping(false);
    return this.enabled;
  }

  // Granite on granite: a short filtered click, louder for harder hits.
  clack(strength) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const level = Math.min(0.5, 0.08 + strength / 700);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1900 + Math.random() * 500, t);
    osc.frequency.exponentialRampToValueAtTime(700, t + 0.07);
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  release() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(180, t + 0.18);
    gain.gain.setValueAtTime(0.05, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  // Continuous brush hiss while sweeping: looped filtered noise.
  setSweeping(on) {
    if (!this.enabled) on = false;
    const ctx = on ? this.ensureContext() : this.ctx;
    if (!ctx) return;
    if (on && !this.sweepGain) {
      const len = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 2600;
      filter.Q.value = 0.7;
      this.sweepGain = ctx.createGain();
      this.sweepGain.gain.value = 0;
      source.connect(filter).connect(this.sweepGain).connect(ctx.destination);
      source.start();
      this.sweepSource = source;
    }
    if (this.sweepGain) {
      this.sweepGain.gain.linearRampToValueAtTime(on ? 0.045 : 0, ctx.currentTime + 0.12);
    }
  }

  scoreChime(good) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = good ? [523.25, 659.25, 783.99] : [392, 329.63];
    notes.forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.13;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.07, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.55);
    });
  }
}
