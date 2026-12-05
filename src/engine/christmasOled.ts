import { OLED_HEIGHT, OLED_WIDTH } from './dinoEngine';

// Deterministic snowflake seeds for crisp 128x64 winter animation
const SNOWFLAKES = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 19 + 7) % OLED_WIDTH,
  speed: 8 + (i % 5) * 4,
  phase: (i * 11) % OLED_HEIGHT,
  drift: (i % 3) - 1,
}));

/**
 * Renders a festive 128x64 pixel-art Christmas animation on the OLED / S3-BOX LCD:
 *  - Pixel-art Christmas tree with twinkling star & flashing ornaments
 *  - Gently falling snowflakes
 *  - Bouncing musical notes synced to the Jingle Bells Ring Bell melody
 *  - Live lyric banner ("JINGLE BELLS!" / "JINGLE ALL THE WAY!")
 */
export function renderChristmasOled(
  canvas: HTMLCanvasElement,
  elapsedSec: number,
  isPlayingSong: boolean,
  beatIndex: number,
  nightMode: boolean,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = nightMode ? '#d9f2ff' : '#050b14';
  const fg = nightMode ? '#050b14' : '#38e8ff';
  const gold = nightMode ? '#92400e' : '#fbbf24';
  const red = nightMode ? '#991b1b' : '#f87171';
  const green = nightMode ? '#14532d' : '#4ade80';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);

  // Falling snowflakes
  ctx.fillStyle = fg;
  for (const flake of SNOWFLAKES) {
    const sy = Math.floor((flake.phase + elapsedSec * flake.speed) % (OLED_HEIGHT - 14)) + 12;
    const sx =
      (Math.floor(flake.x + Math.sin(elapsedSec * 1.8 + flake.phase) * 3 * flake.drift) +
        OLED_WIDTH) %
      OLED_WIDTH;
    ctx.fillRect(sx, sy, 2, 2);
  }

  // Header lyric banner
  ctx.font = 'bold 8px monospace';
  const lyric = !isPlayingSong
    ? 'MERRY XMAS!'
    : beatIndex < 6
      ? 'JINGLE BELLS!'
      : 'JINGLE ALL THE WAY!';
  ctx.fillStyle = isPlayingSong ? gold : fg;
  ctx.fillText(lyric, 4, 9);
  ctx.fillStyle = fg;
  ctx.fillRect(0, 12, OLED_WIDTH, 1);

  // Pixel-art Christmas Tree (left-center at x = 28)
  const cx = 28;
  // Tree trunk
  ctx.fillStyle = gold;
  ctx.fillRect(cx - 3, 52, 6, 8);

  // 3 Layered pine tiers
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
    const lit = isPlayingSong ? (beatIndex + idx) % 2 === 0 : (Math.floor(elapsedSec * 2) + idx) % 2 === 0;
    ctx.fillStyle = lit ? col : fg;
    ctx.fillRect(ox, oy, 2, 2);
  });

  // Right Side: Animated Ring Bell & Music Notes + Beat Visualizer
  const pulse = isPlayingSong ? Math.abs(Math.sin(elapsedSec * 12)) : 0.25;
  const bellX = 86;
  const bellY = 26 - Math.round(pulse * 3);

  // Little pixel Bell icon
  ctx.fillStyle = gold;
  ctx.fillRect(bellX - 4, bellY, 8, 2);
  ctx.fillRect(bellX - 6, bellY + 2, 12, 7);
  ctx.fillRect(bellX - 8, bellY + 9, 16, 2);
  ctx.fillStyle = red;
  ctx.fillRect(bellX - 2, bellY + 11, 4, 2);

  // Floating Musical Notes when playing
  if (isPlayingSong) {
    const n1Y = 24 - Math.round(((elapsedSec * 18) % 10));
    const n2Y = 30 - Math.round((((elapsedSec * 18) + 5) % 10));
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
      ? beatIndex % 3 === i || beatIndex === 10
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

  // Ground snow bank
  ctx.fillStyle = fg;
  ctx.fillRect(0, 61, OLED_WIDTH, 3);
}
