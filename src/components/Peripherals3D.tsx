import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import type { ActiveComponentView } from '../data/catalog';
import type { HoverTarget } from './Board3D';
import { getComponentFootprint, resolvePeripheralPosition } from '../engine/collision3D';
import {
  computeLightShowIntensity,
  type LightShowPattern,
} from '../engine/lightShowOled';
import type { BoardCaseId } from '../data/boardCases';
import type { BoardId } from '../data/boardProfiles';
import type { MelodyConfig } from '../engine/audioEngine';

export interface SimulationVisualState {
  dinoCanvas: HTMLCanvasElement;
  activeCaseId: BoardCaseId;
  lightShowPattern: LightShowPattern;
  jumpPulse: number; // 0..1 while jumping / glowing
  buzzerRingPulse: number; // 0..1 expanding acoustic wave
  milestonePulse: number; // 0..1 on 100-pt milestones
  buttonPressed: boolean; // true while 3D Push Button or Spacebar is held down
  isGameOver: boolean; // true when Dino hits a cactus / barrier
  isJumping: boolean;
  isPlaying: boolean;
  jinglePlaying: boolean; // true while melody is playing
  jingleBeat: number; // active melody note index
  songConfig: MelodyConfig;
  score: number;
  rotarySpeed: number; // 0.5..2.0
  nightMode: boolean;
  temperatureC: number;
  humidityPct: number;
  ultrasonicCm: number;
  codeRingMode: 'off' | 'reactive' | 'unconditional';
}

interface Peripherals3DProps {
  boardId: BoardId;
  attached: ActiveComponentView[];
  boardOffset: [number, number, number];
  simRef: React.MutableRefObject<SimulationVisualState>;
  onHoverChange: (target: HoverTarget) => void;
  onPushButtonPress: () => void;
  onButtonHoldChange: (pressed: boolean) => void;
  onMoveComponent: (instanceId: string, position: [number, number, number]) => void;
  onDragStateChange: (dragging: boolean) => void;
}

export function Peripherals3D({
  boardId,
  attached,
  boardOffset,
  simRef,
  onHoverChange,
  onPushButtonPress,
  onButtonHoldChange,
  onMoveComponent,
  onDragStateChange,
}: Peripherals3DProps) {
  const oledTexture = useMemo(() => {
    const tex = new THREE.CanvasTexture(simRef.current.dinoCanvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [simRef]);

  useEffect(() => {
    return () => {
      oledTexture.dispose();
    };
  }, [oledTexture]);

  useFrame(() => {
    oledTexture.needsUpdate = true;
  });

  return (
    <group>
      {attached.map((comp) => (
        <PeripheralMesh
          key={comp.instanceId}
          boardId={boardId}
          component={comp}
          boardOffset={boardOffset}
          oledTexture={oledTexture}
          simRef={simRef}
          onHoverChange={onHoverChange}
          onPushButtonPress={onPushButtonPress}
          onButtonHoldChange={onButtonHoldChange}
          onMoveComponent={onMoveComponent}
          onDragStateChange={onDragStateChange}
        />
      ))}
    </group>
  );
}

interface PeripheralMeshProps {
  boardId: BoardId;
  component: ActiveComponentView;
  boardOffset: [number, number, number];
  oledTexture: THREE.CanvasTexture;
  simRef: React.MutableRefObject<SimulationVisualState>;
  onHoverChange: (target: HoverTarget) => void;
  onPushButtonPress: () => void;
  onButtonHoldChange: (pressed: boolean) => void;
  onMoveComponent: (instanceId: string, position: [number, number, number]) => void;
  onDragStateChange: (dragging: boolean) => void;
}

function PeripheralMesh({
  boardId,
  component,
  boardOffset,
  oledTexture,
  simRef,
  onHoverChange,
  onPushButtonPress,
  onButtonHoldChange,
  onMoveComponent,
  onDragStateChange,
}: PeripheralMeshProps) {
  const { camera, gl } = useThree();

  const [isDragging, setIsDragging] = useState(false);
  const [isBlockedByBoard, setIsBlockedByBoard] = useState(false);
  const cleanupDragRef = useRef<(() => void) | null>(null);

  const bulbMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const bulbAuraRef = useRef<THREE.Mesh | null>(null);
  const bulbLightRef = useRef<THREE.PointLight | null>(null);
  const acousticRing1Ref = useRef<THREE.Mesh | null>(null);
  const acousticRing2Ref = useRef<THREE.Mesh | null>(null);
  const servoHornRef = useRef<THREE.Group | null>(null);
  const buttonCapRef = useRef<THREE.Mesh | null>(null);
  const buttonDepressRef = useRef(0);
  const neoRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const neoHaloRef = useRef<THREE.Mesh | null>(null);
  const neoLightRef = useRef<THREE.PointLight | null>(null);
  const rotaryKnobRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.();
    };
  }, []);

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    const sim = simRef.current;

    // 1. Light Bulb LED Emissive + Radiant Shine Aura + Unlit/Lit Glass Color + 3D PointLight
    if (bulbMatRef.current && bulbLightRef.current) {
      let intensity = 0;
      const lastBeatIdx = Math.max(0, (sim.songConfig?.notes?.length || 11) - 1);
      switch (component.behavior) {
        case 'flash_wave_1':
          intensity =
            sim.activeCaseId === 'jingle-bells'
              ? sim.jinglePlaying
                ? sim.jingleBeat % 3 === 0 || sim.jingleBeat === lastBeatIdx
                  ? 1.0
                  : 0.12
                : Math.floor(t * 2.2) % 3 === 0
                  ? 0.72
                  : 0.08
              : computeLightShowIntensity(0, t, sim.rotarySpeed, sim.lightShowPattern);
          break;
        case 'flash_wave_2':
          intensity =
            sim.activeCaseId === 'jingle-bells'
              ? sim.jinglePlaying
                ? sim.jingleBeat % 3 === 1 || sim.jingleBeat === lastBeatIdx
                  ? 1.0
                  : 0.12
                : Math.floor(t * 2.2) % 3 === 1
                  ? 0.72
                  : 0.08
              : computeLightShowIntensity(1, t, sim.rotarySpeed, sim.lightShowPattern);
          break;
        case 'flash_wave_3':
          intensity =
            sim.activeCaseId === 'jingle-bells'
              ? sim.jinglePlaying
                ? sim.jingleBeat % 3 === 2 || sim.jingleBeat === lastBeatIdx
                  ? 1.0
                  : 0.12
                : Math.floor(t * 2.2) % 3 === 2
                  ? 0.72
                  : 0.08
              : computeLightShowIntensity(2, t, sim.rotarySpeed, sim.lightShowPattern);
          break;
        case 'flash_wave_4':
          intensity = computeLightShowIntensity(3, t, sim.rotarySpeed, sim.lightShowPattern);
          break;
        case 'shimmer':
          intensity = computeLightShowIntensity(0, t, sim.rotarySpeed, 'SPARKLE');
          break;
        case 'on_game_over':
          intensity = sim.isGameOver ? 1 : 0;
          break;
        case 'when_not_game_over':
          intensity = sim.isGameOver ? 0 : 1;
          break;
        case 'blink_on_game_over':
          intensity = sim.isGameOver && Math.sin(t * 14) > 0 ? 1 : 0;
          break;
        case 'on_milestone':
          intensity = sim.milestonePulse;
          break;
        case 'when_night':
          intensity = sim.nightMode ? 1 : 0;
          break;
        case 'when_near':
          intensity = sim.ultrasonicCm < 15 ? 1 : 0;
          break;
        case 'when_button_not_pressed':
          intensity = sim.buttonPressed ? 0 : 1;
          break;
        case 'when_button_pressed':
          intensity = sim.buttonPressed ? 1 : 0;
          break;
        case 'always_on':
          intensity = 1;
          break;
        case 'always_off':
          intensity = 0;
          break;
        case 'blink':
          intensity = Math.sin(t * 6.283) > 0 ? 1 : 0;
          break;
        case 'on_jump':
        case 'default':
        default:
          intensity = sim.jumpPulse;
          break;
      }

      const litHex =
        component.customColor ||
        (component.effectiveId === 'led-ws2812-single' ? '#38bdf8' : '#fef08a');
      const litColor = new THREE.Color(litHex);
      const unlitColor = litColor.clone().multiplyScalar(0.24);

      if (intensity > 0.02) {
        bulbMatRef.current.color.copy(litColor);
        bulbMatRef.current.emissive.copy(litColor);
        bulbMatRef.current.emissiveIntensity = 0.55 + intensity * 4.2;
        bulbMatRef.current.opacity = 0.96;
        bulbLightRef.current.intensity = intensity * 7.5;
        if (bulbAuraRef.current) {
          bulbAuraRef.current.visible = true;
          bulbAuraRef.current.scale.setScalar(1.0 + intensity * 0.55);
          const auraMat = bulbAuraRef.current.material as THREE.MeshBasicMaterial;
          auraMat.color.copy(litColor);
          auraMat.opacity = intensity * 0.34;
        }
      } else {
        // Clearly unlit dark tinted glass when OFF
        bulbMatRef.current.color.copy(unlitColor);
        bulbMatRef.current.emissive.set('#000000');
        bulbMatRef.current.emissiveIntensity = 0;
        bulbMatRef.current.opacity = 0.65;
        bulbLightRef.current.intensity = 0;
        if (bulbAuraRef.current) {
          bulbAuraRef.current.visible = false;
        }
      }
    }

    // 2. Ring Bell (Piezo Buzzer) Expanding 3D Acoustic Rings
    if (acousticRing1Ref.current && acousticRing2Ref.current) {
      const p = sim.buzzerRingPulse;
      if (p > 0.02) {
        const progress = 1 - p;
        acousticRing1Ref.current.visible = true;
        acousticRing1Ref.current.scale.setScalar(1 + progress * 2.2);
        acousticRing1Ref.current.position.y = 0.28 + progress * 0.55;
        (acousticRing1Ref.current.material as THREE.MeshBasicMaterial).opacity = p * 0.85;

        acousticRing2Ref.current.visible = true;
        acousticRing2Ref.current.scale.setScalar(0.75 + progress * 1.5);
        acousticRing2Ref.current.position.y = 0.22 + progress * 0.35;
        (acousticRing2Ref.current.material as THREE.MeshBasicMaterial).opacity = p * 0.6;
      } else {
        acousticRing1Ref.current.visible = false;
        acousticRing2Ref.current.visible = false;
      }
    }

    // 3. SG90 / MG90S Servo Horn Wave on Score Milestone or Jingle Bells beat
    if (servoHornRef.current) {
      const wave =
        sim.activeCaseId === 'jingle-bells' && sim.jinglePlaying
          ? Math.sin(t * 10) * 0.65
          : sim.milestonePulse > 0.05
            ? Math.sin(t * 16) * 0.9 * sim.milestonePulse
            : Math.sin(t * 1.2) * 0.08;
      servoHornRef.current.rotation.y = wave;
    }

    // 4. Push Button Physical Spring Return (stays depressed while held!)
    if (buttonCapRef.current) {
      if (sim.buttonPressed) {
        buttonDepressRef.current = 1.0;
      } else if (buttonDepressRef.current > 0) {
        buttonDepressRef.current = Math.max(0, buttonDepressRef.current - delta * 6);
      }
      buttonCapRef.current.position.y = 0.19 - buttonDepressRef.current * 0.08;
    }

    // 5. WS2812B / SK6812 8-LED RGB(W) Ring — Unlit by default; lights up & rings ONLY when code triggers it
    if (component.baseId === 'neopixel-ring') {
      const isSk6812 = component.effectiveId === 'sk6812-ring';
      let ringIntensity = 0;

      if (sim.codeRingMode === 'off') {
        ringIntensity = 0;
      } else if (sim.codeRingMode === 'unconditional' && component.behavior === 'default') {
        ringIntensity = 1;
      } else {
        switch (component.behavior) {
          case 'always_on':
            ringIntensity = 1;
            break;
          case 'always_off':
            ringIntensity = 0;
            break;
          case 'blink':
            ringIntensity = Math.sin(t * 6.283) > 0 ? 1 : 0;
            break;
          case 'on_jump':
            ringIntensity = sim.jumpPulse;
            break;
          case 'on_game_over':
            ringIntensity = sim.isGameOver ? 1 : 0;
            break;
          case 'when_not_game_over':
            ringIntensity = sim.isGameOver ? 0 : 1;
            break;
          case 'blink_on_game_over':
            ringIntensity = sim.isGameOver && Math.sin(t * 14) > 0 ? 1 : 0;
            break;
          case 'on_milestone':
            ringIntensity = sim.milestonePulse;
            break;
          case 'when_night':
            ringIntensity = sim.nightMode ? 1 : 0;
            break;
          case 'when_near':
            ringIntensity = sim.ultrasonicCm < 15 ? 1 : 0;
            break;
          case 'when_button_pressed':
            ringIntensity = sim.buttonPressed ? 1 : 0;
            break;
          case 'when_button_not_pressed':
            ringIntensity = sim.buttonPressed ? 0 : 1;
            break;
          case 'flash_wave_1':
            ringIntensity =
              sim.activeCaseId === 'jingle-bells'
                ? sim.jinglePlaying
                  ? 1
                  : 0
                : computeLightShowIntensity(0, t, sim.rotarySpeed, sim.lightShowPattern);
            break;
          case 'flash_wave_2':
            ringIntensity =
              sim.activeCaseId === 'jingle-bells'
                ? sim.jinglePlaying
                  ? 1
                  : 0
                : computeLightShowIntensity(1, t, sim.rotarySpeed, sim.lightShowPattern);
            break;
          case 'flash_wave_3':
            ringIntensity =
              sim.activeCaseId === 'jingle-bells'
                ? sim.jinglePlaying
                  ? 1
                  : 0
                : computeLightShowIntensity(2, t, sim.rotarySpeed, sim.lightShowPattern);
            break;
          case 'flash_wave_4':
            ringIntensity = computeLightShowIntensity(3, t, sim.rotarySpeed, sim.lightShowPattern);
            break;
          case 'shimmer':
            ringIntensity = computeLightShowIntensity(0, t, sim.rotarySpeed, 'SPARKLE');
            break;
          case 'default':
          default:
            // Starts OFF when placed on the workbench; rings ONLY when firmware triggers it
            if (sim.activeCaseId === 'dino-arcade') {
              ringIntensity = sim.milestonePulse;
            } else if (sim.activeCaseId === 'jingle-bells') {
              ringIntensity = sim.jinglePlaying ? 1 : 0;
            } else {
              ringIntensity = 0;
            }
            break;
        }
      }

      const customCol = component.customColor ? new THREE.Color(component.customColor) : null;
      const pulseWave = (t * 2.4) % 1;

      if (ringIntensity > 0.02) {
        for (let i = 0; i < 8; i++) {
          const mat = neoRefs.current[i];
          if (!mat) continue;
          const phase = (t * 2.8 + i / 8) % 1;
          // Traveling ring-sweep brightness wave around the 8 LEDs
          const sweep = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * 9.0 - (i / 8) * Math.PI * 2), 1.6);
          const color = customCol
            ? customCol.clone()
            : new THREE.Color().setHSL(
                isSk6812 ? 0.52 + phase * 0.16 : phase,
                isSk6812 ? 0.55 : 0.95,
                isSk6812 ? 0.68 : 0.55,
              );
          mat.color.copy(color);
          mat.emissive.copy(color);
          mat.emissiveIntensity = (0.7 + sweep * 2.4) * ringIntensity;
        }

        if (neoHaloRef.current) {
          neoHaloRef.current.visible = true;
          neoHaloRef.current.scale.setScalar(1.0 + pulseWave * 0.85);
          neoHaloRef.current.position.y = 0.13 + pulseWave * 0.22;
          const haloMat = neoHaloRef.current.material as THREE.MeshBasicMaterial;
          const haloColor = customCol
            ? customCol
            : new THREE.Color().setHSL((t * 0.45) % 1, isSk6812 ? 0.5 : 0.9, 0.62);
          haloMat.color.copy(haloColor);
          haloMat.opacity = (1 - pulseWave) * 0.62 * ringIntensity;
        }

        if (neoLightRef.current) {
          neoLightRef.current.color.copy(
            customCol ?? new THREE.Color().setHSL((t * 0.45) % 1, 0.85, 0.6),
          );
          neoLightRef.current.intensity = ringIntensity * 3.8;
        }
      } else {
        // Clearly unlit dark SMD 5050 LED diffusers when OFF
        for (let i = 0; i < 8; i++) {
          const mat = neoRefs.current[i];
          if (!mat) continue;
          mat.color.set(isSk6812 ? '#64748b' : '#475569');
          mat.emissive.set('#000000');
          mat.emissiveIntensity = 0;
        }
        if (neoHaloRef.current) {
          neoHaloRef.current.visible = false;
        }
        if (neoLightRef.current) {
          neoLightRef.current.intensity = 0;
        }
      }
    }

    // 6. Rotary Encoder Knob Angle reflects Dino Speed
    if (rotaryKnobRef.current) {
      rotaryKnobRef.current.rotation.y = (sim.rotarySpeed - 1.0) * 2.2;
    }
  });

  const [x, y, z] = component.slotPosition3D;
  const footprint = getComponentFootprint(component.baseId, component.effectiveId);
  const ringRadius = Math.max(footprint.halfW, footprint.halfD) + 0.12;

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    // Only drag on primary mouse button / touch
    if (e.button !== 0) return;
    e.stopPropagation();

    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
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

    // Convert world hit into board-assembly local space
    const offsetX = x - (initialHit.x - boardOffset[0]);
    const offsetZ = z - (initialHit.z - boardOffset[2]);
    const startX = x;
    const startZ = z;
    let didDrag = false;

    setIsDragging(true);
    setIsBlockedByBoard(false);
    onDragStateChange(true);
    document.body.style.cursor = 'grabbing';

    if (component.baseId === 'button-tactile') {
      onButtonHoldChange(true);
    }

    const handleWindowMove = (moveEvent: PointerEvent) => {
      const hit = projectClientToPlane(moveEvent.clientX, moveEvent.clientY);
      if (!hit) return;

      const desiredX = hit.x - boardOffset[0] + offsetX;
      const desiredZ = hit.z - boardOffset[2] + offsetZ;

      if (Math.hypot(desiredX - startX, desiredZ - startZ) > 0.06) {
        didDrag = true;
        if (component.baseId === 'button-tactile') {
          onButtonHoldChange(false);
        }
      }

      const resolved = resolvePeripheralPosition(
        component.baseId,
        component.effectiveId,
        desiredX,
        y,
        desiredZ,
        boardId,
      );
      setIsBlockedByBoard(resolved.blockedByBoard);
      onMoveComponent(component.instanceId, resolved.position);
    };

    const stopDragging = () => {
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', handleWindowUp);
      window.removeEventListener('pointercancel', handleWindowCancel);
      cleanupDragRef.current = null;
      setIsDragging(false);
      setIsBlockedByBoard(false);
      onDragStateChange(false);
      if (component.baseId === 'button-tactile') {
        onButtonHoldChange(false);
      }
      document.body.style.cursor = 'auto';
    };

    const handleWindowUp = () => {
      stopDragging();
      // Preserve tactile push button click-to-jump when pointer wasn't dragged
      if (component.baseId === 'button-tactile' && !didDrag) {
        buttonDepressRef.current = 1.0;
        onPushButtonPress();
      }
    };

    const handleWindowCancel = () => {
      stopDragging();
    };

    cleanupDragRef.current = stopDragging;
    window.addEventListener('pointermove', handleWindowMove);
    window.addEventListener('pointerup', handleWindowUp);
    window.addEventListener('pointercancel', handleWindowCancel);
  };

  const liftY = isDragging ? 0.08 : 0;

  return (
    <group
      position={[x, y + liftY, z]}
      onPointerDown={handlePointerDown}
      onPointerOver={(e) => {
        e.stopPropagation();
        if (!isDragging) {
          document.body.style.cursor = 'grab';
        }
        onHoverChange({ kind: 'peripheral', component });
      }}
      onPointerOut={() => {
        if (!isDragging) {
          document.body.style.cursor = 'auto';
        }
        onHoverChange(null);
      }}
    >
      {/* Drag Selection & Board-Collision Feedback Ring */}
      {isDragging && (
        <mesh position={[0, -y - liftY + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[ringRadius - 0.06, ringRadius, 36]} />
          <meshBasicMaterial
            color={isBlockedByBoard ? '#f87171' : '#e6b34a'}
            transparent
            opacity={0.9}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Floating Name + Pin Tag */}
      <Text
        position={[0, -y - liftY + 0.04, 0.82]}
        rotation={[-Math.PI / 2, 0, 0]}
        fontSize={0.14}
        color={isDragging ? '#e6b34a' : component.isSwapped ? '#fde047' : '#cbd5e1'}
        anchorX="center"
      >
        {component.shortName} ({component.primaryPin})
      </Text>

      {/* 1. OLED DISPLAY (SSD1306 / SH1106) with Live 128x64 CanvasTexture (tilted toward viewer) */}
      {component.baseId === 'oled-ssd1306' && (
        <group rotation={[0.28, -0.25, 0]}>
          {/* Carrier PCB */}
          <mesh castShadow receiveShadow>
            <boxGeometry
              args={
                component.effectiveId === 'oled-sh1106' ? [1.72, 0.1, 1.32] : [1.48, 0.1, 1.12]
              }
            />
            <meshStandardMaterial color="#1d4ed8" roughness={0.55} metalness={0.2} />
          </mesh>
          {/* Dark Glass Bezel */}
          <mesh position={[0, 0.065, 0.03]}>
            <boxGeometry
              args={
                component.effectiveId === 'oled-sh1106' ? [1.56, 0.04, 0.94] : [1.34, 0.04, 0.8]
              }
            />
            <meshStandardMaterial color="#020617" roughness={0.18} metalness={0.4} />
          </mesh>
          {/* Live 128x64 Chrome Dino OLED Screen */}
          <mesh position={[0, 0.09, 0.03]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry
              args={component.effectiveId === 'oled-sh1106' ? [1.44, 0.72] : [1.24, 0.62]}
            />
            <meshBasicMaterial map={oledTexture} toneMapped={false} />
          </mesh>
        </group>
      )}

      {/* 2. RING BELL (Passive/Active Piezo Buzzer) + Expanding 3D Acoustic Rings */}
      {component.baseId === 'buzzer-passive' && (
        <group>
          <mesh castShadow position={[0, 0, 0]}>
            <boxGeometry args={[0.92, 0.08, 0.92]} />
            <meshStandardMaterial color="#1e293b" roughness={0.6} />
          </mesh>
          <mesh castShadow position={[0, 0.18, 0]}>
            <cylinderGeometry args={[0.34, 0.34, 0.28, 28]} />
            <meshStandardMaterial
              color={component.effectiveId === 'buzzer-active' ? '#334155' : '#0f172a'}
              roughness={0.35}
            />
          </mesh>
          {/* Brass Sound Aperture */}
          <mesh position={[0, 0.325, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 0.02, 16]} />
            <meshStandardMaterial color="#eab308" metalness={0.85} roughness={0.2} />
          </mesh>
          {/* Animated 3D Acoustic Rings */}
          <mesh ref={acousticRing1Ref} visible={false} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.32, 0.39, 32]} />
            <meshBasicMaterial color="#facc15" transparent opacity={0.8} side={THREE.DoubleSide} />
          </mesh>
          <mesh ref={acousticRing2Ref} visible={false} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.24, 0.29, 32]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.6} side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}

      {/* 3. LIGHT BULB (High-Bright LED / Single NeoPixel) + Dynamic 3D PointLight */}
      {component.baseId === 'led-bulb' && (
        <group>
          {/* Socket Base */}
          <mesh castShadow position={[0, -0.04, 0]}>
            <cylinderGeometry args={[0.28, 0.32, 0.2, 20]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.25} />
          </mesh>
          {/* Glowing Frosted Bulb Dome */}
          <mesh castShadow position={[0, 0.28, 0]}>
            <sphereGeometry args={[0.32, 24, 24]} />
            <meshStandardMaterial
              ref={bulbMatRef}
              color={
                component.customColor ||
                (component.effectiveId === 'led-ws2812-single' ? '#38bdf8' : '#fef08a')
              }
              emissive={
                component.customColor ||
                (component.effectiveId === 'led-ws2812-single' ? '#38bdf8' : '#f59e0b')
              }
              emissiveIntensity={0.3}
              transparent
              opacity={0.92}
              roughness={0.18}
            />
          </mesh>
          {/* Additive Radiant Shine Halo when Flashing */}
          <mesh ref={bulbAuraRef} visible={false} position={[0, 0.28, 0]}>
            <sphereGeometry args={[0.42, 20, 20]} />
            <meshBasicMaterial
              color={component.customColor || '#fbbf24'}
              transparent
              opacity={0.25}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
          {/* Real 3D Dynamic PointLight casting across ESP32 PCB */}
          <pointLight
            ref={bulbLightRef}
            position={[-0.2, 0.55, 0]}
            color={
              component.customColor ||
              (component.effectiveId === 'led-ws2812-single' ? '#38bdf8' : '#fbbf24')
            }
            intensity={0}
            distance={8}
            decay={1.6}
          />
        </group>
      )}

      {/* 4. TACTILE PUSH BUTTON (Click to jump, Drag to move) */}
      {component.baseId === 'button-tactile' && (
        <group>
          <mesh castShadow>
            <boxGeometry args={[0.88, 0.14, 0.88]} />
            <meshStandardMaterial
              color={component.effectiveId === 'button-ttp223' ? '#dc2626' : '#1e293b'}
              roughness={0.5}
            />
          </mesh>
          <mesh ref={buttonCapRef} castShadow position={[0, 0.19, 0]}>
            <cylinderGeometry args={[0.28, 0.3, 0.22, 24]} />
            <meshStandardMaterial
              color={component.effectiveId === 'button-ttp223' ? '#f87171' : '#10b981'}
              emissive={component.effectiveId === 'button-ttp223' ? '#991b1b' : '#047857'}
              emissiveIntensity={0.35}
              roughness={0.3}
            />
          </mesh>
          <Text
            position={[0, 0.32, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            fontSize={0.11}
            color="#ffffff"
            anchorX="center"
          >
            {simRef.current.activeCaseId === 'bulb-lightshow' ? 'MODE' : 'JUMP'}
          </Text>
        </group>
      )}

      {/* 5. WS2812B / SK6812 8-LED RGB(W) RING (Unlit by default; rings when triggered by code) */}
      {component.baseId === 'neopixel-ring' && (
        <group>
          <mesh castShadow rotation={[-Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.56, 0.12, 12, 32]} />
            <meshStandardMaterial
              color={component.effectiveId === 'sk6812-ring' ? '#f8fafc' : '#0f172a'}
              roughness={0.5}
            />
          </mesh>
          {/* Expanding luminous ring-wave pulse halo (visible only while ringing) */}
          <mesh ref={neoHaloRef} position={[0, 0.13, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
            <ringGeometry args={[0.58, 0.72, 32]} />
            <meshBasicMaterial
              color="#38bdf8"
              transparent
              opacity={0}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <pointLight ref={neoLightRef} position={[0, 0.45, 0]} color="#38bdf8" intensity={0} distance={4.2} decay={2} />
          {Array.from({ length: 8 }).map((_, idx) => {
            const angle = (idx / 8) * Math.PI * 2;
            const lx = Math.cos(angle) * 0.56;
            const lz = Math.sin(angle) * 0.56;
            return (
              <mesh key={idx} position={[lx, 0.12, lz]}>
                <boxGeometry args={[0.14, 0.08, 0.14]} />
                <meshStandardMaterial
                  ref={(el) => {
                    neoRefs.current[idx] = el;
                  }}
                  color={component.effectiveId === 'sk6812-ring' ? '#64748b' : '#475569'}
                  emissive="#000000"
                  emissiveIntensity={0}
                  roughness={0.35}
                />
              </mesh>
            );
          })}
        </group>
      )}

      {/* 6. SG90 / MG90S MICRO SERVO MOTOR */}
      {component.baseId === 'servo-sg90' && (
        <group>
          <mesh castShadow position={[0, 0.14, 0]}>
            <boxGeometry args={[0.92, 0.52, 0.52]} />
            <meshStandardMaterial
              color={component.effectiveId === 'servo-mg90s' ? '#334155' : '#2563eb'}
              metalness={component.effectiveId === 'servo-mg90s' ? 0.65 : 0.15}
              roughness={0.35}
            />
          </mesh>
          {/* Mounting Ears */}
          <mesh position={[0, 0.24, 0]}>
            <boxGeometry args={[1.18, 0.08, 0.5]} />
            <meshStandardMaterial
              color={component.effectiveId === 'servo-mg90s' ? '#475569' : '#1d4ed8'}
              roughness={0.4}
            />
          </mesh>
          {/* Rotating Servo Horn */}
          <group ref={servoHornRef} position={[0.2, 0.44, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.12, 0.12, 0.12, 16]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.3} />
            </mesh>
            <mesh castShadow position={[0.26, 0.04, 0]}>
              <boxGeometry args={[0.54, 0.06, 0.14]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.3} />
            </mesh>
          </group>
        </group>
      )}

      {/* 7. DHT22 (White Grid) OR Swapped BME280 (Purple I2C Breakout) */}
      {component.baseId === 'dht22' && (
        <group>
          {component.effectiveId === 'bme280-i2c' ? (
            <group>
              <mesh castShadow>
                <boxGeometry args={[0.72, 0.08, 0.72]} />
                <meshStandardMaterial color="#7e22ce" roughness={0.45} />
              </mesh>
              <mesh position={[0, 0.08, 0]}>
                <boxGeometry args={[0.22, 0.08, 0.22]} />
                <meshStandardMaterial color="#e2e8f0" metalness={0.9} roughness={0.2} />
              </mesh>
            </group>
          ) : (
            <group>
              <mesh castShadow position={[0, 0.18, 0]}>
                <boxGeometry args={[0.74, 0.42, 0.54]} />
                <meshStandardMaterial color="#f1f5f9" roughness={0.45} />
              </mesh>
              {/* Sensor Vents */}
              {[-0.18, 0, 0.18].map((vx, i) => (
                <mesh key={i} position={[vx, 0.4, 0]}>
                  <boxGeometry args={[0.09, 0.02, 0.36]} />
                  <meshStandardMaterial color="#475569" />
                </mesh>
              ))}
            </group>
          )}
        </group>
      )}

      {/* 8. HC-SR04 ULTRASONIC OR Swapped VL53L0X Laser ToF */}
      {component.baseId === 'ultrasonic-hcsr04' && (
        <group>
          {component.effectiveId === 'vl53l0x-tof' ? (
            <group>
              <mesh castShadow>
                <boxGeometry args={[0.78, 0.08, 0.64]} />
                <meshStandardMaterial color="#6d28d9" roughness={0.45} />
              </mesh>
              <mesh position={[0, 0.08, 0]}>
                <boxGeometry args={[0.28, 0.07, 0.18]} />
                <meshStandardMaterial color="#1e1b4b" emissive="#ef4444" emissiveIntensity={0.6} />
              </mesh>
            </group>
          ) : (
            <group>
              <mesh castShadow position={[0, 0.12, 0]}>
                <boxGeometry args={[1.18, 0.09, 0.6]} />
                <meshStandardMaterial color="#1d4ed8" roughness={0.5} />
              </mesh>
              {/* Twin Silver Transducer Barrels */}
              {[-0.32, 0.32].map((tx, i) => (
                <mesh key={i} castShadow position={[tx, 0.32, 0]}>
                  <cylinderGeometry args={[0.22, 0.22, 0.32, 22]} />
                  <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.22} />
                </mesh>
              ))}
            </group>
          )}
        </group>
      )}

      {/* 9. KY-040 ROTARY ENCODER / 10kΩ POTENTIOMETER */}
      {component.baseId === 'rotary-encoder' && (
        <group>
          <mesh castShadow>
            <boxGeometry args={[0.88, 0.1, 0.88]} />
            <meshStandardMaterial color="#0f172a" roughness={0.55} />
          </mesh>
          <group ref={rotaryKnobRef} position={[0, 0.25, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.28, 0.3, 0.34, 24]} />
              <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.35} />
            </mesh>
            {/* Indicator Notch */}
            <mesh position={[0, 0.18, -0.14]}>
              <boxGeometry args={[0.06, 0.03, 0.18]} />
              <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={1.2} />
            </mesh>
          </group>
        </group>
      )}

      {/* 10. PHOTORESISTOR (LDR) / BH1750 LUX SENSOR */}
      {component.baseId === 'ldr-sensor' && (
        <group>
          <mesh castShadow>
            <boxGeometry args={[0.78, 0.08, 0.64]} />
            <meshStandardMaterial
              color={component.effectiveId === 'bh1750-lux' ? '#0284c7' : '#1e293b'}
              roughness={0.5}
            />
          </mesh>
          <mesh position={[0, 0.12, 0]}>
            <cylinderGeometry args={[0.2, 0.2, 0.1, 20]} />
            <meshStandardMaterial
              color="#f59e0b"
              emissive="#fbbf24"
              emissiveIntensity={simRef.current.nightMode ? 0.15 : 1.1}
              roughness={0.25}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}
