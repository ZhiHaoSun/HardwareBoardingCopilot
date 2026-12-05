import type { ComponentBehavior, ExtraComponentInstance } from './catalog';
import { getBoardProfile, type BoardId } from './boardProfiles';

export type BoardCaseId = 'dino-arcade' | 'bulb-lightshow' | 'jingle-bells';

export interface BoardCasePreset {
  id: BoardCaseId;
  label: string;
  description: string;
  attachedIds: string[];
  extraInstances: ExtraComponentInstance[];
  pinOverrides: Record<string, { primaryPin: string; secondaryPin?: string }>;
  positionOverrides: Record<string, [number, number, number]>;
  behaviorOverrides: Record<string, { behavior: ComponentBehavior; customColor?: string }>;
}

const JINGLE_EXTRA_PINS_BY_BOARD: Record<BoardId, [string, string]> = {
  esp32: ['GPIO13', 'GPIO25'],
  'arduino-uno': ['D6', 'D11'], // Hardware PWM pins avoiding D5 (Red Bulb) and D9 (Ring Bell)
  'esp32-s3-box': ['GPIO13', 'GPIO38'],
};

export const BOARD_CASES: BoardCasePreset[] = [
  {
    id: 'dino-arcade',
    label: 'Dino Arcade',
    description: '128x64 Chrome Dino on OLED with buzzer chirp, jump bulb, and push button.',
    attachedIds: ['oled-ssd1306', 'buzzer-passive', 'led-bulb', 'button-tactile'],
    extraInstances: [],
    pinOverrides: {},
    positionOverrides: {},
    behaviorOverrides: {},
  },
  {
    id: 'bulb-lightshow',
    label: 'Color Light Show',
    description: 'OLED live visualizer driving 4 multi-color shining bulbs with selectable flash modes.',
    attachedIds: ['oled-ssd1306', 'led-bulb', 'button-tactile', 'rotary-encoder'],
    extraInstances: [
      {
        instanceId: 'led-bulb-cyan',
        baseId: 'led-bulb',
        customName: 'Cyan Bulb',
        primaryPin: 'GPIO13',
        behavior: 'flash_wave_2',
        customColor: '#38bdf8',
        slotPosition3D: [3.45, 0.28, 2.15],
      },
      {
        instanceId: 'led-bulb-rose',
        baseId: 'led-bulb',
        customName: 'Rose Bulb',
        primaryPin: 'GPIO25',
        behavior: 'flash_wave_3',
        customColor: '#f43f5e',
        slotPosition3D: [-3.45, 0.28, -1.2],
      },
      {
        instanceId: 'led-bulb-emerald',
        baseId: 'led-bulb',
        customName: 'Emerald Bulb',
        primaryPin: 'GPIO26',
        behavior: 'flash_wave_4',
        customColor: '#34d399',
        slotPosition3D: [-3.45, 0.28, 1.35],
      },
    ],
    pinOverrides: {},
    positionOverrides: {
      'oled-ssd1306': [3.65, 0.25, -1.85],
      'led-bulb': [3.45, 0.28, 0.4],
      'button-tactile': [1.85, 0.16, 3.85],
      'rotary-encoder': [-1.85, 0.24, 3.85],
    },
    behaviorOverrides: {
      'led-bulb': {
        behavior: 'flash_wave_1',
        customColor: '#fbbf24',
      },
    },
  },
  {
    id: 'jingle-bells',
    label: 'Jingle Bells',
    description:
      'Plays a 5-second "Jingle Bells, Jingle All the Way" melody on Ring Bell with Christmas OLED animation and festive flashing bulbs.',
    attachedIds: ['oled-ssd1306', 'buzzer-passive', 'led-bulb', 'button-tactile'],
    extraInstances: [
      {
        instanceId: 'led-bulb-xmas-green',
        baseId: 'led-bulb',
        customName: 'Emerald Xmas Bulb',
        primaryPin: 'GPIO13',
        behavior: 'flash_wave_2',
        customColor: '#22c55e',
        slotPosition3D: [-3.55, 0.28, -0.75],
      },
      {
        instanceId: 'led-bulb-xmas-gold',
        baseId: 'led-bulb',
        customName: 'Gold Xmas Bulb',
        primaryPin: 'GPIO25',
        behavior: 'flash_wave_3',
        customColor: '#fbbf24',
        slotPosition3D: [-3.55, 0.28, 1.45],
      },
    ],
    pinOverrides: {},
    positionOverrides: {
      'oled-ssd1306': [3.65, 0.25, -1.85],
      'buzzer-passive': [3.55, 0.22, 0.3],
      'led-bulb': [3.55, 0.28, 1.9],
      'button-tactile': [1.65, 0.16, 3.8],
    },
    behaviorOverrides: {
      'led-bulb': {
        behavior: 'flash_wave_1',
        customColor: '#ef4444',
      },
    },
  },
];

export function getBoardCasePreset(
  id: BoardCaseId,
  boardId: BoardId = 'esp32',
): BoardCasePreset {
  const base = BOARD_CASES.find((c) => c.id === id) ?? BOARD_CASES[0];
  if (base.id === 'bulb-lightshow') {
    const profile = getBoardProfile(boardId);
    return {
      ...base,
      extraInstances: base.extraInstances.map((inst, idx) => ({
        ...inst,
        primaryPin: profile.lightShowExtraPins[idx] ?? inst.primaryPin,
      })),
    };
  }
  if (base.id === 'jingle-bells') {
    const pins = JINGLE_EXTRA_PINS_BY_BOARD[boardId];
    return {
      ...base,
      extraInstances: base.extraInstances.map((inst, idx) => ({
        ...inst,
        primaryPin: pins[idx] ?? inst.primaryPin,
      })),
    };
  }
  return base;
}
