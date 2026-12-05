import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import {
  BOARD_LENGTH,
  BOARD_THICKNESS,
  BOARD_WIDTH,
  ESP32_ONBOARD_PARTS,
  PIN_HEADER_X,
  type Esp32PinSpec,
  type OnboardComponentSpec,
} from '../data/esp32Pinout';
import {
  ARDUINO_UNO_ONBOARD_PARTS,
  ESP32_S3_BOX_ONBOARD_PARTS,
  getBoardProfile,
  S3BOX_HEADER_X,
  S3BOX_LENGTH,
  S3BOX_THICKNESS,
  S3BOX_WIDTH,
  UNO_BOARD_LENGTH,
  UNO_BOARD_THICKNESS,
  UNO_BOARD_WIDTH,
  UNO_HEADER_X,
  type BoardId,
} from '../data/boardProfiles';
import type { ActiveComponentView } from '../data/catalog';
import type { SerialConnectionMode } from '../engine/webSerialBridge';

export type HoverTarget =
  | { kind: 'pin'; pin: Esp32PinSpec; wiredComponents: ActiveComponentView[] }
  | { kind: 'onboard'; part: OnboardComponentSpec }
  | { kind: 'peripheral'; component: ActiveComponentView }
  | null;

interface Board3DProps {
  boardId: BoardId;
  boardOffset: [number, number, number];
  dinoCanvas?: HTMLCanvasElement;
  occupiedPinMap: Map<string, ActiveComponentView[]>;
  highlightedErrorPin: string | null;
  selectedPinId: string | null;
  wiringModeComponent: ActiveComponentView | null;
  serialMode: SerialConnectionMode;
  dinoPlaying: boolean;
  onHoverChange: (target: HoverTarget) => void;
  onPinClick: (pin: Esp32PinSpec) => void;
  onResetClick: () => void;
  onBuiltInButtonClick?: () => void;
  onMoveBoard: (offset: [number, number, number]) => void;
  onDragStateChange: (dragging: boolean) => void;
}

const BOARD_DRAG_MAX_X = 6.0;
const BOARD_DRAG_MAX_Z = 4.5;

export function Board3D({
  boardId,
  boardOffset,
  dinoCanvas,
  occupiedPinMap,
  highlightedErrorPin,
  selectedPinId,
  wiringModeComponent,
  serialMode,
  dinoPlaying,
  onHoverChange,
  onPinClick,
  onResetClick,
  onBuiltInButtonClick,
  onMoveBoard,
  onDragStateChange,
}: Board3DProps) {
  const { camera, gl } = useThree();
  const [isDraggingBoard, setIsDraggingBoard] = useState(false);
  const cleanupDragRef = useRef<(() => void) | null>(null);

  const activityLedRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const errorHaloRef = useRef<THREE.Mesh | null>(null);

  const profile = getBoardProfile(boardId);
  const isArduino = boardId === 'arduino-uno';
  const isS3Box = boardId === 'esp32-s3-box';

  const s3LcdTexture = useMemo(() => {
    if (!dinoCanvas) return null;
    const tex = new THREE.CanvasTexture(dinoCanvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [dinoCanvas]);

  useEffect(() => {
    return () => {
      s3LcdTexture?.dispose();
    };
  }, [s3LcdTexture]);

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.();
    };
  }, []);

  const handleBoardPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hitPoint = new THREE.Vector3();

    const projectClientToPlane = (clientX: number, clientY: number): THREE.Vector3 | null => {
      const rect = gl.domElement.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      return raycaster.ray.intersectPlane(dragPlane, hitPoint);
    };

    const initialHit = projectClientToPlane(e.clientX, e.clientY);
    if (!initialHit) return;

    const offsetX = boardOffset[0] - initialHit.x;
    const offsetZ = boardOffset[2] - initialHit.z;

    setIsDraggingBoard(true);
    onDragStateChange(true);
    document.body.style.cursor = 'grabbing';

    const handleWindowMove = (moveEvent: PointerEvent) => {
      const hit = projectClientToPlane(moveEvent.clientX, moveEvent.clientY);
      if (!hit) return;
      const nextX = Math.max(-BOARD_DRAG_MAX_X, Math.min(BOARD_DRAG_MAX_X, hit.x + offsetX));
      const nextZ = Math.max(-BOARD_DRAG_MAX_Z, Math.min(BOARD_DRAG_MAX_Z, hit.z + offsetZ));
      onMoveBoard([Number(nextX.toFixed(3)), 0, Number(nextZ.toFixed(3))]);
    };

    const stopDragging = () => {
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', stopDragging);
      window.removeEventListener('pointercancel', stopDragging);
      cleanupDragRef.current = null;
      setIsDraggingBoard(false);
      onDragStateChange(false);
      document.body.style.cursor = 'auto';
    };

    cleanupDragRef.current = stopDragging;
    window.addEventListener('pointermove', handleWindowMove);
    window.addEventListener('pointerup', stopDragging);
    window.addEventListener('pointercancel', stopDragging);
  };

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (isS3Box && s3LcdTexture) {
      s3LcdTexture.needsUpdate = true;
    }
    if (activityLedRef.current) {
      const pulse = dinoPlaying
        ? 0.5 + 0.5 * Math.sin(t * 10)
        : serialMode !== 'disconnected'
          ? 0.6 + 0.4 * Math.sin(t * 4)
          : 0.25 + 0.15 * Math.sin(t * 2);
      activityLedRef.current.emissiveIntensity = 0.6 + pulse * 2.2;
    }
    if (errorHaloRef.current) {
      const s = 1 + 0.25 * Math.sin(t * 8);
      errorHaloRef.current.scale.set(s, s, s);
    }
  });

  const antennaSegments = useMemo(
    () => [
      { pos: [-0.62, BOARD_THICKNESS / 2 + 0.012, -2.52] as [number, number, number], size: [0.06, 0.01, 0.42] as [number, number, number] },
      { pos: [-0.42, BOARD_THICKNESS / 2 + 0.012, -2.7] as [number, number, number], size: [0.44, 0.01, 0.06] as [number, number, number] },
      { pos: [-0.22, BOARD_THICKNESS / 2 + 0.012, -2.52] as [number, number, number], size: [0.06, 0.01, 0.42] as [number, number, number] },
      { pos: [0.0, BOARD_THICKNESS / 2 + 0.012, -2.34] as [number, number, number], size: [0.46, 0.01, 0.06] as [number, number, number] },
      { pos: [0.22, BOARD_THICKNESS / 2 + 0.012, -2.52] as [number, number, number], size: [0.06, 0.01, 0.42] as [number, number, number] },
      { pos: [0.44, BOARD_THICKNESS / 2 + 0.012, -2.7] as [number, number, number], size: [0.48, 0.01, 0.06] as [number, number, number] },
      { pos: [0.65, BOARD_THICKNESS / 2 + 0.012, -2.52] as [number, number, number], size: [0.06, 0.01, 0.42] as [number, number, number] },
    ],
    [],
  );

  const usbConnected = serialMode !== 'disconnected';
  const boardW = profile.width;
  const boardL = profile.length;
  const boardT = profile.thickness;

  return (
    <group
      position={[0, isDraggingBoard ? 0.06 : 0, 0]}
      onPointerDown={handleBoardPointerDown}
      onPointerOver={() => {
        if (!isDraggingBoard) {
          document.body.style.cursor = 'grab';
        }
      }}
      onPointerOut={() => {
        if (!isDraggingBoard) {
          document.body.style.cursor = 'auto';
        }
      }}
    >
      {/* Immersion Gold Floor Outline While Dragging Board Assembly */}
      {isDraggingBoard && (
        <mesh position={[0, -0.11, 0]}>
          <boxGeometry args={[boardW + 0.24, 0.02, boardL + 0.24]} />
          <meshBasicMaterial color="#e6b34a" transparent opacity={0.35} />
        </mesh>
      )}

      {isS3Box ? (
        /* ==================== ESP32-S3-BOX (2.4" SPI LCD + Pmod) ==================== */
        <>
          {/* Matte White/Silver Rounded Enclosure Base */}
          <mesh castShadow receiveShadow position={[0, S3BOX_THICKNESS / 2 - 0.08, 0]}>
            <boxGeometry args={[S3BOX_WIDTH, S3BOX_THICKNESS, S3BOX_LENGTH]} />
            <meshStandardMaterial color="#e5e7eb" roughness={0.42} metalness={0.08} />
          </mesh>

          {/* Subtle Side Accent Frame */}
          <mesh position={[0, 0.04, 0]}>
            <boxGeometry args={[S3BOX_WIDTH + 0.03, 0.08, S3BOX_LENGTH + 0.03]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.5} metalness={0.12} />
          </mesh>

          {/* Glossy Dark-Glass Front Faceplate Bezel */}
          <mesh
            position={[0, S3BOX_THICKNESS - 0.075, 0.02]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_S3_BOX_ONBOARD_PARTS.s3_mcu });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <boxGeometry args={[S3BOX_WIDTH - 0.34, 0.04, S3BOX_LENGTH - 0.44]} />
            <meshStandardMaterial color="#0b1018" roughness={0.2} metalness={0.28} />
          </mesh>

          {/* Built-in 2.4" 320x240 Color SPI LCD Screen (Live Canvas Texture!) */}
          <group
            position={[0, S3BOX_THICKNESS - 0.05, -0.22]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_S3_BOX_ONBOARD_PARTS.s3_lcd });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            {/* Subtle backlit IPS recess rim */}
            <mesh position={[0, -0.004, 0]}>
              <boxGeometry args={[3.22, 0.012, 2.42]} />
              <meshStandardMaterial color="#1e293b" roughness={0.35} />
            </mesh>
            {/* Live Display Plane */}
            <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[3.06, 2.26]} />
              {s3LcdTexture ? (
                <meshBasicMaterial map={s3LcdTexture} toneMapped={false} />
              ) : (
                <meshStandardMaterial color="#0f172a" emissive="#0284c7" emissiveIntensity={0.4} />
              )}
            </mesh>
          </group>

          {/* Signature Red-Ring Capacitive Home / Action Touch Button */}
          <group
            position={[0, S3BOX_THICKNESS - 0.05, 1.46]}
            onPointerDown={(e) => {
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              onBuiltInButtonClick?.();
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
              onHoverChange({ kind: 'onboard', part: ESP32_S3_BOX_ONBOARD_PARTS.s3_touch_home });
            }}
            onPointerOut={() => {
              document.body.style.cursor = 'auto';
              onHoverChange(null);
            }}
          >
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.14, 0.21, 28]} />
              <meshStandardMaterial
                color="#ef4444"
                emissive="#ef4444"
                emissiveIntensity={0.95}
              />
            </mesh>
            <mesh position={[0, -0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.135, 24]} />
              <meshStandardMaterial color="#111827" roughness={0.3} />
            </mesh>
            <Text
              position={[0.72, 0.004, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.11}
              color="#94a3b8"
              anchorX="left"
              anchorY="middle"
            >
              ESP32-S3-BOX
            </Text>
          </group>

          {/* Dual Far-Field MEMS Microphone Holes + Speaker Acoustic Grille (Top Edge) */}
          <group
            position={[0, S3BOX_THICKNESS - 0.072, -1.96]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_S3_BOX_ONBOARD_PARTS.s3_audio });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            {[-1.15, 1.15].map((mx, i) => (
              <mesh key={i} position={[mx, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <circleGeometry args={[0.065, 16]} />
                <meshStandardMaterial color="#334155" />
              </mesh>
            ))}
            {[-0.45, -0.22, 0, 0.22, 0.45].map((sx, i) => (
              <mesh key={i} position={[sx, 0.008, 0]}>
                <boxGeometry args={[0.12, 0.01, 0.06]} />
                <meshStandardMaterial color="#475569" />
              </mesh>
            ))}
          </group>

          {/* Status Activity LED (Top-Left Bezel) */}
          <mesh position={[-1.48, S3BOX_THICKNESS - 0.048, 1.46]}>
            <cylinderGeometry args={[0.045, 0.045, 0.02, 16]} />
            <meshStandardMaterial
              ref={activityLedRef}
              color="#38bdf8"
              emissive="#38bdf8"
              emissiveIntensity={1.6}
            />
          </mesh>

          {/* Side Hardware RESET Switch (Bottom-Left Edge, clickable) */}
          <group
            position={[-1.22, 0.22, S3BOX_LENGTH / 2 + 0.05]}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onResetClick();
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
              onHoverChange({ kind: 'onboard', part: ESP32_S3_BOX_ONBOARD_PARTS.s3_reset });
            }}
            onPointerOut={() => {
              document.body.style.cursor = 'auto';
              onHoverChange(null);
            }}
          >
            <mesh castShadow>
              <boxGeometry args={[0.36, 0.14, 0.12]} />
              <meshStandardMaterial color="#dc2626" roughness={0.4} />
            </mesh>
          </group>

          {/* USB-C Native Serial/JTAG Port (Bottom Edge) */}
          <group
            position={[0, 0.18, S3BOX_LENGTH / 2 + 0.08]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_S3_BOX_ONBOARD_PARTS.s3_usbc });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.72, 0.2, 0.22]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.9} roughness={0.22} />
            </mesh>
            <mesh position={[0, 0.105, 0]}>
              <boxGeometry args={[0.48, 0.025, 0.07]} />
              <meshStandardMaterial
                color={usbConnected ? '#10b981' : '#38bdf8'}
                emissive={usbConnected ? '#10b981' : '#0284c7'}
                emissiveIntensity={usbConnected ? 2.8 : 0.65}
              />
            </mesh>
          </group>

          {/* Rear-Side Pmod1 (Left) & Pmod2 (Right) Black Female Expansion Header Shrouds */}
          <mesh position={[-S3BOX_HEADER_X, 0.12, 0]} castShadow>
            <boxGeometry args={[0.26, 0.2, 3.16]} />
            <meshStandardMaterial color="#0b0f17" roughness={0.7} />
          </mesh>
          <mesh position={[S3BOX_HEADER_X, 0.12, 0]} castShadow>
            <boxGeometry args={[0.26, 0.2, 3.46]} />
            <meshStandardMaterial color="#0b0f17" roughness={0.7} />
          </mesh>
        </>
      ) : isArduino ? (
        /* ==================== ARDUINO UNO R3 (ATmega328P) ==================== */
        <>
          {/* Iconic Arduino Teal-Blue Solder Mask PCB */}
          <mesh castShadow receiveShadow position={[0, 0, 0]}>
            <boxGeometry args={[UNO_BOARD_WIDTH, UNO_BOARD_THICKNESS, UNO_BOARD_LENGTH]} />
            <meshStandardMaterial color="#006d77" roughness={0.48} metalness={0.14} />
          </mesh>

          {/* Subtle White Silkscreen Inner Perimeter */}
          <mesh position={[0, UNO_BOARD_THICKNESS / 2 + 0.004, 0]}>
            <boxGeometry args={[UNO_BOARD_WIDTH - 0.14, 0.004, UNO_BOARD_LENGTH - 0.14]} />
            <meshStandardMaterial color="#005a63" roughness={0.55} />
          </mesh>

          {/* 4 Mounting Holes (authentic Uno R3 layout) */}
          {[
            [-1.66, -2.36],
            [1.46, -2.36],
            [-1.66, 2.38],
            [1.62, 2.38],
          ].map(([x, z], idx) => (
            <mesh
              key={idx}
              position={[x, UNO_BOARD_THICKNESS / 2 + 0.008, z]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <ringGeometry args={[0.075, 0.125, 20]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.85} roughness={0.25} />
            </mesh>
          ))}

          {/* Classic Arduino Silkscreen Title */}
          <Text
            position={[-0.22, UNO_BOARD_THICKNESS / 2 + 0.012, -1.02]}
            rotation={[-Math.PI / 2, 0, 0]}
            fontSize={0.22}
            color="#f8fafc"
            anchorX="center"
            anchorY="middle"
          >
            ARDUINO UNO
          </Text>
          <Text
            position={[-0.22, UNO_BOARD_THICKNESS / 2 + 0.012, -0.76]}
            rotation={[-Math.PI / 2, 0, 0]}
            fontSize={0.1}
            color="#bae6fd"
            anchorX="center"
            anchorY="middle"
          >
            R3 · ATmega328P · 5V
          </Text>

          {/* USB Type-B Metallic Connector (Top-Left, overhanging -Z) */}
          <group
            position={[-0.96, UNO_BOARD_THICKNESS / 2 + 0.34, -2.38]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ARDUINO_UNO_ONBOARD_PARTS.usb_b });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow receiveShadow>
              <boxGeometry args={[0.92, 0.66, 1.1]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.88} roughness={0.22} />
            </mesh>
            {/* Dark USB-B opening front accent */}
            <mesh position={[0, 0.02, -0.552]}>
              <boxGeometry args={[0.54, 0.44, 0.02]} />
              <meshStandardMaterial color="#0f172a" roughness={0.8} />
            </mesh>
            {/* Live Serial Status Strip */}
            <mesh position={[0, 0.335, 0.15]}>
              <boxGeometry args={[0.6, 0.022, 0.09]} />
              <meshStandardMaterial
                color={usbConnected ? '#10b981' : '#38bdf8'}
                emissive={usbConnected ? '#10b981' : '#0284c7'}
                emissiveIntensity={usbConnected ? 2.8 : 0.6}
              />
            </mesh>
          </group>

          {/* 2.1 mm DC Barrel Power Jack (Top-Right / Side) */}
          <group
            position={[0.82, UNO_BOARD_THICKNESS / 2 + 0.3, -2.35]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ARDUINO_UNO_ONBOARD_PARTS.dc_jack });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow receiveShadow>
              <boxGeometry args={[0.68, 0.58, 0.96]} />
              <meshStandardMaterial color="#111827" roughness={0.55} />
            </mesh>
            <mesh position={[0, 0, -0.49]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.16, 0.16, 0.04, 16]} />
              <meshStandardMaterial color="#334155" metalness={0.5} />
            </mesh>
          </group>

          {/* ATmega16U2 USB-to-Serial Bridge QFP IC */}
          <group
            position={[-0.78, UNO_BOARD_THICKNESS / 2 + 0.06, -1.48]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ARDUINO_UNO_ONBOARD_PARTS.atmega16u2 });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.48, 0.11, 0.48]} />
              <meshStandardMaterial color="#1e2430" roughness={0.42} metalness={0.2} />
            </mesh>
            <Text
              position={[0, 0.062, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.072}
              color="#94a3b8"
              anchorX="center"
              anchorY="middle"
            >
              16U2
            </Text>
          </group>

          {/* NCP1117 5V Linear Regulator + Electrolytic Filter Caps */}
          <group
            position={[0.78, UNO_BOARD_THICKNESS / 2 + 0.08, -1.42]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ARDUINO_UNO_ONBOARD_PARTS.ncp1117 });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.42, 0.14, 0.34]} />
              <meshStandardMaterial color="#171c26" roughness={0.45} />
            </mesh>
            <mesh position={[-0.44, 0.08, 0.02]} castShadow>
              <cylinderGeometry args={[0.17, 0.17, 0.32, 16]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.22} />
            </mesh>
            <mesh position={[-0.44, 0.08, -0.36]} castShadow>
              <cylinderGeometry args={[0.17, 0.17, 0.32, 16]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.22} />
            </mesh>
          </group>

          {/* Iconic Socketed ATmega328P-PU 28-Pin DIP Microcontroller */}
          <group
            position={[0.15, UNO_BOARD_THICKNESS / 2 + 0.14, 0.85]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ARDUINO_UNO_ONBOARD_PARTS.atmega328p });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            {/* Black IC Socket */}
            <mesh position={[0, -0.05, 0]} castShadow>
              <boxGeometry args={[0.76, 0.1, 2.38]} />
              <meshStandardMaterial color="#0f141c" roughness={0.65} />
            </mesh>
            {/* ATmega328P DIP Package */}
            <mesh position={[0, 0.04, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.64, 0.15, 2.24]} />
              <meshStandardMaterial color="#1e2430" roughness={0.45} metalness={0.18} />
            </mesh>
            {/* 14 Silver DIP Legs on each side */}
            {Array.from({ length: 14 }).map((_, i) => {
              const legZ = -0.98 + i * 0.15;
              return (
                <group key={i}>
                  <mesh position={[-0.36, -0.02, legZ]}>
                    <boxGeometry args={[0.08, 0.12, 0.045]} />
                    <meshStandardMaterial color="#cbd5e1" metalness={0.9} roughness={0.2} />
                  </mesh>
                  <mesh position={[0.36, -0.02, legZ]}>
                    <boxGeometry args={[0.08, 0.12, 0.045]} />
                    <meshStandardMaterial color="#cbd5e1" metalness={0.9} roughness={0.2} />
                  </mesh>
                </group>
              );
            })}
            <Text
              position={[0, 0.122, 0]}
              rotation={[-Math.PI / 2, 0, Math.PI / 2]}
              fontSize={0.125}
              color="#cbd5e1"
              anchorX="center"
              anchorY="middle"
            >
              ATMEGA328P-PU
            </Text>
          </group>

          {/* 16 MHz Quartz Crystal Oscillator */}
          <mesh position={[-0.68, UNO_BOARD_THICKNESS / 2 + 0.08, 0.25]} castShadow>
            <boxGeometry args={[0.24, 0.14, 0.62]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.92} roughness={0.18} />
          </mesh>

          {/* Red Tactile RESET Button (clickable in 3D!) */}
          <group
            position={[-1.08, UNO_BOARD_THICKNESS / 2 + 0.08, 2.02]}
            onClick={(e) => {
              e.stopPropagation();
              onResetClick();
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ARDUINO_UNO_ONBOARD_PARTS.reset_btn });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.34, 0.1, 0.34]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.7} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0.08, 0]}>
              <cylinderGeometry args={[0.095, 0.095, 0.08, 16]} />
              <meshStandardMaterial color="#dc2626" roughness={0.4} />
            </mesh>
            <Text
              position={[0, 0.01, -0.26]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.085}
              color="#f8fafc"
              anchorX="center"
            >
              RESET
            </Text>
          </group>

          {/* 6-Pin ICSP Gold Header Block (Bottom Center) */}
          <group position={[0.05, UNO_BOARD_THICKNESS / 2 + 0.1, 2.28]}>
            <mesh castShadow>
              <boxGeometry args={[0.52, 0.1, 0.36]} />
              <meshStandardMaterial color="#0b0f17" roughness={0.7} />
            </mesh>
            {[-0.16, 0, 0.16].map((px, ix) =>
              [-0.08, 0.08].map((pz, iz) => (
                <mesh key={`${ix}-${iz}`} position={[px, 0.1, pz]}>
                  <cylinderGeometry args={[0.025, 0.025, 0.14, 8]} />
                  <meshStandardMaterial color="#eab308" metalness={0.85} roughness={0.25} />
                </mesh>
              )),
            )}
          </group>

          {/* Onboard Green Power (ON) LED */}
          <mesh position={[-0.78, UNO_BOARD_THICKNESS / 2 + 0.04, -0.35]}>
            <boxGeometry args={[0.12, 0.06, 0.07]} />
            <meshStandardMaterial color="#22c55e" emissive="#22c55e" emissiveIntensity={2.2} />
          </mesh>

          {/* Onboard Amber L (Pin 13) Activity LED */}
          <mesh position={[-0.78, UNO_BOARD_THICKNESS / 2 + 0.04, -0.56]}>
            <boxGeometry args={[0.12, 0.06, 0.07]} />
            <meshStandardMaterial
              ref={activityLedRef}
              color="#f59e0b"
              emissive="#f59e0b"
              emissiveIntensity={1.6}
            />
          </mesh>

          {/* Authentic Split Black Female Pin Header Shrouds (Left Power/Analog, Right High/Low Digital) */}
          <mesh position={[-UNO_HEADER_X, UNO_BOARD_THICKNESS / 2 + 0.1, -0.89]} castShadow>
            <boxGeometry args={[0.24, 0.2, 1.82]} />
            <meshStandardMaterial color="#0b0f17" roughness={0.7} />
          </mesh>
          <mesh position={[-UNO_HEADER_X, UNO_BOARD_THICKNESS / 2 + 0.1, 1.06]} castShadow>
            <boxGeometry args={[0.24, 0.2, 1.56]} />
            <meshStandardMaterial color="#0b0f17" roughness={0.7} />
          </mesh>
          <mesh position={[UNO_HEADER_X, UNO_BOARD_THICKNESS / 2 + 0.1, -1.22]} castShadow>
            <boxGeometry args={[0.24, 0.2, 1.82]} />
            <meshStandardMaterial color="#0b0f17" roughness={0.7} />
          </mesh>
          <mesh position={[UNO_HEADER_X, UNO_BOARD_THICKNESS / 2 + 0.1, 1.11]} castShadow>
            <boxGeometry args={[0.24, 0.2, 2.08]} />
            <meshStandardMaterial color="#0b0f17" roughness={0.7} />
          </mesh>
        </>
      ) : (
        /* ==================== ESP32 DEVKIT V1 (30-PIN) ==================== */
        <>
          {/* Main Matte-Black ESP32 DevKit V1 PCB */}
          <mesh castShadow receiveShadow position={[0, 0, 0]}>
            <boxGeometry args={[BOARD_WIDTH, BOARD_THICKNESS, BOARD_LENGTH]} />
            <meshStandardMaterial color="#111827" roughness={0.62} metalness={0.18} />
          </mesh>

          {/* Subtle Silkscreen Border Outline */}
          <mesh position={[0, BOARD_THICKNESS / 2 + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.01, 0.012, 4]} />
            <meshBasicMaterial color="#334155" />
          </mesh>

          {/* 4 Gold Corner Mounting Holes */}
          {[
            [-1.18, -2.55],
            [1.18, -2.55],
            [-1.18, 2.55],
            [1.18, 2.55],
          ].map(([x, z], idx) => (
            <mesh
              key={idx}
              position={[x, BOARD_THICKNESS / 2 + 0.005, z]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <ringGeometry args={[0.065, 0.11, 20]} />
              <meshStandardMaterial color="#eab308" metalness={0.85} roughness={0.25} />
            </mesh>
          ))}

          {/* PCB Meander Antenna (Top Section) */}
          <mesh position={[0, BOARD_THICKNESS / 2 + 0.003, -2.42]}>
            <boxGeometry args={[1.65, 0.008, 0.72]} />
            <meshStandardMaterial color="#1e293b" roughness={0.8} />
          </mesh>
          {antennaSegments.map((seg, i) => (
            <mesh key={i} position={seg.pos}>
              <boxGeometry args={seg.size} />
              <meshStandardMaterial color="#d4a017" metalness={0.9} roughness={0.2} />
            </mesh>
          ))}

          {/* ESP32-WROOM-32 Brushed Aluminum RF Shield Can */}
          <group
            position={[0, BOARD_THICKNESS / 2 + 0.16, -1.05]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_ONBOARD_PARTS.wroom });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow receiveShadow>
              <boxGeometry args={[1.76, 0.3, 1.88]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.82} roughness={0.26} />
            </mesh>
            <Text
              position={[0, 0.156, -0.22]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.14}
              color="#1e293b"
              anchorX="center"
              anchorY="middle"
            >
              ESP32-WROOM-32
            </Text>
            <Text
              position={[0, 0.156, 0.08]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.095}
              color="#334155"
              anchorX="center"
              anchorY="middle"
            >
              Wi-Fi + BLE · 240MHz
            </Text>
            <Text
              position={[0, 0.156, 0.35]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.085}
              color="#475569"
              anchorX="center"
              anchorY="middle"
            >
              MicroPython Ready
            </Text>
          </group>

          {/* CP2102 USB-to-UART Bridge IC */}
          <group
            position={[0.05, BOARD_THICKNESS / 2 + 0.05, 1.05]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_ONBOARD_PARTS.cp2102 });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.56, 0.1, 0.56]} />
              <meshStandardMaterial color="#1e2430" roughness={0.4} metalness={0.25} />
            </mesh>
            <Text
              position={[0, 0.056, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.085}
              color="#94a3b8"
              anchorX="center"
              anchorY="middle"
            >
              CP2102
            </Text>
          </group>

          {/* AMS1117-3.3 Voltage Regulator */}
          <group
            position={[-0.58, BOARD_THICKNESS / 2 + 0.075, 1.72]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_ONBOARD_PARTS.ams1117 });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.42, 0.13, 0.34]} />
              <meshStandardMaterial color="#171c26" roughness={0.45} metalness={0.2} />
            </mesh>
            <mesh position={[0, -0.02, -0.22]}>
              <boxGeometry args={[0.26, 0.05, 0.14]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.9} roughness={0.2} />
            </mesh>
            <Text
              position={[0, 0.072, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.068}
              color="#cbd5e1"
              anchorX="center"
              anchorY="middle"
            >
              AMS1117
            </Text>
          </group>

          {/* EN (Reset) Tactile Button */}
          <group
            position={[-0.64, BOARD_THICKNESS / 2 + 0.06, 2.28]}
            onClick={(e) => {
              e.stopPropagation();
              onResetClick();
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_ONBOARD_PARTS.en_btn });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.3, 0.09, 0.24]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0.07, 0]}>
              <cylinderGeometry args={[0.07, 0.07, 0.06, 16]} />
              <meshStandardMaterial color="#334155" roughness={0.5} />
            </mesh>
            <Text
              position={[0, 0.01, -0.2]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.08}
              color="#e2e8f0"
              anchorX="center"
            >
              EN
            </Text>
          </group>

          {/* BOOT (GPIO 0) Tactile Button */}
          <group
            position={[0.64, BOARD_THICKNESS / 2 + 0.06, 2.28]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_ONBOARD_PARTS.boot_btn });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.3, 0.09, 0.24]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0.07, 0]}>
              <cylinderGeometry args={[0.07, 0.07, 0.06, 16]} />
              <meshStandardMaterial color="#334155" roughness={0.5} />
            </mesh>
            <Text
              position={[0, 0.01, -0.2]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.08}
              color="#e2e8f0"
              anchorX="center"
            >
              BOOT
            </Text>
          </group>

          {/* Onboard Red Power LED */}
          <mesh position={[-0.22, BOARD_THICKNESS / 2 + 0.04, 1.92]}>
            <boxGeometry args={[0.1, 0.06, 0.06]} />
            <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={2.2} />
          </mesh>

          {/* Onboard Blue GPIO 2 LED */}
          <mesh position={[0.28, BOARD_THICKNESS / 2 + 0.04, 1.92]}>
            <boxGeometry args={[0.1, 0.06, 0.06]} />
            <meshStandardMaterial
              ref={activityLedRef}
              color="#38bdf8"
              emissive="#38bdf8"
              emissiveIntensity={1.5}
            />
          </mesh>

          {/* USB-C / Micro-USB Port Connector */}
          <group
            position={[0, BOARD_THICKNESS / 2 + 0.11, 2.6]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverChange({ kind: 'onboard', part: ESP32_ONBOARD_PARTS.usb });
            }}
            onPointerOut={() => onHoverChange(null)}
          >
            <mesh castShadow>
              <boxGeometry args={[0.78, 0.22, 0.56]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.9} roughness={0.22} />
            </mesh>
            <mesh position={[0, 0.115, 0.12]}>
              <boxGeometry args={[0.52, 0.02, 0.07]} />
              <meshStandardMaterial
                color={usbConnected ? '#10b981' : '#38bdf8'}
                emissive={usbConnected ? '#10b981' : '#0284c7'}
                emissiveIntensity={usbConnected ? 2.8 : 0.6}
              />
            </mesh>
          </group>

          {/* Left & Right Black Pin Header Shrouds */}
          {[-PIN_HEADER_X, PIN_HEADER_X].map((x, idx) => (
            <mesh key={idx} position={[x, BOARD_THICKNESS / 2 + 0.07, 0.0]} castShadow>
              <boxGeometry args={[0.22, 0.14, 3.85]} />
              <meshStandardMaterial color="#0b0f17" roughness={0.7} />
            </mesh>
          ))}
        </>
      )}

      {/* Interactive Gold Header Pins (shared renderer for ESP32 & Arduino Uno R3) */}
      {profile.pins.map((pin) => {
        const wired = occupiedPinMap.get(pin.id) ?? [];
        const isWired = wired.length > 0;
        const isError = highlightedErrorPin === pin.id;
        const isSelected = selectedPinId === pin.id;

        let capColor = '#d4a017'; // default gold
        let emissive = '#000000';
        let emissiveIntensity = 0;

        if (isError) {
          capColor = '#ef4444';
          emissive = '#ef4444';
          emissiveIntensity = 2.4;
        } else if (isSelected) {
          capColor = '#22d3ee';
          emissive = '#22d3ee';
          emissiveIntensity = 1.8;
        } else if (wiringModeComponent) {
          const isRail =
            pin.capabilities.includes('POWER_3V3') ||
            pin.capabilities.includes('POWER_5V') ||
            pin.capabilities.includes('GND') ||
            pin.capabilities.includes('RESET');
          const lacksCapability =
            (wiringModeComponent.requiredCapability === 'PWM' &&
              !pin.capabilities.includes('PWM')) ||
            (wiringModeComponent.requiredCapability === 'ADC1' &&
              !pin.capabilities.includes('ADC1')) ||
            (wiringModeComponent.protocol === 'I2C' &&
              pin.id !== profile.i2cSdaPin &&
              pin.id !== profile.i2cSclPin);

          if (
            isRail ||
            pin.uartReserved ||
            (pin.inputOnly && wiringModeComponent.requiredCapability !== 'ADC1') ||
            lacksCapability
          ) {
            capColor = '#f87171';
            emissive = '#dc2626';
            emissiveIntensity = 0.55;
          } else if (pin.strapping) {
            capColor = '#fbbf24';
            emissive = '#d97706';
            emissiveIntensity = 0.5;
          } else if (pin.gpio !== null) {
            capColor = '#34d399';
            emissive = '#059669';
            emissiveIntensity = 0.7;
          }
        } else if (isWired) {
          capColor = wired[0].customColor || wired[0].wireColor;
          emissive = wired[0].customColor || wired[0].wireColor;
          emissiveIntensity = 0.8;
        } else if (pin.id === '3V3') {
          capColor = '#f87171';
        } else if (pin.id === 'VIN' || pin.id === '5V') {
          capColor = '#fb923c';
        } else if (pin.capabilities.includes('GND')) {
          capColor = '#64748b';
        } else if (pin.strapping) {
          capColor = '#f59e0b';
        }

        const labelX =
          pin.side === 'left'
            ? pin.position3D[0] - (isArduino || isS3Box ? 0.36 : 0.34)
            : pin.position3D[0] + (isArduino || isS3Box ? 0.36 : 0.34);

        const pinMeshY = isS3Box
          ? pin.position3D[1] + 0.02
          : boardT / 2 + (isArduino ? 0.2 : 0.16);
        const haloY = isS3Box ? pin.position3D[1] + 0.12 : boardT / 2 + 0.26;
        const labelY = isS3Box ? 0.04 : boardT / 2 + 0.02;

        return (
          <group key={pin.id}>
            <mesh
              position={[pin.position3D[0], pinMeshY, pin.position3D[2]]}
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                onPinClick(pin);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'pointer';
                onHoverChange({ kind: 'pin', pin, wiredComponents: wired });
              }}
              onPointerOut={() => {
                document.body.style.cursor = 'auto';
                onHoverChange(null);
              }}
            >
              {isArduino || isS3Box ? (
                <boxGeometry args={[0.11, 0.14, 0.11]} />
              ) : (
                <cylinderGeometry args={[0.045, 0.045, 0.24, 10]} />
              )}
              <meshStandardMaterial
                color={capColor}
                emissive={emissive}
                emissiveIntensity={emissiveIntensity}
                metalness={0.7}
                roughness={0.25}
              />
            </mesh>

            {/* Pulsing red guardrail / debug halo */}
            {isError && (
              <mesh
                ref={errorHaloRef}
                position={[pin.position3D[0], haloY, pin.position3D[2]]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <ringGeometry args={[0.09, 0.16, 20]} />
                <meshBasicMaterial
                  color="#ef4444"
                  side={THREE.DoubleSide}
                  transparent
                  opacity={0.9}
                />
              </mesh>
            )}

            {/* Pin Silkscreen Label */}
            <Text
              position={[labelX, labelY, pin.position3D[2]]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.095}
              color={isError ? '#fca5a5' : isWired ? '#67e8f9' : isArduino || isS3Box ? '#e2e8f0' : '#94a3b8'}
              anchorX={pin.side === 'left' ? 'right' : 'left'}
              anchorY="middle"
            >
              {pin.label}
            </Text>
          </group>
        );
      })}
    </group>
  );
}
