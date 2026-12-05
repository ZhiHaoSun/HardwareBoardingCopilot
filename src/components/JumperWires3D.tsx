import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { ActiveComponentView } from '../data/catalog';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';
import { getAlignedSignalTerminalOffsets } from '../engine/wireLayoutOptimizer';

interface JumperWires3DProps {
  boardId: BoardId;
  attached: ActiveComponentView[];
  highlightedErrorPin: string | null;
}

interface WireSpec {
  id: string;
  start: [number, number, number];
  end: [number, number, number];
  color: string;
  archHeight: number;
  radius: number;
  isError?: boolean;
  /** Optional perimeter waypoint for low-profile power/ground bus routing */
  waypoint?: [number, number, number];
}

function buildCurveGeometry(
  start: [number, number, number],
  end: [number, number, number],
  archHeight: number,
  radius: number,
  waypoint?: [number, number, number],
): THREE.TubeGeometry {
  const s = new THREE.Vector3(...start);
  const e = new THREE.Vector3(...end);

  if (waypoint) {
    const wp = new THREE.Vector3(...waypoint);
    const mid1 = s.clone().lerp(wp, 0.5);
    mid1.y = Math.max(s.y, wp.y) + archHeight * 0.65;
    const mid2 = wp.clone().lerp(e, 0.5);
    mid2.y = Math.max(wp.y, e.y) + archHeight * 0.65;
    const curve = new THREE.CatmullRomCurve3([s, mid1, wp, mid2, e]);
    return new THREE.TubeGeometry(curve, 28, radius, 8, false);
  }

  const mid1 = s.clone().lerp(e, 0.28);
  const mid2 = s.clone().lerp(e, 0.72);
  mid1.y = Math.max(s.y, e.y) + archHeight;
  mid2.y = Math.max(s.y, e.y) + archHeight * 0.88;

  const curve = new THREE.CatmullRomCurve3([s, mid1, mid2, e]);
  return new THREE.TubeGeometry(curve, 24, radius, 8, false);
}

export function JumperWires3D({
  boardId,
  attached,
  highlightedErrorPin,
}: JumperWires3DProps) {
  const wires = useMemo<WireSpec[]>(() => {
    const profile = getBoardProfile(boardId);
    const pinMap = profile.pinMap;
    const result: WireSpec[] = [];
    const boardPerimeterZ = profile.length / 2 + 0.36;

    // Sort indices by Z order on each side so parallel signal wire arch heights tier neatly
    const sideRankMap = new Map<string, number>();
    for (const side of ['left', 'right'] as const) {
      const onSide = attached
        .filter((c) => pinMap[c.primaryPin]?.side === side)
        .sort((a, b) => a.slotPosition3D[2] - b.slotPosition3D[2]);
      onSide.forEach((c, rank) => sideRankMap.set(c.instanceId, rank));
    }

    attached.forEach((comp, idx) => {
      const primarySpec = pinMap[comp.primaryPin];
      if (!primarySpec) return;

      const [px, py, pz] = comp.slotPosition3D;
      const compSide: 'left' | 'right' = px < 0 ? 'left' : 'right';
      const crossesBoard = compSide !== primarySpec.side;
      const sideRank = sideRankMap.get(comp.instanceId) ?? idx;
      const archBase = crossesBoard
        ? 0.92 + (idx % 4) * 0.14
        : 0.44 + (sideRank % 4) * 0.08;

      const secSpec = comp.secondaryPin ? pinMap[comp.secondaryPin] : undefined;
      const { primaryZOffset, secondaryZOffset } = getAlignedSignalTerminalOffsets(
        primarySpec,
        secSpec,
      );

      // Primary Signal Wire
      result.push({
        id: `${boardId}-${comp.instanceId}-sig1`,
        start: [
          primarySpec.position3D[0],
          primarySpec.position3D[1] + 0.08,
          primarySpec.position3D[2],
        ],
        end: [px, py + 0.08, pz + primaryZOffset],
        color: comp.customColor || comp.wireColor,
        archHeight: archBase,
        radius: 0.026,
        isError: highlightedErrorPin === comp.primaryPin,
      });

      // Secondary Signal Wire (I2C SCL, HC-SR04 ECHO, Rotary DT) — parallel, non-twisting
      if (secSpec && comp.secondaryPin) {
        result.push({
          id: `${boardId}-${comp.instanceId}-sig2`,
          start: [secSpec.position3D[0], secSpec.position3D[1] + 0.08, secSpec.position3D[2]],
          end: [px, py + 0.08, pz + secondaryZOffset],
          color: comp.protocol === 'I2C' ? '#0ea5e9' : '#93c5fd',
          archHeight: archBase + 0.07,
          radius: 0.024,
          isError: highlightedErrorPin === comp.secondaryPin,
        });
      }

      // Auto-Routed Power Wire (3V3 = Red, 5V / VIN = Orange)
      // If power pin sits on opposite side from component, route cleanly around the lower PCB edge
      const powerPinId =
        comp.powerRail === '5V' ? profile.power5vPin : profile.power3v3Pin;
      const powerSpec = pinMap[powerPinId];
      if (powerSpec) {
        const powerCrosses = powerSpec.side !== compSide;
        const pwrEdgeZ = pz < 0 ? -boardPerimeterZ : boardPerimeterZ;
        result.push({
          id: `${boardId}-${comp.instanceId}-pwr`,
          start: [powerSpec.position3D[0], powerSpec.position3D[1] + 0.05, powerSpec.position3D[2]],
          end: [px - (compSide === 'left' ? -0.14 : 0.14), py + 0.04, pz + 0.2],
          color: comp.powerRail === '5V' ? '#f97316' : '#ef4444',
          archHeight: powerCrosses ? 0.18 : 0.22 + (sideRank % 3) * 0.04,
          radius: 0.015,
          waypoint: powerCrosses
            ? [0, py + 0.12 + (idx % 3) * 0.03, pwrEdgeZ + (idx % 3) * 0.08]
            : undefined,
        });
      }

      // Auto-Routed Ground Wire (GND) — always picks the GND pin on the component's own side!
      const gndPinId = compSide === 'left' ? profile.gndLeftPin : profile.gndRightPin;
      const gndSpec = pinMap[gndPinId];
      if (gndSpec) {
        result.push({
          id: `${boardId}-${comp.instanceId}-gnd`,
          start: [gndSpec.position3D[0], gndSpec.position3D[1] + 0.04, gndSpec.position3D[2]],
          end: [px + (compSide === 'left' ? -0.14 : 0.14), py + 0.04, pz + 0.2],
          color: '#334155',
          archHeight: 0.18 + (sideRank % 3) * 0.04,
          radius: 0.015,
        });
      }
    });

    return result;
  }, [boardId, attached, highlightedErrorPin]);

  return (
    <group>
      {wires.map((wire) => (
        <SingleJumperWire key={wire.id} wire={wire} />
      ))}
    </group>
  );
}

function SingleJumperWire({ wire }: { wire: WireSpec }) {
  const geometry = useMemo(
    () => buildCurveGeometry(wire.start, wire.end, wire.archHeight, wire.radius, wire.waypoint),
    [wire.start, wire.end, wire.archHeight, wire.radius, wire.waypoint],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <group>
      <mesh geometry={geometry} castShadow>
        <meshStandardMaterial
          color={wire.isError ? '#ef4444' : wire.color}
          emissive={wire.isError ? '#dc2626' : '#000000'}
          emissiveIntensity={wire.isError ? 1.4 : 0}
          roughness={0.42}
          metalness={0.1}
        />
      </mesh>
      {/* DuPont Black Connector Boot on Board Pin End */}
      <mesh position={wire.start}>
        <boxGeometry args={[0.09, 0.18, 0.09]} />
        <meshStandardMaterial color="#090d16" roughness={0.65} />
      </mesh>
    </group>
  );
}
