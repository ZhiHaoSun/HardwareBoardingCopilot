import type { ActiveComponentView } from '../data/catalog';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';

export interface ComponentPowerItem {
  instanceId: string;
  name: string;
  powerRail: '3V3' | '5V';
  typicalMa: number;
  peakMa: number;
}

export interface PowerBudgetReport {
  boardId: BoardId;
  boardName: string;
  boardBaseMa: number;
  rail3v3Ma: number;
  rail3v3LimitMa: number;
  rail3v3Pct: number;
  rail5vMa: number;
  rail5vLimitMa: number;
  rail5vPct: number;
  totalUsbMa: number;
  usbTotalLimitMa: number;
  totalUsbPct: number;
  status: 'safe' | 'caution' | 'overload';
  warnings: string[];
  breakdown: ComponentPowerItem[];
}

interface BoardPowerLimits {
  baseMa: number;
  rail3v3LimitMa: number;
  rail5vLimitMa: number;
  usbTotalLimitMa: number;
}

const BOARD_POWER_LIMITS: Record<BoardId, BoardPowerLimits> = {
  esp32: {
    baseMa: 85,
    rail3v3LimitMa: 800,
    rail5vLimitMa: 500,
    usbTotalLimitMa: 500,
  },
  'arduino-uno': {
    baseMa: 45,
    rail3v3LimitMa: 50, // Authentic LP2985 3.3V LDO limit on Arduino Uno R3
    rail5vLimitMa: 500,
    usbTotalLimitMa: 500,
  },
  'esp32-s3-box': {
    baseMa: 180, // ESP32-S3 + 2.4" backlit ILI9342C IPS display
    rail3v3LimitMa: 500,
    rail5vLimitMa: 500,
    usbTotalLimitMa: 900, // USB-C 5V source
  },
};

const COMPONENT_CURRENT_MA: Record<string, { typ: number; peak: number }> = {
  'oled-ssd1306': { typ: 20, peak: 28 },
  'oled-sh1106': { typ: 25, peak: 34 },
  'buzzer-passive': { typ: 30, peak: 40 },
  'buzzer-active': { typ: 25, peak: 32 },
  'led-bulb': { typ: 20, peak: 25 },
  'led-ws2812-single': { typ: 45, peak: 60 },
  'button-tactile': { typ: 1, peak: 2 },
  'button-ttp223': { typ: 3, peak: 5 },
  'neopixel-ring': { typ: 220, peak: 480 },
  'sk6812-ring': { typ: 260, peak: 520 },
  'servo-sg90': { typ: 210, peak: 380 },
  'servo-mg90s': { typ: 270, peak: 480 },
  dht22: { typ: 2.5, peak: 3 },
  'bme280-i2c': { typ: 1, peak: 2 },
  'ultrasonic-hcsr04': { typ: 15, peak: 20 },
  'vl53l0x-tof': { typ: 19, peak: 40 },
  'rotary-encoder': { typ: 4, peak: 6 },
  'pot-10k': { typ: 1, peak: 2 },
  'ldr-sensor': { typ: 2, peak: 3 },
  'bh1750-lux': { typ: 1, peak: 2 },
};

export function computePowerBudget(
  attached: ActiveComponentView[],
  boardId: BoardId,
): PowerBudgetReport {
  const profile = getBoardProfile(boardId);
  const limits = BOARD_POWER_LIMITS[boardId];

  let rail3v3Ma = 0;
  let rail5vMa = 0;
  const breakdown: ComponentPowerItem[] = [];

  for (const comp of attached) {
    const draw = COMPONENT_CURRENT_MA[comp.effectiveId] ?? { typ: 15, peak: 25 };
    if (comp.powerRail === '5V') {
      rail5vMa += draw.typ;
    } else {
      rail3v3Ma += draw.typ;
    }
    breakdown.push({
      instanceId: comp.instanceId,
      name: comp.shortName,
      powerRail: comp.powerRail,
      typicalMa: draw.typ,
      peakMa: draw.peak,
    });
  }

  rail3v3Ma = Number(rail3v3Ma.toFixed(1));
  rail5vMa = Number(rail5vMa.toFixed(1));
  const totalUsbMa = Number((limits.baseMa + rail3v3Ma + rail5vMa).toFixed(1));

  const rail3v3Pct = Math.round((rail3v3Ma / limits.rail3v3LimitMa) * 100);
  const rail5vPct = Math.round((rail5vMa / limits.rail5vLimitMa) * 100);
  const totalUsbPct = Math.round((totalUsbMa / limits.usbTotalLimitMa) * 100);

  const warnings: string[] = [];

  if (rail3v3Ma > limits.rail3v3LimitMa) {
    warnings.push(
      boardId === 'arduino-uno'
        ? `Arduino Uno R3 3.3V LDO limit (${limits.rail3v3LimitMa} mA) exceeded (${rail3v3Ma} mA). Use an external 3.3V regulator or power 5V-tolerant parts from the 5V rail.`
        : `${profile.name} 3.3V rail exceeded (${rail3v3Ma} mA / ${limits.rail3v3LimitMa} mA max). Offload high-draw loads to an external supply.`,
    );
  } else if (rail3v3Pct >= 80) {
    warnings.push(
      `3.3V rail is at ${rail3v3Pct}% capacity (${rail3v3Ma} / ${limits.rail3v3LimitMa} mA). Watch for regulator heat.`,
    );
  }

  if (totalUsbMa > limits.usbTotalLimitMa) {
    warnings.push(
      `Total USB draw (${totalUsbMa} mA) exceeds ${limits.usbTotalLimitMa} mA host limit. Power 5V actuators (Servo / NeoPixel) from an external 5V 2A supply with shared GND.`,
    );
  } else if (totalUsbPct >= 80) {
    warnings.push(
      `USB current draw is at ${totalUsbPct}% (${totalUsbMa} / ${limits.usbTotalLimitMa} mA). Peak servo/NeoPixel spikes may trigger brownout resets.`,
    );
  }

  const hasHcSr04 = attached.some((c) => c.effectiveId === 'ultrasonic-hcsr04');
  if (hasHcSr04 && boardId !== 'arduino-uno') {
    warnings.push(
      `5V HC-SR04 ECHO pin advisory on ${profile.logicVoltage} MCU: use a 3.3V-safe HC-SR04P or a 1kΩ / 2kΩ voltage divider.`,
    );
  }

  const hasOverload = rail3v3Ma > limits.rail3v3LimitMa || totalUsbMa > limits.usbTotalLimitMa;
  const hasCaution = !hasOverload && (rail3v3Pct >= 80 || totalUsbPct >= 80 || warnings.length > 0);
  const status: PowerBudgetReport['status'] = hasOverload
    ? 'overload'
    : hasCaution
      ? 'caution'
      : 'safe';

  return {
    boardId,
    boardName: profile.name,
    boardBaseMa: limits.baseMa,
    rail3v3Ma,
    rail3v3LimitMa: limits.rail3v3LimitMa,
    rail3v3Pct,
    rail5vMa,
    rail5vLimitMa: limits.rail5vLimitMa,
    rail5vPct,
    totalUsbMa,
    usbTotalLimitMa: limits.usbTotalLimitMa,
    totalUsbPct,
    status,
    warnings,
    breakdown,
  };
}
