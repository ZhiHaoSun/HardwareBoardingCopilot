import { OLED_HEIGHT, OLED_WIDTH } from './dinoEngine';

export type LightShowPattern = 'CHASE' | 'SPARKLE' | 'STROBE' | 'BREATHE';

export const LIGHT_SHOW_PATTERNS: LightShowPattern[] = [
  'CHASE',
  'SPARKLE',
  'STROBE',
  'BREATHE',
];

/**
 * Computes frame-synchronized bulb shine intensity (0..1) for channel 0..3
 * given elapsed time, speed multiplier, and active flash pattern.
 */
export function computeLightShowIntensity(
  channelIndex: number,
  elapsedSec: number,
  speedMultiplier: number,
  pattern: LightShowPattern,
): number {
  const t = elapsedSec * Math.max(0.4, speedMultiplier);

  switch (pattern) {
    case 'CHASE': {
      // Smooth traveling bright flash wave across bulbs 0 -> 1 -> 2 -> 3
      const phase = ((t * 2.2) % 4 + 4) % 4;
      const dist = Math.min(
        Math.abs(phase - channelIndex),
        4 - Math.abs(phase - channelIndex),
      );
      return Math.max(0, 1 - dist * 1.15) ** 1.4;
    }
    case 'SPARKLE': {
      // High-energy shimmering multi-frequency starlight flashes
      const s1 = Math.sin(t * (5.2 + channelIndex * 1.7) + channelIndex * 2.1);
      const s2 = Math.cos(t * (8.4 - channelIndex * 0.9) + channelIndex * 1.3);
      const combined = (s1 * 0.55 + s2 * 0.45 + 1) * 0.5;
      return combined > 0.42 ? Math.min(1, (combined - 0.42) * 1.9) : 0;
    }
    case 'STROBE': {
      // Alternating crisp odd/even multi-color strobe flash
      const step = Math.floor(t * 4.5) % 2;
      return channelIndex % 2 === step ? 1 : 0;
    }
    case 'BREATHE': {
      // Synchronized luminous breathing shimmer with slight phase ripple
      const wave = 0.5 + 0.5 * Math.sin(t * 3.1 - channelIndex * 0.45);
      return wave ** 1.6;
    }
  }
}

/**
 * Renders the live 128x64 OLED Light Show Visualizer directly onto the shared
 * OLED canvas so both the 3D OLED screen and 2D OLED mirror stay frame-synced
 * with the 4 colored flashing 3D bulbs.
 */
export function renderLightShowOled(
  canvas: HTMLCanvasElement,
  elapsedSec: number,
  speedMultiplier: number,
  pattern: LightShowPattern,
  nightMode: boolean,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;

  const bg = nightMode ? '#cffafe' : '#050b14';
  const fg = nightMode ? '#050b14' : '#38bdf8';
  const headerFg = nightMode ? '#050b14' : '#fde047';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);

  // Top 14px yellow OLED header band
  ctx.fillStyle = headerFg;
  ctx.font = 'bold 8px monospace';
  ctx.fillText(`SHOW ${pattern}`, 3, 9);
  ctx.fillText(`${speedMultiplier.toFixed(1)}x`, 104, 9);

  // Divider line
  ctx.fillStyle = fg;
  ctx.fillRect(0, 12, OLED_WIDTH, 1);

  // 4 Live Bulb Intensity Bars (B1..B4)
  const labels = ['B1', 'B2', 'B3', 'B4'];
  const barColors = nightMode
    ? ['#050b14', '#050b14', '#050b14', '#050b14']
    : ['#fbbf24', '#38bdf8', '#f43f5e', '#34d399'];

  for (let i = 0; i < 4; i++) {
    const val = computeLightShowIntensity(i, elapsedSec, speedMultiplier, pattern);
    const x = 10 + i * 29;
    const maxH = 30;
    const barH = Math.max(2, Math.round(val * maxH));

    // Outer frame
    ctx.strokeStyle = fg;
    ctx.strokeRect(x + 0.5, 17.5, 18, maxH + 2);

    // Live filled shine bar
    ctx.fillStyle = barColors[i];
    ctx.fillRect(x + 2, 19 + (maxH - barH), 15, barH);

    // Label below bar
    ctx.fillStyle = val > 0.45 ? barColors[i] : fg;
    ctx.font = 'bold 8px monospace';
    ctx.fillText(labels[i], x + 4, 58);
  }
}
