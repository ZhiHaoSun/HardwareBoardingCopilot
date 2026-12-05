import { getBoardProfile, type BoardId } from '../data/boardProfiles';

export interface ComponentFootprint {
  halfW: number;
  halfD: number;
}

const BOARD_CLEARANCE = 0.14;

const WORKBENCH_MAX_X = 8.5;
const WORKBENCH_MAX_Z = 6.5;

function getBoardHalfBounds(boardId: BoardId): { halfW: number; halfD: number } {
  const profile = getBoardProfile(boardId);
  return {
    halfW: profile.width / 2 + 0.22,
    halfD: profile.length / 2 + 0.22,
  };
}

export function getComponentFootprint(
  baseId: string,
  effectiveId?: string,
): ComponentFootprint {
  switch (baseId) {
    case 'oled-ssd1306':
      return effectiveId === 'oled-sh1106'
        ? { halfW: 0.94, halfD: 0.74 }
        : { halfW: 0.82, halfD: 0.64 };
    case 'buzzer-passive':
      return { halfW: 0.52, halfD: 0.52 };
    case 'led-bulb':
      return { halfW: 0.42, halfD: 0.42 };
    case 'button-tactile':
      return { halfW: 0.5, halfD: 0.5 };
    case 'neopixel-ring':
      return { halfW: 0.72, halfD: 0.72 };
    case 'servo-sg90':
      return { halfW: 0.68, halfD: 0.46 };
    case 'dht22':
      return { halfW: 0.46, halfD: 0.42 };
    case 'ultrasonic-hcsr04':
      return effectiveId === 'vl53l0x-tof'
        ? { halfW: 0.45, halfD: 0.38 }
        : { halfW: 0.65, halfD: 0.4 };
    case 'rotary-encoder':
      return { halfW: 0.5, halfD: 0.5 };
    case 'ldr-sensor':
      return { halfW: 0.45, halfD: 0.4 };
    default:
      return { halfW: 0.55, halfD: 0.55 };
  }
}

export interface ResolvedDragPosition {
  position: [number, number, number];
  blockedByBoard: boolean;
}

/**
 * Resolves a dragged peripheral's target (x, z) position on the workbench plane:
 *  1. Clamps within visible ESD workbench bounds.
 *  2. Enforces a strict non-collision exclusion zone around the ESP32 DevKit V1 PCB,
 *     projecting out along the minimum-penetration axis so the component slides smoothly
 *     along the board's perimeter and can never overlap the board.
 */
export function resolvePeripheralPosition(
  baseId: string,
  effectiveId: string,
  desiredX: number,
  baseY: number,
  desiredZ: number,
  boardId: BoardId = 'esp32',
): ResolvedDragPosition {
  const { halfW, halfD } = getComponentFootprint(baseId, effectiveId);
  const boardBounds = getBoardHalfBounds(boardId);

  let x = Math.max(-WORKBENCH_MAX_X, Math.min(WORKBENCH_MAX_X, desiredX));
  let z = Math.max(-WORKBENCH_MAX_Z, Math.min(WORKBENCH_MAX_Z, desiredZ));

  const forbiddenHalfW = boardBounds.halfW + halfW + BOARD_CLEARANCE;
  const forbiddenHalfD = boardBounds.halfD + halfD + BOARD_CLEARANCE;

  let blockedByBoard = false;

  if (Math.abs(x) < forbiddenHalfW && Math.abs(z) < forbiddenHalfD) {
    blockedByBoard = true;
    const penLeft = x + forbiddenHalfW;
    const penRight = forbiddenHalfW - x;
    const penTop = z + forbiddenHalfD;
    const penBottom = forbiddenHalfD - z;

    const minPen = Math.min(penLeft, penRight, penTop, penBottom);

    if (minPen === penLeft) {
      x = -forbiddenHalfW;
    } else if (minPen === penRight) {
      x = forbiddenHalfW;
    } else if (minPen === penTop) {
      z = -forbiddenHalfD;
    } else {
      z = forbiddenHalfD;
    }
  }

  return {
    position: [Number(x.toFixed(3)), baseY, Number(z.toFixed(3))],
    blockedByBoard,
  };
}

/**
 * Picks a clean, non-colliding workbench position for a newly spawned extra component
 * (for example, when the user asks Gemini to "add another light bulb").
 */
export function findOpenPeripheralPosition(
  baseId: string,
  effectiveId: string,
  baseY: number,
  existingPositions: Array<[number, number, number]>,
  boardId: BoardId = 'esp32',
): [number, number, number] {
  const candidates: Array<[number, number]> = [
    [3.8, 3.15],
    [4.8, 1.85],
    [4.8, 0.45],
    [4.8, -1.2],
    [-3.8, 3.25],
    [-3.8, -0.3],
    [-3.8, -2.85],
    [0.0, 4.15],
    [0.0, -4.15],
    [5.4, 2.9],
    [-5.2, 1.5],
  ];

  for (const [cx, cz] of candidates) {
    const resolved = resolvePeripheralPosition(baseId, effectiveId, cx, baseY, cz, boardId);
    const [rx, , rz] = resolved.position;
    const tooClose = existingPositions.some(
      ([ex, , ez]) => Math.hypot(ex - rx, ez - rz) < 1.15,
    );
    if (!tooClose) {
      return resolved.position;
    }
  }

  return resolvePeripheralPosition(
    baseId,
    effectiveId,
    3.9 + existingPositions.length * 0.45,
    baseY,
    3.2,
    boardId,
  ).position;
}
