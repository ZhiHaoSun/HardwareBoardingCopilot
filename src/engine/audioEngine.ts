/**
 * Web Audio API synthesizer for the Passive/Active Piezo Buzzer ("Ring Bell").
 * Produces a retro square-wave jump chirp (660 Hz -> 880 Hz, 90 ms) and milestone arpeggio.
 */
export interface JingleNote {
  freq: number; // Hz
  durMs: number; // Sound duration
  gapMs: number; // Pause before next note
}

export type SongTheme = 'christmas' | 'birthday' | 'stars' | 'celebration' | 'music';

export interface MelodyConfig {
  title: string;
  idleBanner: string;
  lyricA: string;
  lyricB: string;
  theme: SongTheme;
  notes: JingleNote[];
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

export const DEFAULT_JINGLE_SONG: MelodyConfig = {
  title: 'Jingle Bells',
  idleBanner: 'MERRY XMAS!',
  lyricA: 'JINGLE BELLS!',
  lyricB: 'JINGLE ALL THE WAY!',
  theme: 'christmas',
  notes: JINGLE_BELLS_MELODY,
};

// Classic "Happy Birthday to You" melody in C major (G4-A4-C5-B4 / G4-A4-D5-C5 / G4-G5-E5-C5-B4-A4 / F5-E5-C5-D5-C5)
export const HAPPY_BIRTHDAY_SONG: MelodyConfig = {
  title: 'Happy Birthday',
  idleBanner: 'HAPPY B-DAY!',
  lyricA: 'HAPPY BIRTHDAY!',
  lyricB: 'TO YOU!!',
  theme: 'birthday',
  notes: [
    { freq: 392, durMs: 190, gapMs: 55 }, // Hap-
    { freq: 392, durMs: 140, gapMs: 55 }, // py
    { freq: 440, durMs: 360, gapMs: 65 }, // birth-
    { freq: 392, durMs: 360, gapMs: 65 }, // day
    { freq: 523, durMs: 360, gapMs: 65 }, // to
    { freq: 494, durMs: 640, gapMs: 110 }, // you,
    { freq: 392, durMs: 190, gapMs: 55 }, // Hap-
    { freq: 392, durMs: 140, gapMs: 55 }, // py
    { freq: 440, durMs: 360, gapMs: 65 }, // birth-
    { freq: 392, durMs: 360, gapMs: 65 }, // day
    { freq: 587, durMs: 360, gapMs: 65 }, // to
    { freq: 523, durMs: 640, gapMs: 110 }, // you,
    { freq: 392, durMs: 190, gapMs: 55 }, // Hap-
    { freq: 392, durMs: 140, gapMs: 55 }, // py
    { freq: 784, durMs: 360, gapMs: 65 }, // birth-
    { freq: 659, durMs: 360, gapMs: 65 }, // day
    { freq: 523, durMs: 340, gapMs: 65 }, // dear
    { freq: 494, durMs: 340, gapMs: 65 }, // friend,
    { freq: 440, durMs: 520, gapMs: 110 }, // ...
    { freq: 698, durMs: 190, gapMs: 55 }, // Hap-
    { freq: 698, durMs: 140, gapMs: 55 }, // py
    { freq: 659, durMs: 360, gapMs: 65 }, // birth-
    { freq: 523, durMs: 360, gapMs: 65 }, // day
    { freq: 587, durMs: 360, gapMs: 65 }, // to
    { freq: 523, durMs: 720, gapMs: 120 }, // you!
  ],
};

/**
 * Extracts a playable MelodyConfig from custom MicroPython or Arduino C++ firmware
 * if the user (or Gemini Copilot) edits the song notes directly in code.
 */
export function parseMelodyFromCode(code: string): MelodyConfig | null {
  const src = String(code || '');
  const notes: JingleNote[] = [];

  // 1. MicroPython tuple/list of (freq, dur, gap) or (freq, dur)
  const pyMatches = src.matchAll(/\(\s*(\d{2,4})\s*,\s*(\d{2,4})(?:\s*,\s*(\d{1,4}))?\s*\)/g);
  for (const m of pyMatches) {
    const freq = Number(m[1]);
    const durMs = Number(m[2]);
    const gapMs = m[3] ? Number(m[3]) : 70;
    if (freq >= 100 && freq <= 4000 && durMs >= 50 && durMs <= 2000) {
      notes.push({ freq, durMs, gapMs: Math.min(400, Math.max(20, gapMs)) });
    }
  }

  // 2. Arduino C++ parallel arrays (FREQ[], DUR[], optional GAP[])
  if (notes.length < 4) {
    notes.length = 0;
    const freqArr = src.match(/(?:FREQ|NOTES|MELODY)\w*\s*\[\s*\d*\s*\]\s*=\s*\{([^}]+)\}/i);
    const durArr = src.match(/(?:DUR|DURATION|LENGTH)\w*\s*\[\s*\d*\s*\]\s*=\s*\{([^}]+)\}/i);
    const gapArr = src.match(/(?:GAP|PAUSE)\w*\s*\[\s*\d*\s*\]\s*=\s*\{([^}]+)\}/i);
    if (freqArr) {
      const freqs = freqArr[1].split(',').map((s) => Number(s.trim())).filter((n) => n >= 100 && n <= 4000);
      const durs = durArr
        ? durArr[1].split(',').map((s) => Number(s.trim())).filter((n) => n >= 40 && n <= 2000)
        : [];
      const gaps = gapArr
        ? gapArr[1].split(',').map((s) => Number(s.trim())).filter((n) => n >= 10 && n <= 500)
        : [];
      for (let i = 0; i < freqs.length; i++) {
        notes.push({
          freq: freqs[i],
          durMs: durs[i] || 240,
          gapMs: gaps[i] || 70,
        });
      }
    }
  }

  if (notes.length < 4) return null;

  const lower = src.toLowerCase();
  if (lower.includes('birthday') || lower.includes('b-day') || lower.includes('bday')) {
    return {
      title: 'Happy Birthday',
      idleBanner: 'HAPPY B-DAY!',
      lyricA: 'HAPPY BIRTHDAY!',
      lyricB: 'TO YOU!!',
      theme: 'birthday',
      notes: notes.slice(0, 48),
    };
  }
  if (lower.includes('twinkle') || lower.includes('star')) {
    return {
      title: 'Twinkle Star',
      idleBanner: 'TWINKLE STAR',
      lyricA: 'TWINKLE TWINKLE',
      lyricB: 'LITTLE STAR!',
      theme: 'stars',
      notes: notes.slice(0, 48),
    };
  }
  if (lower.includes('jingle') || lower.includes('xmas') || lower.includes('christmas')) {
    return {
      ...DEFAULT_JINGLE_SONG,
      notes: notes.slice(0, 48),
    };
  }
  return {
    title: 'Custom Melody',
    idleBanner: 'MELODY READY',
    lyricA: 'NOW PLAYING',
    lyricB: 'CUSTOM SONG!',
    theme: 'music',
    notes: notes.slice(0, 48),
  };
}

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
   * Plays any custom note sequence through the Web Audio piezo synthesizer
   * while invoking `onBeat(noteIndex)` on every note so 3D acoustic rings,
   * OLED/LCD animation, Light Bulbs, and NeoPixel Ring dance in exact sync!
   */
  public playMelody(
    notes: JingleNote[],
    onBeat?: (noteIndex: number) => void,
    onDone?: () => void,
    activeBuzzer = false,
  ) {
    this.stopMelody();
    const list = notes && notes.length > 0 ? notes : JINGLE_BELLS_MELODY;
    const ctx = this.ensureContext();
    let offsetMs = 0;

    list.forEach((note, idx) => {
      const freq = Math.min(4000, Math.max(80, Number(note.freq) || 440));
      const durMs = Math.min(1800, Math.max(50, Number(note.durMs) || 220));
      const gapMs = Math.min(500, Math.max(20, Number(note.gapMs) || 65));
      const startTimer = window.setTimeout(() => {
        onBeat?.(idx);
        if (!this.muted) {
          const audioCtx = ctx || this.ensureContext();
          if (audioCtx) {
            const now = audioCtx.currentTime;
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'square';
            osc.frequency.setValueAtTime(activeBuzzer ? 2200 : freq, now);
            const durSec = durMs / 1000;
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
      offsetMs += durMs + gapMs;
    });

    const endTimer = window.setTimeout(() => {
      this.melodyTimers = [];
      onDone?.();
    }, offsetMs + 80);
    this.melodyTimers.push(endTimer);
  }

  public playJingleBells(
    onBeat?: (noteIndex: number) => void,
    onDone?: () => void,
    activeBuzzer = false,
  ) {
    this.playMelody(JINGLE_BELLS_MELODY, onBeat, onDone, activeBuzzer);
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
