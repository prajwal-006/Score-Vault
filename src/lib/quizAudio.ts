/**
 * Subtle Web Audio API feedback synthesizer for quizzes and mock test sessions.
 * Uses a single lazy-initialized AudioContext with soft envelopes and low-pass
 * filtering so correct-answer chimes and countdown pulses feel calm and crisp.
 */

const MUTE_STORAGE_KEY = 'sv_quiz_audio_muted';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isQuizAudioMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setQuizAudioMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Subtle warm ascending two-tone harmonic chime for a correct answer (C5 -> G5).
 */
export function playCorrectFeedback(muted = isQuizAudioMuted()): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, start: now, duration: 0.15, peak: 0.05 }, // C5
      { freq: 783.99, start: now + 0.075, duration: 0.22, peak: 0.045 }, // G5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, note.start);

      gain.gain.setValueAtTime(0.0001, note.start);
      gain.gain.linearRampToValueAtTime(note.peak, note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, note.start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(note.start);
      osc.stop(note.start + note.duration + 0.02);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

/**
 * Subtle low-passed soft descending tone for an incorrect answer (E4 -> B3).
 */
export function playIncorrectFeedback(muted = isQuizAudioMuted()): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(329.63, now); // E4
    osc.frequency.exponentialRampToValueAtTime(246.94, now + 0.16); // B3

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(720, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.23);
  } catch {
    // Ignore audio context restrictions
  }
}

/**
 * Soft, non-jarring low-passed pulse for countdown timer milestone and final-seconds alerts.
 */
export function playCountdownPulseFeedback(
  intensity: 'warning' | 'urgent' = 'warning',
  muted = isQuizAudioMuted()
): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const pulses =
      intensity === 'urgent'
        ? [
            { freq: 523.25, start: now, duration: 0.11, peak: 0.04 },
            { freq: 587.33, start: now + 0.12, duration: 0.12, peak: 0.035 },
          ]
        : [{ freq: 440, start: now, duration: 0.14, peak: 0.038 }];

    for (const pulse of pulses) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(pulse.freq, pulse.start);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(680, pulse.start);

      gain.gain.setValueAtTime(0.0001, pulse.start);
      gain.gain.linearRampToValueAtTime(pulse.peak, pulse.start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, pulse.start + pulse.duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(pulse.start);
      osc.stop(pulse.start + pulse.duration + 0.02);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

/**
 * Gentle three-note triad chime when completing a quiz or practice sprint.
 */
export function playQuizCompleteFeedback(muted = isQuizAudioMuted()): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const triad = [523.25, 659.25, 783.99]; // C5 - E5 - G5
    triad.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.055, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  } catch {
    // Ignore audio context restrictions
  }
}
