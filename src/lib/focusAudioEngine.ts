/**
 * Zero-dependency Web Audio API engine for the Focus Study Vault.
 * Synthesizes soothing Brown Noise, Soft Rain, and a resonant Temple Bell / Chime alarm
 * completely client-side with zero external audio files.
 */

export type AmbientSoundMode = 'off' | 'brown_noise' | 'soft_rain' | 'rainy_library';

class FocusAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private dropletTimer: number | null = null;
  private mode: AmbientSoundMode = 'off';
  private volume = 0.35;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getMode(): AmbientSoundMode {
    return this.mode;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0.05, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.12);
    }
  }

  public stopAmbient(): void {
    if (this.dropletTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.dropletTimer);
      this.dropletTimer = null;
    }
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeNodes = [];
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.masterGain = null;
    }
    this.mode = 'off';
  }

  public setAmbientMode(nextMode: AmbientSoundMode, volume?: number): void {
    if (typeof volume === 'number') {
      this.volume = Math.max(0.05, Math.min(1, volume));
    }
    if (this.mode === nextMode) return;
    this.stopAmbient();
    if (nextMode === 'off') return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(Math.max(0.05, this.volume), ctx.currentTime + 0.6);
    master.connect(ctx.destination);
    this.masterGain = master;
    this.mode = nextMode;

    if (nextMode === 'brown_noise') {
      this.startBrownNoise(ctx, master);
    } else if (nextMode === 'soft_rain') {
      this.startSoftRain(ctx, master);
    } else if (nextMode === 'rainy_library') {
      this.startRainyLibrary(ctx, master);
    }
  }

  private startBrownNoise(ctx: AudioContext, dest: GainNode): void {
    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);

    for (let channel = 0; channel < 2; channel++) {
      const output = buffer.getChannelData(channel);
      let lastOut = 0.0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 2.8;
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(320, ctx.currentTime);
    lowpass.Q.setValueAtTime(0.7, ctx.currentTime);

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'lowshelf';
    warmth.frequency.setValueAtTime(120, ctx.currentTime);
    warmth.gain.setValueAtTime(3.5, ctx.currentTime);

    source.connect(lowpass);
    lowpass.connect(warmth);
    warmth.connect(dest);
    source.start();

    this.activeNodes.push(source, lowpass, warmth);
  }

  private startSoftRain(ctx: AudioContext, dest: GainNode): void {
    // Layer 1: Gentle distant rain wash (filtered pink noise)
    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);

    for (let channel = 0; channel < 2; channel++) {
      const output = buffer.getChannelData(channel);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
        b6 = white * 0.115926;
      }
    }

    const washSource = ctx.createBufferSource();
    washSource.buffer = buffer;
    washSource.loop = true;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(950, ctx.currentTime);
    bandpass.Q.setValueAtTime(0.45, ctx.currentTime);

    const softRollOff = ctx.createBiquadFilter();
    softRollOff.type = 'lowpass';
    softRollOff.frequency.setValueAtTime(2400, ctx.currentTime);

    const washGain = ctx.createGain();
    washGain.gain.setValueAtTime(0.85, ctx.currentTime);

    washSource.connect(bandpass);
    bandpass.connect(softRollOff);
    softRollOff.connect(washGain);
    washGain.connect(dest);
    washSource.start();

    this.activeNodes.push(washSource, bandpass, softRollOff, washGain);

    // Layer 2: Soft organic raindrop pings on glass/leaves
    if (typeof window !== 'undefined') {
      this.dropletTimer = window.setInterval(() => {
        if (!this.ctx || !this.masterGain || this.mode !== 'soft_rain') return;
        if (Math.random() > 0.55) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const dropGain = this.ctx.createGain();
        const freq = 900 + Math.random() * 1400;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.65, now + 0.07);

        dropGain.gain.setValueAtTime(0.0001, now);
        dropGain.gain.linearRampToValueAtTime(0.035 + Math.random() * 0.03, now + 0.008);
        dropGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

        osc.connect(dropGain);
        dropGain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.1);
      }, 280);
    }
  }

  /**
   * Exclusive Patron soundscape ("Rainy Library"):
   * Layers gentle window-pane rain with warm muffled wooden-library room tone
   * and occasional soft paper/fireplace warmth — 100% Web Audio API.
   */
  private startRainyLibrary(ctx: AudioContext, dest: GainNode): void {
    // Layer 1: Warm library room hush (low-passed brown noise)
    const brownSize = ctx.sampleRate * 4;
    const brownBuf = ctx.createBuffer(2, brownSize, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = brownBuf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < brownSize; i++) {
        const white = Math.random() * 2 - 1;
        out[i] = ((last + 0.018 * white) / 1.018) * 2.1;
        last = out[i] / 2.1;
      }
    }
    const roomSrc = ctx.createBufferSource();
    roomSrc.buffer = brownBuf;
    roomSrc.loop = true;

    const roomLowpass = ctx.createBiquadFilter();
    roomLowpass.type = 'lowpass';
    roomLowpass.frequency.setValueAtTime(220, ctx.currentTime);

    const roomGain = ctx.createGain();
    roomGain.gain.setValueAtTime(0.65, ctx.currentTime);

    roomSrc.connect(roomLowpass);
    roomLowpass.connect(roomGain);
    roomGain.connect(dest);
    roomSrc.start();

    // Layer 2: Distant rain against tall library windows (muffled pink noise)
    const rainSize = ctx.sampleRate * 4;
    const rainBuf = ctx.createBuffer(2, rainSize, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = rainBuf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < rainSize; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.065;
        b6 = w * 0.115926;
      }
    }
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = rainBuf;
    rainSrc.loop = true;

    const windowFilter = ctx.createBiquadFilter();
    windowFilter.type = 'bandpass';
    windowFilter.frequency.setValueAtTime(680, ctx.currentTime);
    windowFilter.Q.setValueAtTime(0.65, ctx.currentTime);

    const rainGain = ctx.createGain();
    rainGain.gain.setValueAtTime(0.75, ctx.currentTime);

    rainSrc.connect(windowFilter);
    windowFilter.connect(rainGain);
    rainGain.connect(dest);
    rainSrc.start();

    this.activeNodes.push(roomSrc, roomLowpass, roomGain, rainSrc, windowFilter, rainGain);

    // Layer 3: Subtle muted raindrop taps on glass pane
    if (typeof window !== 'undefined') {
      this.dropletTimer = window.setInterval(() => {
        if (!this.ctx || !this.masterGain || this.mode !== 'rainy_library') return;
        if (Math.random() > 0.4) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const freq = 520 + Math.random() * 680;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.09);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.02 + Math.random() * 0.018, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.12);
      }, 420);
    }
  }

  /**
   * Plays a serene harmonic temple-bell / singing-bowl chime cadence when a focus session finishes.
   */
  public playTempleBellAlarm(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const strikeTimes = [0, 1.35, 2.7];
    const partials = [
      { freq: 432, amp: 0.24, decay: 2.8 },
      { freq: 864, amp: 0.1, decay: 1.9 },
      { freq: 1296, amp: 0.055, decay: 1.4 },
      { freq: 216, amp: 0.12, decay: 3.1 },
    ];

    strikeTimes.forEach((offset, strikeIdx) => {
      const start = ctx.currentTime + offset;
      const strikeScale = strikeIdx === 2 ? 1.05 : 0.85;

      partials.forEach((p) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(p.amp * strikeScale, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + p.decay);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + p.decay + 0.08);
      });
    });
  }

  public dispose(): void {
    this.stopAmbient();
  }
}

export const focusAudioEngine = new FocusAudioEngine();
