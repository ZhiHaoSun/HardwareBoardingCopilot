import type { ActiveComponentView } from '../data/catalog';
import { getBoardProfile, type BoardId, type BoardPinSpec } from '../data/boardProfiles';
import { getComponentFootprint, resolvePeripheralPosition } from './collision3D';

export interface WireSegment2D {
  id: string;
  instanceId: string;
  componentName: string;
  kind: 'signal' | 'power' | 'ground';
  pinId: string;
  pinSide: 'left' | 'right';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface WireCrossingPair {
  aInstanceId: string;
  aName: string;
  aPin: string;
  bInstanceId: string;
  bName: string;
  bPin: string;
}

export interface WireLayoutMetrics {
  signalWireCount: number;
  signalCrossings: number;
  allWireCrossings: number;
  crossBoardCount: number;
  totalSignalLength: number;
  leftSideComponents: number;
  rightSideComponents: number;
  crossingPairs: WireCrossingPair[];
  isOptimal: boolean;
}

export interface SpatialOptimizationResult {
  pinOverrides: Record<string, { primaryPin: string; secondaryPin?: string }>;
  positionOverrides: Record<string, [number, number, number]>;
  before: WireLayoutMetrics;
  after: WireLayoutMetrics;
  movedCount: number;
  repinnedCount: number;
  changes: string[];
}

function ccw(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number {
  return (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
}

function pointsNear(x1: number, z1: number, x2: number, z2: number, eps = 0.04): boolean {
  return Math.hypot(x1 - x2, z1 - z2) < eps;
}

/**
 * Checks whether two 2D segments (x1,z1)-(x2,z2) and (x3,z3)-(x4,z4) strictly cross
 * in their interiors (shared pin endpoints such as shared I2C SDA/SCL do not count).
 */
export function segmentsProperlyIntersect(a: WireSegment2D, b: WireSegment2D): boolean {
  if (
    pointsNear(a.x1, a.z1, b.x1, b.z1) ||
    pointsNear(a.x1, a.z1, b.x2, b.z2) ||
    pointsNear(a.x2, a.z2, b.x1, b.z1) ||
    pointsNear(a.x2, a.z2, b.x2, b.z2)
  ) {
    return false;
  }

  const d1 = ccw(a.x1, a.z1, a.x2, a.z2, b.x1, b.z1);
  const d2 = ccw(a.x1, a.z1, a.x2, a.z2, b.x2, b.z2);
  const d3 = ccw(b.x1, b.z1, b.x2, b.z2, a.x1, a.z1);
  const d4 = ccw(b.x1, b.z1, b.x2, b.z2, a.x2, a.z2);

  const eps = 1e-5;
  return (
    ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
    ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
  );
}

/**
 * Returns aligned terminal Z offsets for a component's primary & secondary signal wires
 * so a 2-wire bus (I2C SDA/SCL, HC-SR04 TRIG/ECHO, Rotary CLK/DT) runs parallel without twisting.
 */
export function getAlignedSignalTerminalOffsets(
  primaryPinSpec: BoardPinSpec,
  secondaryPinSpec?: BoardPinSpec,
): { primaryZOffset: number; secondaryZOffset: number } {
  if (!secondaryPinSpec) {
    return { primaryZOffset: 0, secondaryZOffset: 0 };
  }
  const primaryAbove = primaryPinSpec.position3D[2] <= secondaryPinSpec.position3D[2];
  return primaryAbove
    ? { primaryZOffset: -0.11, secondaryZOffset: 0.11 }
    : { primaryZOffset: 0.11, secondaryZOffset: -0.11 };
}

/**
 * Analyzes the current 3D workbench wiring topology: exact 2D signal wire crossings,
 * cross-board wires (component placed on opposite side of its pin header), and wire length.
 */
export function analyzeWireLayout(
  attached: ActiveComponentView[],
  boardId: BoardId,
): WireLayoutMetrics {
  const profile = getBoardProfile(boardId);
  const pinMap = profile.pinMap;

  const signalSegments: WireSegment2D[] = [];
  const allSegments: WireSegment2D[] = [];
  let crossBoardCount = 0;
  let totalSignalLength = 0;
  let leftSideComponents = 0;
  let rightSideComponents = 0;

  for (const comp of attached) {
    const primarySpec = pinMap[comp.primaryPin];
    if (!primarySpec) continue;

    const [px, , pz] = comp.slotPosition3D;
    const compSide: 'left' | 'right' = px < 0 ? 'left' : 'right';
    if (compSide === 'left') leftSideComponents += 1;
    else rightSideComponents += 1;

    if (compSide !== primarySpec.side) {
      crossBoardCount += 1;
    }

    const secSpec = comp.secondaryPin ? pinMap[comp.secondaryPin] : undefined;
    const { primaryZOffset, secondaryZOffset } = getAlignedSignalTerminalOffsets(
      primarySpec,
      secSpec,
    );

    const sig1: WireSegment2D = {
      id: `${comp.instanceId}-sig1`,
      instanceId: comp.instanceId,
      componentName: comp.shortName,
      kind: 'signal',
      pinId: comp.primaryPin,
      pinSide: primarySpec.side,
      x1: primarySpec.position3D[0],
      z1: primarySpec.position3D[2],
      x2: px,
      z2: pz + primaryZOffset,
    };
    signalSegments.push(sig1);
    allSegments.push(sig1);
    totalSignalLength += Math.hypot(sig1.x2 - sig1.x1, sig1.z2 - sig1.z1);

    if (secSpec && comp.secondaryPin) {
      const sig2: WireSegment2D = {
        id: `${comp.instanceId}-sig2`,
        instanceId: comp.instanceId,
        componentName: comp.shortName,
        kind: 'signal',
        pinId: comp.secondaryPin,
        pinSide: secSpec.side,
        x1: secSpec.position3D[0],
        z1: secSpec.position3D[2],
        x2: px,
        z2: pz + secondaryZOffset,
      };
      signalSegments.push(sig2);
      allSegments.push(sig2);
      totalSignalLength += Math.hypot(sig2.x2 - sig2.x1, sig2.z2 - sig2.z1);
    }

    const powerPinId = comp.powerRail === '5V' ? profile.power5vPin : profile.power3v3Pin;
    const powerSpec = pinMap[powerPinId];
    if (powerSpec) {
      allSegments.push({
        id: `${comp.instanceId}-pwr`,
        instanceId: comp.instanceId,
        componentName: comp.shortName,
        kind: 'power',
        pinId: powerPinId,
        pinSide: powerSpec.side,
        x1: powerSpec.position3D[0],
        z1: powerSpec.position3D[2],
        x2: px - 0.12,
        z2: pz + 0.18,
      });
    }

    const gndPinId = primarySpec.side === 'left' ? profile.gndLeftPin : profile.gndRightPin;
    const gndSpec = pinMap[gndPinId];
    if (gndSpec) {
      allSegments.push({
        id: `${comp.instanceId}-gnd`,
        instanceId: comp.instanceId,
        componentName: comp.shortName,
        kind: 'ground',
        pinId: gndPinId,
        pinSide: gndSpec.side,
        x1: gndSpec.position3D[0],
        z1: gndSpec.position3D[2],
        x2: px + 0.12,
        z2: pz + 0.18,
      });
    }
  }

  let signalCrossings = 0;
  const crossingPairs: WireCrossingPair[] = [];
  const seenPairs = new Set<string>();

  for (let i = 0; i < signalSegments.length; i += 1) {
    for (let j = i + 1; j < signalSegments.length; j += 1) {
      const a = signalSegments[i];
      const b = signalSegments[j];
      if (a.instanceId === b.instanceId) continue;
      if (segmentsProperlyIntersect(a, b)) {
        signalCrossings += 1;
        const pairKey = [a.instanceId, b.instanceId].sort().join('::');
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          crossingPairs.push({
            aInstanceId: a.instanceId,
            aName: a.componentName,
            aPin: a.pinId,
            bInstanceId: b.instanceId,
            bName: b.componentName,
            bPin: b.pinId,
          });
        }
      }
    }
  }

  let allWireCrossings = signalCrossings;
  for (let i = 0; i < allSegments.length; i += 1) {
    for (let j = i + 1; j < allSegments.length; j += 1) {
      const a = allSegments[i];
      const b = allSegments[j];
      if (a.instanceId === b.instanceId) continue;
      if (a.kind === 'signal' && b.kind === 'signal') continue;
      if (segmentsProperlyIntersect(a, b)) {
        allWireCrossings += 1;
      }
    }
  }

  return {
    signalWireCount: signalSegments.length,
    signalCrossings,
    allWireCrossings,
    crossBoardCount,
    totalSignalLength: Number(totalSignalLength.toFixed(2)),
    leftSideComponents,
    rightSideComponents,
    crossingPairs,
    isOptimal: signalCrossings === 0 && crossBoardCount === 0,
  };
}

/**
 * Finds the best safe, unoccupied pin on a target side ('left' | 'right') that supports
 * the component's required capability (PWM, ADC1, GPIO_OUT, GPIO_IN, ONE_WIRE).
 */
function findSafePinOnSide(
  boardId: BoardId,
  targetSide: 'left' | 'right',
  requiredCapability: ActiveComponentView['requiredCapability'],
  occupiedPins: Set<string>,
  targetZ?: number,
): string | null {
  const profile = getBoardProfile(boardId);
  const candidates = profile.pins.filter((p) => {
    if (p.side !== targetSide) return false;
    if (p.gpio === null) return false;
    if (p.uartReserved || p.strapping) return false;
    if (p.id === profile.i2cSdaPin || p.id === profile.i2cSclPin) return false;
    if (occupiedPins.has(p.id)) return false;
    if (
      p.inputOnly &&
      requiredCapability !== 'ADC1' &&
      requiredCapability !== 'GPIO_IN'
    ) {
      return false;
    }
    return p.capabilities.includes(requiredCapability);
  });

  if (candidates.length === 0) return null;

  if (typeof targetZ === 'number') {
    candidates.sort(
      (a, b) => Math.abs(a.position3D[2] - targetZ) - Math.abs(b.position3D[2] - targetZ),
    );
  } else {
    candidates.sort((a, b) => a.position3D[2] - b.position3D[2]);
  }
  return candidates[0].id;
}

/**
 * Computes a mathematically planar, zero-crossing spatial layout for all attached components:
 *  1. Balances movable single-pin peripherals across left & right pin headers when safe pins exist
 *     (preserving all hardware capability & I2C bus constraints).
 *  2. Places every peripheral on the exact same side of the PCB as its assigned pin header
 *     (0 cross-board wires draping over the MCU).
 *  3. Sorts peripherals strictly monotonically by pin Z-coordinate on each side and spaces them
 *     using their exact 3D footprints so signal wires fan out cleanly with 0 crossings and 0 overlaps.
 */
export function computeOptimalSpatialLayout(
  attached: ActiveComponentView[],
  boardId: BoardId,
  options?: { allowPinReassign?: boolean },
): SpatialOptimizationResult {
  const allowPinReassign = options?.allowPinReassign !== false;
  const profile = getBoardProfile(boardId);
  const pinMap = profile.pinMap;

  const before = analyzeWireLayout(attached, boardId);

  // Working copy of pin assignments
  const assignedPins = new Map<string, { primaryPin: string; secondaryPin?: string }>();
  const occupiedPins = new Set<string>();

  for (const comp of attached) {
    assignedPins.set(comp.instanceId, {
      primaryPin: comp.primaryPin,
      secondaryPin: comp.secondaryPin,
    });
    if (comp.protocol !== 'I2C') {
      occupiedPins.add(comp.primaryPin);
      if (comp.secondaryPin) occupiedPins.add(comp.secondaryPin);
    }
  }

  const changes: string[] = [];
  let repinnedCount = 0;

  // Step 1: Balance left vs right sides using safe pins when one side is noticeably heavier
  if (allowPinReassign && attached.length >= 2) {
    const getSideOf = (instanceId: string): 'left' | 'right' => {
      const p = assignedPins.get(instanceId)?.primaryPin;
      return (p && pinMap[p]?.side) || 'right';
    };

    const leftIds = attached.filter((c) => getSideOf(c.instanceId) === 'left');
    const rightIds = attached.filter((c) => getSideOf(c.instanceId) === 'right');

    const heavierSide: 'left' | 'right' =
      rightIds.length >= leftIds.length ? 'right' : 'left';
    const lighterSide: 'left' | 'right' = heavierSide === 'right' ? 'left' : 'right';
    const heavyList = heavierSide === 'right' ? rightIds : leftIds;
    const lightList = heavierSide === 'right' ? leftIds : rightIds;

    let diff = heavyList.length - lightList.length;

    // Prioritize moving single-pin non-I2C peripherals (bulbs, buttons, buzzers, sensors)
    const movable = heavyList.filter(
      (c) => c.protocol !== 'I2C' && !c.secondaryPin,
    );

    // Prefer moving items that are ALREADY physically placed on the lighter side first!
    movable.sort((a, b) => {
      const aAlreadyOnLight =
        (lighterSide === 'left' && a.slotPosition3D[0] < 0) ||
        (lighterSide === 'right' && a.slotPosition3D[0] > 0)
          ? 0
          : 1;
      const bAlreadyOnLight =
        (lighterSide === 'left' && b.slotPosition3D[0] < 0) ||
        (lighterSide === 'right' && b.slotPosition3D[0] > 0)
          ? 0
          : 1;
      return aAlreadyOnLight - bAlreadyOnLight;
    });

    for (const comp of movable) {
      if (diff < 2) break;
      const currentPin = assignedPins.get(comp.instanceId)?.primaryPin;
      const newPin = findSafePinOnSide(
        boardId,
        lighterSide,
        comp.requiredCapability,
        occupiedPins,
        comp.slotPosition3D[2],
      );
      if (newPin && currentPin && newPin !== currentPin) {
        occupiedPins.delete(currentPin);
        occupiedPins.add(newPin);
        assignedPins.set(comp.instanceId, { primaryPin: newPin });
        repinnedCount += 1;
        diff -= 2;
        changes.push(`Re-routed ${comp.shortName} from ${currentPin} → ${newPin} (${lighterSide} rail)`);
      }
    }
  }

  // Step 2: Group components by their final pin header side & sort strictly by pin Z
  const sideBuckets: Record<'left' | 'right', ActiveComponentView[]> = {
    left: [],
    right: [],
  };

  for (const comp of attached) {
    const pins = assignedPins.get(comp.instanceId);
    const pSpec = pins ? pinMap[pins.primaryPin] : pinMap[comp.primaryPin];
    const side: 'left' | 'right' = pSpec?.side ?? 'right';
    sideBuckets[side].push(comp);
  }

  const getPinAvgZ = (comp: ActiveComponentView): number => {
    const pins = assignedPins.get(comp.instanceId);
    const p1 = pins ? pinMap[pins.primaryPin] : pinMap[comp.primaryPin];
    const p2 = pins?.secondaryPin ? pinMap[pins.secondaryPin] : undefined;
    if (p1 && p2) return (p1.position3D[2] + p2.position3D[2]) / 2;
    return p1?.position3D[2] ?? comp.slotPosition3D[2];
  };

  const nextPositions: Record<string, [number, number, number]> = {};
  let movedCount = 0;

  for (const side of ['left', 'right'] as const) {
    const items = sideBuckets[side];
    if (items.length === 0) continue;

    // Sort monotonically by pin Z so wires fan out cleanly with ZERO crossings!
    items.sort((a, b) => {
      const dz = getPinAvgZ(a) - getPinAvgZ(b);
      if (Math.abs(dz) > 0.01) return dz;
      // Tie-breaker (e.g. multiple I2C devices on the same bus): keep existing Z order
      return a.slotPosition3D[2] - b.slotPosition3D[2];
    });

    const footprints = items.map((c) => getComponentFootprint(c.baseId, c.effectiveId));
    const maxHalfW = Math.max(...footprints.map((f) => f.halfW), 0.55);

    // Clean X column outside board perimeter
    const railAbsX = Math.min(5.2, profile.width / 2 + 0.22 + maxHalfW + 0.52);
    const baseRailX = side === 'left' ? -railAbsX : railAbsX;

    // Compute comfortable non-overlapping Z coordinates centered near the pins' mean Z
    const gap = items.length > 5 ? 0.24 : 0.36;
    const spans = footprints.map((f) => f.halfD * 2);
    const totalHeight =
      spans.reduce((acc, s) => acc + s, 0) + gap * Math.max(0, items.length - 1);

    const avgPinZ =
      items.reduce((acc, c) => acc + getPinAvgZ(c), 0) / Math.max(1, items.length);

    let cursorZ = avgPinZ - totalHeight / 2;
    // Clamp stack within comfortable visible workbench Z limits [-5.4, 5.4]
    const maxStackHalf = 5.4;
    if (cursorZ < -maxStackHalf) cursorZ = -maxStackHalf;
    if (cursorZ + totalHeight > maxStackHalf) {
      cursorZ = Math.max(-maxStackHalf, maxStackHalf - totalHeight);
    }

    items.forEach((comp, idx) => {
      const fp = footprints[idx];
      const desiredZ = cursorZ + fp.halfD;
      cursorZ += fp.halfD * 2 + gap;

      // Subtle gentle arc on outer ends when >= 4 components for clean harness breathing room
      const spreadNorm =
        items.length > 1 ? Math.abs((idx / (items.length - 1)) * 2 - 1) : 0;
      const arcOut = items.length >= 4 ? spreadNorm * 0.22 : 0;
      const desiredX = side === 'left' ? baseRailX - arcOut : baseRailX + arcOut;

      const resolved = resolvePeripheralPosition(
        comp.baseId,
        comp.effectiveId,
        desiredX,
        comp.slotPosition3D[1],
        desiredZ,
        boardId,
      ).position;

      nextPositions[comp.instanceId] = resolved;

      const movedDist = Math.hypot(
        resolved[0] - comp.slotPosition3D[0],
        resolved[2] - comp.slotPosition3D[2],
      );
      if (movedDist > 0.22) {
        movedCount += 1;
      }
    });
  }

  // Build simulated post-optimization views to compute exact after metrics
  const pinOverrides: Record<string, { primaryPin: string; secondaryPin?: string }> = {};
  const postViews: ActiveComponentView[] = attached.map((comp) => {
    const nextPin = assignedPins.get(comp.instanceId);
    if (nextPin) {
      pinOverrides[comp.instanceId] = nextPin;
    }
    return {
      ...comp,
      primaryPin: nextPin?.primaryPin ?? comp.primaryPin,
      secondaryPin: nextPin?.secondaryPin ?? comp.secondaryPin,
      slotPosition3D: nextPositions[comp.instanceId] ?? comp.slotPosition3D,
    };
  });

  const after = analyzeWireLayout(postViews, boardId);

  return {
    pinOverrides,
    positionOverrides: nextPositions,
    before,
    after,
    movedCount,
    repinnedCount,
    changes,
  };
}

/**
 * Helper to pick a clean, non-crossing spawn position for a newly added component
 * aligned to the same side and Z height as its assigned pin.
 */
export function findSmartNonCrossingPosition(
  baseId: string,
  effectiveId: string,
  baseY: number,
  pinId: string,
  existingPositions: Array<[number, number, number]>,
  boardId: BoardId,
): [number, number, number] {
  const profile = getBoardProfile(boardId);
  const pinSpec = profile.pinMap[pinId];
  const fp = getComponentFootprint(baseId, effectiveId);
  const side: 'left' | 'right' = pinSpec?.side ?? 'right';
  const pinZ = pinSpec?.position3D[2] ?? 0;
  const railAbsX = profile.width / 2 + 0.22 + fp.halfW + 0.55;
  const targetX = side === 'left' ? -railAbsX : railAbsX;

  // Search Z offsets expanding outward from the pin's exact Z so wires stay short & parallel
  const zOffsets = [0, 1.15, -1.15, 2.3, -2.3, 3.45, -3.45, 4.4, -4.4];
  const xShifts = [0, 1.15];

  for (const xShift of xShifts) {
    for (const dz of zOffsets) {
      const cx = side === 'left' ? targetX - xShift : targetX + xShift;
      const cz = Math.max(-5.2, Math.min(5.2, pinZ + dz));
      const resolved = resolvePeripheralPosition(baseId, effectiveId, cx, baseY, cz, boardId).position;
      const collides = existingPositions.some(
        ([ex, , ez]) => Math.hypot(ex - resolved[0], ez - resolved[2]) < 1.15,
      );
      if (!collides) return resolved;
    }
  }

  return resolvePeripheralPosition(
    baseId,
    effectiveId,
    side === 'left' ? targetX - 1.4 : targetX + 1.4,
    baseY,
    Math.max(-5.2, Math.min(5.2, pinZ)),
    boardId,
  ).position;
}

/**
 * Builds a concise pin geometry summary (left header & right header safe pins sorted top-to-bottom)
 * to feed directly into Gemini 4 Neon's spatial reasoning context.
 */
export function getBoardHeaderPinSummary(boardId: BoardId): {
  leftSafePins: Array<{ id: string; z: number; pwm: boolean; adc: boolean; i2c: boolean }>;
  rightSafePins: Array<{ id: string; z: number; pwm: boolean; adc: boolean; i2c: boolean }>;
} {
  const profile = getBoardProfile(boardId);
  const mapPin = (p: BoardPinSpec) => ({
    id: p.id,
    z: Number(p.position3D[2].toFixed(2)),
    pwm: p.capabilities.includes('PWM'),
    adc: p.capabilities.includes('ADC1'),
    i2c: p.capabilities.includes('I2C_SDA') || p.capabilities.includes('I2C_SCL'),
  });

  const isUsable = (p: BoardPinSpec) =>
    p.gpio !== null && !p.uartReserved && !p.strapping && !p.inputOnly;

  return {
    leftSafePins: profile.pins
      .filter((p) => p.side === 'left' && isUsable(p))
      .sort((a, b) => a.position3D[2] - b.position3D[2])
      .map(mapPin),
    rightSafePins: profile.pins
      .filter((p) => p.side === 'right' && isUsable(p))
      .sort((a, b) => a.position3D[2] - b.position3D[2])
      .map(mapPin),
  };
}
