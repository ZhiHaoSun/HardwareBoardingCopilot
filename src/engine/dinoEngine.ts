/**
 * 128x64 Monochrome OLED Chrome T-Rex Dino Runner Engine.
 * Renders directly onto an offscreen HTMLCanvasElement that feeds BOTH:
 *   1. The 3D OLED mesh's THREE.CanvasTexture
 *   2. An optional crisp 2D OLED mirror widget in the HUD
 */

export interface DinoTelemetry {
  score: number;
  highScore: number;
  isJumping: boolean;
  jumpProgress: number; // 0..1 while airborne, 0 on ground
  isGameOver: boolean;
  nightMode: boolean;
  milestoneFlash: number; // 0..1 decaying pulse on every 100 pts
}

export interface DinoCallbacks {
  onJump?: () => void;
  onMilestone?: (score: number) => void;
  onGameOver?: (score: number) => void;
}

interface Cactus {
  x: number;
  w: number;
  h: number;
  variant: 0 | 1 | 2;
}

interface Cloud {
  x: number;
  y: number;
}

// 12x13 pixel-art T-Rex bitmap (2 run frames)
const DINO_SPRITE_A = [
  '......######',
  '.....##.####',
  '.....#######',
  '.....#######',
  '.....####...',
  '....#######.',
  '#..######...',
  '##.#######..',
  '##########..',
  '.########...',
  '..######....',
  '..##...#....',
  '..###..##...',
];

const DINO_SPRITE_B = [
  '......######',
  '.....##.####',
  '.....#######',
  '.....#######',
  '.....####...',
  '....#######.',
  '#..######...',
  '##.#######..',
  '##########..',
  '.########...',
  '..######....',
  '...#..##....',
  '...##.###...',
];

const CACTUS_SMALL = [
  '..##..',
  '..##.#',
  '#.##.#',
  '#.##.#',
  '######',
  '..##..',
  '..##..',
  '..##..',
  '..##..',
];

const CACTUS_TALL = [
  '...##...',
  '...##..#',
  '#..##..#',
  '#..##..#',
  '#..##..#',
  '####..##',
  '...####.',
  '...##...',
  '...##...',
  '...##...',
  '...##...',
  '...##...',
];

export const OLED_WIDTH = 128;
export const OLED_HEIGHT = 64;
const GROUND_Y = 54;
const DINO_X = 14;
const DINO_W = 12;
const DINO_H = 13;

export class ChromeDinoEngine {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private dinoY = 0; // Height above ground (0 = grounded)
  private dinoVy = 0;
  private readonly gravity = 195;
  private readonly jumpVelocity = 76;

  private cacti: Cactus[] = [];
  private clouds: Cloud[] = [
    { x: 42, y: 14 },
    { x: 96, y: 20 },
  ];
  private groundOffset = 0;
  private frameTimer = 0;
  private legToggle = false;
  private scoreFloat = 0;
  private lastMilestone = 0;

  public score = 0;
  public highScore = 0;
  public isGameOver = false;
  public speedMultiplier = 1.0;
  public nightMode = false;
  public milestoneFlash = 0;
  public active = false;

  private callbacks: DinoCallbacks = {};

  constructor(callbacks: DinoCallbacks = {}) {
    this.callbacks = callbacks;
    this.canvas = document.createElement('canvas');
    this.canvas.width = OLED_WIDTH;
    this.canvas.height = OLED_HEIGHT;
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context for OLED Dino engine.');
    }
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;
    this.reset(false);
    this.render();
  }

  public setCallbacks(callbacks: DinoCallbacks) {
    this.callbacks = callbacks;
  }

  public reset(keepHighScore = true) {
    this.dinoY = 0;
    this.dinoVy = 0;
    this.cacti = [{ x: 118, w: 6, h: 9, variant: 0 }];
    this.groundOffset = 0;
    this.scoreFloat = 0;
    this.score = 0;
    this.lastMilestone = 0;
    this.isGameOver = false;
    this.milestoneFlash = 0;
    if (!keepHighScore) {
      this.highScore = 0;
    }
    this.render();
  }

  public triggerJump(): boolean {
    if (this.isGameOver) {
      this.reset(true);
      return true;
    }
    if (this.dinoY <= 0.5) {
      this.dinoVy = this.jumpVelocity;
      this.dinoY = 0.6;
      this.callbacks.onJump?.();
      return true;
    }
    return false;
  }

  public step(dtSeconds: number): DinoTelemetry {
    const dt = Math.min(dtSeconds, 0.05);

    if (this.milestoneFlash > 0) {
      this.milestoneFlash = Math.max(0, this.milestoneFlash - dt * 1.6);
    }

    if (!this.active) {
      this.render();
      return this.getTelemetry();
    }

    if (this.isGameOver) {
      this.render();
      return this.getTelemetry();
    }

    const baseSpeed = (56 + Math.min(48, this.score * 0.08)) * this.speedMultiplier;

    // Physics update for Dino jump arc (~380ms airborne)
    if (this.dinoY > 0 || this.dinoVy !== 0) {
      this.dinoY += this.dinoVy * dt;
      this.dinoVy -= this.gravity * dt;
      if (this.dinoY <= 0) {
        this.dinoY = 0;
        this.dinoVy = 0;
      }
    }

    // Scroll ground & clouds
    this.groundOffset = (this.groundOffset + baseSpeed * dt) % 16;
    for (const cloud of this.clouds) {
      cloud.x -= baseSpeed * 0.18 * dt;
      if (cloud.x < -16) {
        cloud.x = OLED_WIDTH + 8 + Math.random() * 24;
        cloud.y = 10 + Math.floor(Math.random() * 14);
      }
    }

    // Advance & spawn cacti
    for (const c of this.cacti) {
      c.x -= baseSpeed * dt;
    }
    this.cacti = this.cacti.filter((c) => c.x + c.w > -4);

    const rightmost = this.cacti.reduce((max, c) => Math.max(max, c.x), 0);
    if (this.cacti.length === 0 || OLED_WIDTH - rightmost > 44 + Math.random() * 34) {
      const variant = (Math.random() > 0.55 ? 1 : 0) as 0 | 1;
      this.cacti.push({
        x: OLED_WIDTH + 6,
        w: variant === 1 ? 8 : 6,
        h: variant === 1 ? 12 : 9,
        variant,
      });
    }

    // Run leg animation
    this.frameTimer += dt;
    if (this.frameTimer > 0.09) {
      this.frameTimer = 0;
      this.legToggle = !this.legToggle;
    }

    // Score & 100-pt milestones
    this.scoreFloat += dt * 16 * this.speedMultiplier;
    const nextScore = Math.floor(this.scoreFloat);
    if (nextScore > this.score) {
      this.score = nextScore;
      if (this.score > this.highScore) {
        this.highScore = this.score;
      }
      const milestoneBucket = Math.floor(this.score / 100);
      if (milestoneBucket > this.lastMilestone && this.score >= 100) {
        this.lastMilestone = milestoneBucket;
        this.milestoneFlash = 1.0;
        this.callbacks.onMilestone?.(this.score);
      }
    }

    // Forgiving hitbox collision check
    const dinoLeft = DINO_X + 2;
    const dinoRight = DINO_X + DINO_W - 2;
    const dinoBottom = GROUND_Y - Math.round(this.dinoY);
    for (const c of this.cacti) {
      const cLeft = c.x + 1;
      const cRight = c.x + c.w - 1;
      const cTop = GROUND_Y - c.h + 2;
      if (dinoRight > cLeft && dinoLeft < cRight && dinoBottom > cTop) {
        this.isGameOver = true;
        this.callbacks.onGameOver?.(this.score);
        break;
      }
    }

    this.render();
    return this.getTelemetry();
  }

  public getTelemetry(): DinoTelemetry {
    return {
      score: this.score,
      highScore: this.highScore,
      isJumping: this.dinoY > 0.5,
      jumpProgress: Math.min(1, this.dinoY / 16),
      isGameOver: this.isGameOver,
      nightMode: this.nightMode,
      milestoneFlash: this.milestoneFlash,
    };
  }

  private drawBitmap(sprite: string[], x: number, y: number, color: string) {
    this.ctx.fillStyle = color;
    const rx = Math.round(x);
    const ry = Math.round(y);
    for (let row = 0; row < sprite.length; row++) {
      const line = sprite[row];
      for (let col = 0; col < line.length; col++) {
        if (line[col] === '#') {
          this.ctx.fillRect(rx + col, ry + row, 1, 1);
        }
      }
    }
  }

  public render() {
    const ctx = this.ctx;
    // Classic dual-color SSD1306 OLED palette (yellow top band + cyan main band)
    // Night mode inverts the OLED display!
    const bg = this.nightMode ? '#cffafe' : '#050b14';
    const fg = this.nightMode ? '#050b14' : '#38bdf8';
    const headerFg = this.nightMode ? '#050b14' : '#fde047';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);

    // Top 14px SSD1306 Yellow Status Band
    ctx.fillStyle = headerFg;
    ctx.font = 'bold 8px monospace';
    const modeLabel = this.active ? 'PLAY' : 'IDLE';
    ctx.fillText(`ESP32 ${modeLabel}`, 3, 9);
    const scoreStr = String(this.score).padStart(4, '0');
    const hiStr = `HI ${String(this.highScore).padStart(4, '0')}`;
    ctx.fillText(`${hiStr} ${scoreStr}`, 56, 9);

    // Divider line
    ctx.fillStyle = fg;
    ctx.fillRect(0, 12, OLED_WIDTH, 1);

    // Clouds (and moon in night mode)
    ctx.fillStyle = fg;
    for (const cloud of this.clouds) {
      ctx.fillRect(Math.round(cloud.x), Math.round(cloud.y), 10, 2);
      ctx.fillRect(Math.round(cloud.x) + 2, Math.round(cloud.y) - 1, 6, 1);
    }
    if (this.nightMode) {
      ctx.fillRect(108, 17, 4, 4);
      ctx.fillStyle = bg;
      ctx.fillRect(110, 17, 2, 2);
      ctx.fillStyle = fg;
    }

    // Scrolling ground + pebbles
    ctx.fillRect(0, GROUND_Y, OLED_WIDTH, 1);
    for (let x = -Math.floor(this.groundOffset); x < OLED_WIDTH; x += 16) {
      ctx.fillRect(x, GROUND_Y + 2, 3, 1);
      ctx.fillRect(x + 8, GROUND_Y + 4, 2, 1);
    }

    // Cacti
    for (const c of this.cacti) {
      const sprite = c.variant === 1 ? CACTUS_TALL : CACTUS_SMALL;
      this.drawBitmap(sprite, c.x, GROUND_Y - c.h, fg);
    }

    // T-Rex Dino
    const sprite = this.dinoY > 0.5 || this.legToggle ? DINO_SPRITE_A : DINO_SPRITE_B;
    this.drawBitmap(sprite, DINO_X, GROUND_Y - DINO_H - this.dinoY, fg);

    // Idle or Game Over banner
    if (!this.active) {
      ctx.fillStyle = bg;
      ctx.fillRect(24, 24, 80, 16);
      ctx.strokeStyle = fg;
      ctx.strokeRect(24.5, 24.5, 79, 15);
      ctx.fillStyle = fg;
      ctx.font = 'bold 8px monospace';
      ctx.fillText('PRESS JUMP', 38, 35);
    } else if (this.isGameOver) {
      ctx.fillStyle = bg;
      ctx.fillRect(28, 22, 72, 18);
      ctx.strokeStyle = fg;
      ctx.strokeRect(28.5, 22.5, 71, 17);
      ctx.fillStyle = fg;
      ctx.font = 'bold 8px monospace';
      ctx.fillText('GAME OVER', 40, 34);
    }
  }
}
