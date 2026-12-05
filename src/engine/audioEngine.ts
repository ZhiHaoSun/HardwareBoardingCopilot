/**
 * Web Audio API synthesizer for the Passive/Active Piezo Buzzer ("Ring Bell").
 * Produces a retro square-wave jump chirp (660 Hz -> 880 Hz, 90 ms) and milestone arpeggio.
 */
export interface JingleNote {
  freq: number; // Hz
  durMs: number; // Sound duration
  gapMs: number; // Pause before next note
}

// Classic ~4.8-second "Jingle bells, jingle bells, jingle all the way!" melody (E5-G5-C5-D5-E5)
export const JINGLE_BELLS_MELODY: JingleNote[] = [
  { freq: 659, durMs: 210, gapMs: 70 }, // Jin-
  { freq: 659, durMs: 210, gapMs: 70 }, // gle
  { freq: 659, durMs: 440, gapMs: 110 }, // bells,
  { freq: 659, durMs: 210, gapMs: 70 }, // jin-
  { freq: 659, durMs: 210, gapMs: 70 }, // gle
  { freq: 659, durMs: 440, gapMs: 110 }, // bells,
  { freq: 659, durMs: 210, gapMs: 70 }, // jin-
  { freq: 784, durMs: 210, gapMs: 70 }, // gle
  { freq: 523, durMs: 300, gapMs: 65 }, // all
  { freq: 587, durMs: 160, gapMs: 60 }, // the
  { freq: 659, durMs: 680, gapMs: 120 }, // way!
];

class PiezoAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private melodyTimers: number[] = [];

  public stopMelody() {
    for (const id of this.melodyTimers) {
      window.clearTimeout(id);
    }
    this.melodyTimers = [];
  }

  /**
   * Plays the ~4.8s Jingle Bells chorus through the Web Audio piezo synthesizer
   * while invoking `onBeat(noteIndex)` on every note so 3D acoustic rings,
   * OLED Christmas animation, and Red/Green/Gold bulbs dance in exact sync!
   */
  public playJingleBells(
    onBeat?: (noteIndex: number) => void,
    onDone?: () => void,
    activeBuzzer = false,
  ) {
    this.stopMelody();
    const ctx = this.ensureContext();
    let offsetMs = 0;

    JINGLE_BELLS_MELODY.forEach((note, idx) => {
      const startTimer = window.setTimeout(() => {
        onBeat?.(idx);
        if (!this.muted) {
          const audioCtx = ctx || this.ensureContext();
          if (audioCtx) {
            const now = audioCtx.currentTime;
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'square';
            osc.frequency.setValueAtTime(activeBuzzer ? 2200 : note.freq, now);
            const durSec = note.durMs / 1000;
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(0.075, now + 0.012);
            gain.gain.setValueAtTime(0.065, now + Math.max(0.02, durSec - 0.03));
            gain.gain.exponentialRampToValueAtTime(0.001, now + durSec);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(now);
            osc.stop(now + durSec + 0.01);
          }
        }
      }, offsetMs);
      this.melodyTimers.push(startTimer);
      offsetMs += note.durMs + note.gapMs;
    });

    const endTimer = window.setTimeout(() => {
      this.melodyTimers = [];
      onDone?.();
    }, offsetMs + 80);
    this.melodyTimers.push(endTimer);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock() {
    this.ensureContext();
  }

  /**
   * Plays the signature Dino jump chirp: 660 Hz -> 880 Hz square wave over 90 ms.
   * If `activeBuzzer` is true (swapped Active 3.3V Buzzer), plays a fixed-pitch 2400 Hz beep.
   */
  public playJumpChirp(activeBuzzer = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'square';
    if (activeBuzzer) {
      osc.frequency.setValueAtTime(2200, now);
    } else {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.085);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /**
   * Plays a cheerful 2-note score milestone chime (every 100 points).
   */
  public playMilestoneChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [880, 1318.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + i * 0.09;
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.06, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.085);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.09);
    });
  }

  /**
   * Plays a short descending buzz on collision / game over.
   */
  public playGameOver() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.22);

    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }
}

export const piezoAudio = new PiezoAudioEngine();
