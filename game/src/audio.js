// audio.js — synthesized rink sound with WebAudio, no audio files:
// granite clacks layered with a noise crack, the rumble of a sliding
// stone pitched by its speed, brush hiss while sweeping, a crowd that
// rises for big shots, and a soft chime when an end is scored.
// M toggles everything (master gain).

export class RinkAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.master = null;
    this.noiseBuffer = null;
    this.sweepGain = null;
    this.slideGain = null;
    this.slideFilter = null;
    // Ambient music (N toggles it; M still mutes everything).
    this.musicOn = true;
    this.musicGain = null;
    this.musicTimer = null;
    this.chordIndex = 0;
    this.nextChordAt = 0;
    this.nextPluckAt = 0;
  }

  ensureContext() {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 1 : 0;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        // Slightly brown noise: less harsh for rumble and crowd beds.
        const white = Math.random() * 2 - 1;
        last = (last + 0.04 * white) / 1.04;
        data[i] = last * 3.2;
      }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    // First user interaction creates the context — music starts here.
    if (this.musicOn) this.startMusic();
    return this.ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.master) {
      this.master.gain.linearRampToValueAtTime(
        this.enabled ? 1 : 0, this.ctx.currentTime + 0.08);
    }
    if (!this.enabled) {
      this.setSweeping(false);
      this.setSlide(0);
    }
    return this.enabled;
  }

  noiseSource() {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    return source;
  }

  // Granite on granite: a pitched ring plus a short noise crack, both
  // scaled by closing speed. Big hits get a low thock underneath.
  clack(strength) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const level = Math.min(0.55, 0.07 + strength / 620);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1750 + Math.random() * 650, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.08);
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.14);

    const crack = this.noiseSource();
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'highpass';
    crackFilter.frequency.value = 2400;
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(level * 0.7, t);
    crackGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    crack.connect(crackFilter).connect(crackGain).connect(this.master);
    crack.start(t);
    crack.stop(t + 0.07);

    if (strength > 150) {
      const thock = ctx.createOscillator();
      const thockGain = ctx.createGain();
      thock.type = 'sine';
      thock.frequency.setValueAtTime(190, t);
      thock.frequency.exponentialRampToValueAtTime(85, t + 0.16);
      thockGain.gain.setValueAtTime(Math.min(0.4, strength / 900), t);
      thockGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      thock.connect(thockGain).connect(this.master);
      thock.start(t);
      thock.stop(t + 0.22);
    }
  }

  // Release: a soft whoosh as the stone leaves the hand.
  release() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const source = this.noiseSource();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(500, t);
    filter.frequency.exponentialRampToValueAtTime(1500, t + 0.16);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.06, t + 0.07);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t);
    source.stop(t + 0.34);
  }

  // Sliding rumble: looped low noise whose gain and pitch follow speed.
  // Call every frame with speed01 in 0..1; 0 silences it.
  setSlide(speed01) {
    if (!this.enabled) speed01 = 0;
    const ctx = speed01 > 0 ? this.ensureContext() : this.ctx;
    if (!ctx) return;
    if (speed01 > 0 && !this.slideGain) {
      const source = this.noiseSource();
      this.slideFilter = ctx.createBiquadFilter();
      this.slideFilter.type = 'lowpass';
      this.slideFilter.frequency.value = 420;
      this.slideGain = ctx.createGain();
      this.slideGain.gain.value = 0;
      source.connect(this.slideFilter).connect(this.slideGain).connect(this.master);
      source.start();
    }
    if (this.slideGain) {
      const target = Math.min(0.11, speed01 * 0.13);
      this.slideGain.gain.linearRampToValueAtTime(target, ctx.currentTime + 0.09);
      this.slideFilter.frequency.linearRampToValueAtTime(
        260 + speed01 * 620, ctx.currentTime + 0.09);
    }
  }

  // Brush hiss while sweeping, brighter the harder the pair works.
  setSweeping(on, intensity = 1) {
    if (!this.enabled) on = false;
    const ctx = on ? this.ensureContext() : this.ctx;
    if (!ctx) return;
    if (on && !this.sweepGain) {
      const source = this.noiseSource();
      this.sweepFilter = ctx.createBiquadFilter();
      this.sweepFilter.type = 'bandpass';
      this.sweepFilter.frequency.value = 2700;
      this.sweepFilter.Q.value = 0.65;
      this.sweepGain = ctx.createGain();
      this.sweepGain.gain.value = 0;
      source.connect(this.sweepFilter).connect(this.sweepGain).connect(this.master);
      source.start();
    }
    if (this.sweepGain) {
      this.sweepGain.gain.linearRampToValueAtTime(
        on ? 0.028 + intensity * 0.03 : 0, ctx.currentTime + 0.1);
      if (this.sweepFilter) {
        this.sweepFilter.frequency.linearRampToValueAtTime(
          2300 + intensity * 900, ctx.currentTime + 0.1);
      }
    }
  }

  // Crowd swell: a band-passed noise bed that rises and falls, with a
  // scatter of hand-claps on top. intensity 0..1.
  cheer(intensity = 0.6) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const source = this.noiseSource();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950;
    filter.Q.value = 0.45;
    const gain = ctx.createGain();
    const peak = 0.05 + intensity * 0.13;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.35);
    gain.gain.exponentialRampToValueAtTime(peak * 0.55, t + 1.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.2 + intensity);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t);
    source.stop(t + 3.4);

    const claps = Math.round(6 + intensity * 22);
    for (let i = 0; i < claps; i++) {
      const at = t + 0.15 + Math.random() * 1.5;
      const clap = this.noiseSource();
      const clapFilter = ctx.createBiquadFilter();
      clapFilter.type = 'bandpass';
      clapFilter.frequency.value = 1500 + Math.random() * 900;
      clapFilter.Q.value = 2.2;
      const clapGain = ctx.createGain();
      clapGain.gain.setValueAtTime(0.03 + Math.random() * 0.045, at);
      clapGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
      clap.connect(clapFilter).connect(clapGain).connect(this.master);
      clap.start(at);
      clap.stop(at + 0.09);
    }
  }

  // Short UI tick for menu choices.
  uiClick() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    gain.gain.setValueAtTime(0.035, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  scoreChime(good) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = good ? [523.25, 659.25, 783.99, 1046.5] : [392, 329.63, 261.63];
    notes.forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.13;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.065, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  // ---- ambient music -----------------------------------------------------
  // A slow pad chord progression with sparse piano-like plucks, all
  // synthesized, mixed far under the rink sounds so it never competes
  // with a clack. Chords change every 8 seconds; a scheduler tick keeps
  // the next chord and pluck queued a little ahead of the clock.
  static CHORDS = [
    [110.0, 164.81, 261.63, 329.63], // A minor add9 colour
    [87.31, 174.61, 261.63, 349.23], // F major
    [130.81, 196.0, 329.63, 392.0], // C major
    [98.0, 196.0, 293.66, 392.0], // G major
  ];
  static PLUCKS = [440.0, 523.25, 587.33, 659.25, 783.99, 880.0];

  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (this.musicOn) {
      this.ensureContext();
      this.startMusic();
    } else {
      this.stopMusic();
    }
    return this.musicOn;
  }

  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    if (!this.musicGain) {
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0;
      const warmth = this.ctx.createBiquadFilter();
      warmth.type = 'lowpass';
      warmth.frequency.value = 1400;
      this.musicGain.connect(warmth).connect(this.master);
    }
    const t = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.linearRampToValueAtTime(0.42, t + 2.5);
    this.nextChordAt = t + 0.1;
    this.nextPluckAt = t + 1.6;
    const tick = () => this.scheduleMusic();
    tick();
    this.musicTimer = setInterval(tick, 700);
  }

  stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx && this.musicGain) {
      const t = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(t);
      this.musicGain.gain.linearRampToValueAtTime(0, t + 0.8);
    }
  }

  scheduleMusic() {
    if (!this.ctx || !this.musicOn) return;
    const now = this.ctx.currentTime;
    while (this.nextChordAt < now + 2) {
      const chord = RinkAudio.CHORDS[this.chordIndex % RinkAudio.CHORDS.length];
      this.chordIndex++;
      this.padChord(chord, this.nextChordAt, 8.6);
      this.nextChordAt += 8;
    }
    while (this.nextPluckAt < now + 2) {
      // Sparse: a note every few seconds, sometimes a soft echo a third up.
      const notes = RinkAudio.PLUCKS;
      const freq = notes[Math.floor(Math.random() * notes.length)];
      this.pluck(freq, this.nextPluckAt);
      if (Math.random() < 0.3) this.pluck(freq * 1.25, this.nextPluckAt + 0.42, 0.55);
      this.nextPluckAt += 2.4 + Math.random() * 2.6;
    }
  }

  padChord(freqs, at, dur) {
    const ctx = this.ctx;
    for (const freq of freqs) {
      for (const detune of [-4, 4]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.016, at + 2.2);
        gain.gain.setValueAtTime(0.016, at + dur - 2.4);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        osc.connect(gain).connect(this.musicGain);
        osc.start(at);
        osc.stop(at + dur + 0.1);
      }
    }
  }

  pluck(freq, at, level = 1) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.032 * level, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.9);
    osc.connect(gain).connect(this.musicGain);
    osc.start(at);
    osc.stop(at + 2);
  }
}
