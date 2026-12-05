import { OLED_HEIGHT, OLED_WIDTH } from './dinoEngine';
import { DEFAULT_JINGLE_SONG, type MelodyConfig } from './audioEngine';

// Deterministic particle seeds for crisp 128x64 snow / confetti / starfield animations
const PARTICLES = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 19 + 7) % OLED_WIDTH,
  speed: 8 + (i % 5) * 4,
  phase: (i * 11) % OLED_HEIGHT,
  drift: (i % 3) - 1,
}));

/**
 * Renders dynamic 128x64 pixel-art melody animations on the 3D OLED / S3-BOX LCD:
 *  - 'christmas': Falling snowflakes + Christmas tree + twinkling star + bouncing bell
 *  - 'birthday': Floating confetti + 2-tier Birthday Cake + 3 flickering candles + balloon
 *  - 'stars': Twinkling starfield + crescent moon + glowing central star
 *  - 'celebration': Animated pixel fireworks bursts + sparkles + festive trophy
 *  - 'music': Animated 5-bar beat equalizer + bouncing music notes
 */
export function renderChristmasOled(
  canvas: HTMLCanvasElement,
  elapsedSec: number,
  isPlayingSong: boolean,
  beatIndex: number,
  nightMode: boolean,
  song: MelodyConfig = DEFAULT_JINGLE_SONG,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = nightMode ? '#d9f2ff' : '#050b14';
  const fg = nightMode ? '#050b14' : '#38e8ff';
  const gold = nightMode ? '#92400e' : '#fbbf24';
  const red = nightMode ? '#991b1b' : '#f87171';
  const green = nightMode ? '#14532d' : '#4ade80';
  const pink = nightMode ? '#9d174d' : '#f472b6';
  const totalNotes = Math.max(1, song.notes?.length || 11);
  const halfPoint = Math.ceil(totalNotes / 2);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);

  // Background ambient particles (snow / confetti / twinkling stars)
  const palette = [fg, gold, pink, green, red];
  PARTICLES.forEach((p, idx) => {
    if (song.theme === 'stars') {
      const twinkle = Math.floor(elapsedSec * (isPlayingSong ? 6 : 2.5) + idx) % 3 !== 0;
      if (twinkle) {
        ctx.fillStyle = idx % 3 === 0 ? gold : fg;
        ctx.fillRect(p.x, 14 + (p.phase % (OLED_HEIGHT - 18)), idx % 4 === 0 ? 2 : 1, idx % 4 === 0 ? 2 : 1);
      }
      return;
    }
    const sy = Math.floor((p.phase + elapsedSec * p.speed) % (OLED_HEIGHT - 14)) + 12;
    const sx =
      (Math.floor(p.x + Math.sin(elapsedSec * 1.8 + p.phase) * 3 * p.drift) + OLED_WIDTH) %
      OLED_WIDTH;
    ctx.fillStyle =
      song.theme === 'birthday' || song.theme === 'celebration'
        ? palette[idx % palette.length]
        : fg;
    ctx.fillRect(sx, sy, 2, 2);
  });

  // Header lyric banner
  ctx.font = 'bold 8px monospace';
  const lyric = !isPlayingSong
    ? song.idleBanner || 'MELODY READY'
    : beatIndex < halfPoint
      ? song.lyricA || song.title.toUpperCase()
      : song.lyricB || song.title.toUpperCase();
  ctx.fillStyle = isPlayingSong ? gold : fg;
  ctx.fillText(lyric.slice(0, 19), 4, 9);
  ctx.fillStyle = fg;
  ctx.fillRect(0, 12, OLED_WIDTH, 1);

  const cx = 28;

  if (song.theme === 'birthday') {
    // 2-tier Pixel-Art Birthday Cake with Frosting & 3 Flickering Candles
    // Plate
    ctx.fillStyle = fg;
    ctx.fillRect(cx - 20, 56, 40, 2);
    // Bottom tier
    ctx.fillStyle = pink;
    ctx.fillRect(cx - 17, 44, 34, 12);
    // Bottom frosting wave
    ctx.fillStyle = fg;
    ctx.fillRect(cx - 17, 44, 34, 3);
    for (let dx = -15; dx <= 13; dx += 6) {
      ctx.fillRect(cx + dx, 47, 3, 2);
    }
    // Top tier
    ctx.fillStyle = gold;
    ctx.fillRect(cx - 12, 33, 24, 11);
    ctx.fillStyle = red;
    ctx.fillRect(cx - 12, 33, 24, 2);
    // Cake sprinkles synced to beat
    const sprinkleCols = [fg, green, red];
    for (let s = 0; s < 5; s++) {
      ctx.fillStyle = sprinkleCols[(s + beatIndex) % 3];
      ctx.fillRect(cx - 12 + s * 6, 51, 2, 2);
    }
    // 3 Candles + Animated Flickering Flames
    const candleOffsets = [-7, 0, 7];
    candleOffsets.forEach((dx, cIdx) => {
      ctx.fillStyle = cIdx === 1 ? fg : green;
      ctx.fillRect(cx + dx - 1, 24, 2, 9);
      const flicker = Math.floor(elapsedSec * (isPlayingSong ? 12 : 5) + cIdx) % 2 === 0;
      const flameH = isPlayingSong ? (flicker ? 5 : 4) : flicker ? 4 : 3;
      ctx.fillStyle = gold;
      ctx.fillRect(cx + dx - 1, 24 - flameH, 2, flameH);
      ctx.fillStyle = red;
      ctx.fillRect(cx + dx - 1, 22, 2, 2);
    });
  } else if (song.theme === 'stars') {
    // Crescent Moon + Glowing Multi-point Pixel Star
    ctx.fillStyle = gold;
    ctx.fillRect(cx - 10, 22, 10, 22);
    ctx.fillRect(cx - 14, 26, 14, 14);
    ctx.fillStyle = bg;
    ctx.fillRect(cx - 5, 24, 10, 18);
    // Pulsing big star
    const starBig = Math.floor(elapsedSec * (isPlayingSong ? 7 : 3)) % 2 === 0;
    ctx.fillStyle = starBig ? gold : fg;
    ctx.fillRect(cx + 8, 25, 2, 14);
    ctx.fillRect(cx + 2, 31, 14, 2);
    if (starBig) {
      ctx.fillRect(cx + 5, 28, 8, 8);
    }
  } else if (song.theme === 'celebration') {
    // Expanding Pixel Firework Burst
    const burst = ((elapsedSec * (isPlayingSong ? 2.4 : 1.1)) % 1) * 14 + 3;
    const rays: Array<[number, number, string]> = [
      [0, -1, gold],
      [1, -1, pink],
      [1, 0, fg],
      [1, 1, green],
      [0, 1, red],
      [-1, 1, gold],
      [-1, 0, pink],
      [-1, -1, fg],
    ];
    rays.forEach(([rx, ry, col]) => {
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(cx + rx * burst), Math.round(37 + ry * burst), 3, 3);
    });
    ctx.fillStyle = gold;
    ctx.fillRect(cx - 2, 35, 4, 4);
  } else if (song.theme === 'music') {
    // 5-Bar Animated Audio Equalizer on Left
    const barColors = [fg, green, gold, pink, red];
    for (let b = 0; b < 5; b++) {
      const level = isPlayingSong
        ? 0.35 + 0.65 * Math.abs(Math.sin(elapsedSec * (7 + b * 1.4) + beatIndex))
        : 0.2 + 0.25 * Math.abs(Math.sin(elapsedSec * 2.5 + b));
      const h = Math.max(4, Math.round(level * 34));
      ctx.fillStyle = barColors[b];
      ctx.fillRect(8 + b * 9, 56 - h, 6, h);
    }
  } else {
    // Default 'christmas': Pixel-art Christmas Tree (left-center at x = 28)
    ctx.fillStyle = gold;
    ctx.fillRect(cx - 3, 52, 6, 8);

    ctx.fillStyle = green;
    const drawTier = (topY: number, height: number, halfBase: number) => {
      for (let row = 0; row < height; row++) {
        const hw = Math.max(1, Math.round(((row + 1) / height) * halfBase));
        ctx.fillRect(cx - hw, topY + row, hw * 2, 1);
      }
    };
    drawTier(20, 11, 9);
    drawTier(28, 12, 13);
    drawTier(38, 14, 17);

    // Twinkling Tree Top Star
    const starPulse = Math.floor(elapsedSec * (isPlayingSong ? 8 : 3)) % 2 === 0;
    ctx.fillStyle = starPulse ? gold : fg;
    ctx.fillRect(cx - 1, 15, 2, 5);
    ctx.fillRect(cx - 3, 17, 6, 1);

    // Flashing Tree Ornaments synced to beat
    const ornaments: Array<[number, number, string]> = [
      [cx - 4, 27, red],
      [cx + 4, 34, gold],
      [cx - 7, 37, fg],
      [cx + 1, 42, red],
      [cx - 9, 48, gold],
      [cx + 8, 47, red],
    ];
    ornaments.forEach(([ox, oy, col], idx) => {
      const lit = isPlayingSong
        ? (beatIndex + idx) % 2 === 0
        : (Math.floor(elapsedSec * 2) + idx) % 2 === 0;
      ctx.fillStyle = lit ? col : fg;
      ctx.fillRect(ox, oy, 2, 2);
    });
  }

  // Right Side: Animated Icon (Balloon for birthday, Bell for christmas/other) + Music Notes
  const pulse = isPlayingSong ? Math.abs(Math.sin(elapsedSec * 12)) : 0.25;
  const iconX = 86;
  const iconY = 25 - Math.round(pulse * 3);

  if (song.theme === 'birthday') {
    // Bouncing Birthday Balloon
    ctx.fillStyle = pink;
    ctx.fillRect(iconX - 5, iconY, 10, 9);
    ctx.fillRect(iconX - 3, iconY - 2, 6, 13);
    ctx.fillStyle = fg;
    ctx.fillRect(iconX - 2, iconY + 1, 2, 2); // highlight
    ctx.fillStyle = gold;
    ctx.fillRect(iconX, iconY + 11, 1, 6); // string
  } else {
    // Little pixel Ring Bell icon
    ctx.fillStyle = gold;
    ctx.fillRect(iconX - 4, iconY, 8, 2);
    ctx.fillRect(iconX - 6, iconY + 2, 12, 7);
    ctx.fillRect(iconX - 8, iconY + 9, 16, 2);
    ctx.fillStyle = red;
    ctx.fillRect(iconX - 2, iconY + 11, 4, 2);
  }

  // Floating Musical Notes when playing
  if (isPlayingSong) {
    const n1Y = 24 - Math.round((elapsedSec * 18) % 10);
    const n2Y = 30 - Math.round((elapsedSec * 18 + 5) % 10);
    ctx.fillStyle = fg;
    ctx.fillRect(64, n1Y, 2, 7);
    ctx.fillRect(62, n1Y + 5, 4, 3);
    ctx.fillRect(66, n1Y, 3, 2);

    ctx.fillStyle = green;
    ctx.fillRect(108, n2Y, 2, 7);
    ctx.fillRect(106, n2Y + 5, 4, 3);
    ctx.fillRect(110, n2Y, 3, 2);
  }

  // 3 Bulb Beat Indicators (R / G / Y) on bottom right
  const bulbColors = [red, green, gold];
  const labels = ['R', 'G', 'Y'];
  for (let i = 0; i < 3; i++) {
    const bx = 62 + i * 21;
    const active = isPlayingSong
      ? beatIndex % 3 === i || beatIndex === totalNotes - 1
      : Math.floor(elapsedSec * 2) % 3 === i;
    ctx.strokeStyle = bulbColors[i];
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, 44.5, 14, 12);
    if (active) {
      ctx.fillStyle = bulbColors[i];
      ctx.fillRect(bx + 2, 46, 11, 9);
    }
    ctx.fillStyle = active ? bg : bulbColors[i];
    ctx.font = 'bold 7px monospace';
    ctx.fillText(labels[i], bx + 5, 53);
  }

  // Ground bar
  ctx.fillStyle = song.theme === 'birthday' ? pink : fg;
  ctx.fillRect(0, 61, OLED_WIDTH, 3);
}
