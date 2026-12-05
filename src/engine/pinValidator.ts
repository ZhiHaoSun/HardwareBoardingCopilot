import type { PinCapability } from '../data/esp32Pinout';
import {
  getBoardCandidatePins,
  getBoardProfile,
  type BoardId,
  type BoardPinSpec,
} from '../data/boardProfiles';
import type { ActiveComponentView } from '../data/catalog';

export type ValidationSeverity = 'ok' | 'warning' | 'error';

export interface PinValidationResult {
  valid: boolean;
  severity: ValidationSeverity;
  pinId: string;
  componentId: string;
  title: string;
  message: string;
  suggestedPinId?: string;
  suggestedSecondaryPinId?: string;
  powerRailPinId: string;
  gndPinId: string;
}

export interface AttachedAssignment {
  component: ActiveComponentView;
  primaryPin: string;
  secondaryPin?: string;
}

/**
 * Finds the best available safe pin for a given capability on the selected board,
 * avoiding pins already occupied by other non-I2C peripherals.
 */
export function findNearestSafePin(
  requiredCapability: PinCapability,
  occupiedPins: Set<string>,
  preferredPin?: string,
  boardId: BoardId = 'esp32',
): string {
  const profile = getBoardProfile(boardId);
  if (requiredCapability === 'I2C_SDA') return profile.i2cSdaPin;
  if (requiredCapability === 'I2C_SCL') return profile.i2cSclPin;

  if (preferredPin && !occupiedPins.has(preferredPin)) {
    const spec = profile.pinMap[preferredPin];
    if (
      spec &&
      !spec.inputOnly &&
      !spec.strapping &&
      !spec.uartReserved &&
      spec.capabilities.includes(requiredCapability)
    ) {
      return preferredPin;
    }
  }

  const candidates = getBoardCandidatePins(requiredCapability, boardId);

  for (const pinId of candidates) {
    if (!occupiedPins.has(pinId)) {
      const spec = profile.pinMap[pinId];
      if (spec && spec.capabilities.includes(requiredCapability)) {
        return pinId;
      }
    }
  }

  // Fallback to any free safe general pin on the active board
  for (const pinId of profile.safeGeneralPins) {
    if (!occupiedPins.has(pinId)) {
      return pinId;
    }
  }

  return preferredPin && profile.pinMap[preferredPin]
    ? preferredPin
    : profile.safeGeneralPins[0];
}

export function getOccupiedPinMap(
  attached: AttachedAssignment[],
  excludeInstanceId?: string,
): Map<string, ActiveComponentView[]> {
  const map = new Map<string, ActiveComponentView[]>();
  for (const entry of attached) {
    if (entry.component.instanceId === excludeInstanceId) continue;
    for (const pinId of [entry.primaryPin, entry.secondaryPin]) {
      if (!pinId) continue;
      const existing = map.get(pinId) ?? [];
      existing.push(entry.component);
      map.set(pinId, existing);
    }
  }
  return map;
}

/**
 * Validates wiring a component to a specific header pin on either ESP32 DevKit V1
 * or Arduino Uno R3. Enforces board-specific electrical guardrails:
 *  - Power / GND / Reset rail protection
 *  - Input-Only guardrails (ESP32 GPIO 34, 35, 36, 39)
 *  - Hardware PWM (~) check (Arduino Uno R3 D3, D5, D6, D9, D10, D11)
 *  - ADC capability check (ESP32 ADC1 Wi-Fi safe; Arduino Uno A0–A5)
 *  - UART0 reservation (ESP32 GPIO 1/3; Arduino Uno D0/D1)
 *  - Shared I2C bus (ESP32 GPIO 21/22; Arduino Uno A4/A5)
 *  - Pin conflict detection & 1-click auto-reroute
 */
export function validatePinAssignment(
  component: ActiveComponentView,
  targetPinId: string,
  attached: AttachedAssignment[],
  boardId: BoardId = 'esp32',
): PinValidationResult {
  const profile = getBoardProfile(boardId);
  const pin: BoardPinSpec | undefined = profile.pinMap[targetPinId];
  const powerRailPinId =
    component.powerRail === '5V' ? profile.power5vPin : profile.power3v3Pin;
  const gndPinId = pin?.side === 'left' ? profile.gndLeftPin : profile.gndRightPin;

  const occupiedMap = getOccupiedPinMap(attached, component.instanceId);
  const occupiedNonI2c = new Set<string>();
  for (const [pId, comps] of occupiedMap.entries()) {
    if (!comps.every((c) => c.protocol === 'I2C')) {
      occupiedNonI2c.add(pId);
    }
  }

  const fallbackSafe = findNearestSafePin(
    component.requiredCapability,
    occupiedNonI2c,
    component.primaryPin,
    boardId,
  );

  if (!pin) {
    return {
      valid: false,
      severity: 'error',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: 'Unknown Pin Target',
      message: `Pin "${targetPinId}" does not exist on ${profile.name} (${profile.pinCountLabel}).`,
      suggestedPinId: fallbackSafe,
      powerRailPinId,
      gndPinId,
    };
  }

  // 1. Power / Ground / Reset pins cannot take signal wires
  if (
    pin.capabilities.includes('POWER_3V3') ||
    pin.capabilities.includes('POWER_5V') ||
    pin.capabilities.includes('GND') ||
    pin.capabilities.includes('RESET')
  ) {
    return {
      valid: false,
      severity: 'error',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `Invalid Signal Pin (${pin.label})`,
      message: `${pin.label} is a ${pin.voltage} power/control rail. Power and GND wires are auto-routed separately; connect ${component.shortName}'s signal wire to a digital/analog I/O pin instead.`,
      suggestedPinId: fallbackSafe,
      suggestedSecondaryPinId:
        component.protocol === 'I2C' ? profile.i2cSclPin : component.secondaryPin,
      powerRailPinId,
      gndPinId,
    };
  }

  // 2. Input-Only Guardrail (ESP32 GPIO 34, 35, 36, 39)
  const needsOutput =
    component.requiredCapability === 'GPIO_OUT' ||
    component.requiredCapability === 'PWM' ||
    component.requiredCapability === 'ONE_WIRE' ||
    component.requiredCapability === 'I2C_SDA' ||
    component.requiredCapability === 'I2C_SCL';

  if (pin.inputOnly && needsOutput) {
    return {
      valid: false,
      severity: 'error',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `Electrical Guardrail: ${pin.id} is Input-Only`,
      message: `${pin.id} (${pin.label}) cannot drive ${component.protocol} signals for ${component.shortName} and has no internal pull-up resistor. Auto-reroute to safe ${fallbackSafe}.`,
      suggestedPinId: fallbackSafe,
      suggestedSecondaryPinId:
        component.protocol === 'I2C' ? profile.i2cSclPin : component.secondaryPin,
      powerRailPinId,
      gndPinId,
    };
  }

  // 3. Input-Only warning for Tactile Push Button (lacks internal pull-up)
  if (pin.inputOnly && component.requiredCapability === 'GPIO_IN') {
    return {
      valid: false,
      severity: 'error',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `Missing Internal Pull-Up on ${pin.id}`,
      message: `${pin.id} is input-only and lacks internal pull-up hardware required by ${component.shortName}. Auto-reroute to ${fallbackSafe} to avoid floating triggers.`,
      suggestedPinId: fallbackSafe,
      powerRailPinId,
      gndPinId,
    };
  }

  // 4. UART0 conflict (USB Serial Bridge!)
  if (pin.uartReserved) {
    return {
      valid: false,
      severity: 'error',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `${pin.id} (${pin.label}) Reserved for USB Serial`,
      message:
        boardId === 'arduino-uno'
          ? `UART0 (${pin.id}) is wired to the ATmega16U2 USB bridge on Arduino Uno R3. Attaching ${component.shortName} here breaks Serial Monitor and sketch upload. Auto-reroute to ${fallbackSafe}.`
          : boardId === 'esp32-s3-box'
            ? `UART0 (${pin.id}) on Pmod2 is reserved for ESP32-S3-BOX serial console output. Auto-reroute ${component.shortName} to ${fallbackSafe}.`
            : `UART0 is wired to the CP2102 USB bridge. Attaching ${component.shortName} here breaks MicroPython WebSerial flashing. Auto-reroute to ${fallbackSafe}.`,
      suggestedPinId: fallbackSafe,
      powerRailPinId,
      gndPinId,
    };
  }

  // 5. Hardware PWM check (critical on Arduino Uno R3 where only ~D3, ~D5, ~D6, ~D9, ~D10, ~D11 support analogWrite)
  if (component.requiredCapability === 'PWM' && !pin.capabilities.includes('PWM')) {
    return {
      valid: false,
      severity: 'error',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `${pin.id} Lacks Hardware PWM (~)`,
      message: `${component.shortName} requires a hardware PWM pin on ${profile.name} (${profile.safePwmPins.join(', ')}). Auto-reroute to ${fallbackSafe}.`,
      suggestedPinId: fallbackSafe,
      powerRailPinId,
      gndPinId,
    };
  }

  // 6. ADC capability check
  if (component.requiredCapability === 'ADC1' && !pin.capabilities.includes('ADC1')) {
    return {
      valid: false,
      severity: 'error',
      pinId: targetPinId,
      componentId: component.instanceId,
      title:
        boardId === 'arduino-uno'
          ? `${pin.id} Is Digital-Only (No ADC)`
          : `${pin.id} Lacks Wi-Fi-Safe ADC1`,
      message:
        boardId === 'arduino-uno'
          ? `${component.shortName} requires an analog input pin (A0–A5) on Arduino Uno R3 for 10-bit analogRead(). Auto-reroute to ${fallbackSafe}.`
          : boardId === 'esp32-s3-box'
            ? `${component.shortName} requires a Wi-Fi-safe ADC1 pin on Pmod1 (GPIO9 or GPIO10) on ESP32-S3-BOX. Auto-reroute to ${fallbackSafe}.`
            : `${component.shortName} requires 12-bit ADC1 (GPIO 32–36, 39) so analog reads work alongside ESP32 Wi-Fi. Auto-reroute to ${fallbackSafe}.`,
      suggestedPinId: fallbackSafe,
      powerRailPinId,
      gndPinId,
    };
  }

  // 7. I2C bus preference check
  if (
    component.protocol === 'I2C' &&
    targetPinId !== profile.i2cSdaPin &&
    targetPinId !== profile.i2cSclPin
  ) {
    return {
      valid: boardId !== 'arduino-uno',
      severity: boardId === 'arduino-uno' ? 'error' : 'warning',
      pinId: targetPinId,
      componentId: component.instanceId,
      title:
        boardId === 'arduino-uno'
          ? `Hardware I2C Requires ${profile.i2cSdaPin} / ${profile.i2cSclPin}`
          : `Non-Default I2C Pin (${pin.id})`,
      message: `${component.shortName} (${component.i2cAddress ?? 'I2C'}) uses the shared hardware I2C bus (${profile.i2cSdaPin} SDA / ${profile.i2cSclPin} SCL) on ${profile.name}.`,
      suggestedPinId: profile.i2cSdaPin,
      suggestedSecondaryPinId: profile.i2cSclPin,
      powerRailPinId,
      gndPinId,
    };
  }

  // 8. Pin collision check (allow shared I2C bus!)
  const occupants = occupiedMap.get(targetPinId) ?? [];
  const hasConflict = occupants.some(
    (other) => !(component.protocol === 'I2C' && other.protocol === 'I2C'),
  );
  if (hasConflict) {
    const names = occupants.map((o) => o.shortName).join(', ');
    return {
      valid: false,
      severity: 'error',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `Pin Conflict on ${pin.id}`,
      message: `${pin.id} is already wired to ${names}. Auto-reroute ${component.shortName} to free pin ${fallbackSafe}.`,
      suggestedPinId: fallbackSafe,
      powerRailPinId,
      gndPinId,
    };
  }

  // 9. Strapping Pin Amber Caution (ESP32)
  if (pin.strapping) {
    return {
      valid: true,
      severity: 'warning',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `Boot Strapping Caution (${pin.id})`,
      message:
        pin.strappingNote ||
        `${pin.id} is sampled during ${profile.name} boot. Consider ${fallbackSafe} for zero boot glitches.`,
      suggestedPinId: fallbackSafe,
      powerRailPinId,
      gndPinId,
    };
  }

  // 10. HC-SR04 advisory
  if (component.effectiveId === 'ultrasonic-hcsr04') {
    return {
      valid: true,
      severity: 'ok',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `Wired ${component.shortName} → ${pin.id}`,
      message:
        boardId === 'arduino-uno'
          ? `Auto-routed 5V + GND. Direct 5V ECHO compatible with Arduino Uno R3.`
          : `Auto-routed VIN (5V) + GND. Using 3.3V-safe HC-SR04P (or 1kΩ/2kΩ voltage divider on ECHO pin).`,
      powerRailPinId,
      gndPinId,
    };
  }

  // 11. Shared I2C success note
  if (component.protocol === 'I2C' && occupants.length > 0) {
    return {
      valid: true,
      severity: 'ok',
      pinId: targetPinId,
      componentId: component.instanceId,
      title: `Shared I2C Bus (${component.i2cAddress ?? 'I2C'})`,
      message: `${component.shortName} cleanly shares ${profile.i2cSdaPin}/${profile.i2cSclPin} with ${occupants.map((o) => o.shortName).join(', ')}.`,
      powerRailPinId,
      gndPinId,
    };
  }

  return {
    valid: true,
    severity: 'ok',
    pinId: targetPinId,
    componentId: component.instanceId,
    title: `Valid Wiring: ${component.shortName} → ${pin.id}`,
    message: `Signal routed to ${pin.id} (${component.protocol}); power auto-routed to ${powerRailPinId} & ${gndPinId}.`,
    powerRailPinId,
    gndPinId,
  };
}
