import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Hand,
  Moon,
  Sliders,
  Sun,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { Board3D, type HoverTarget } from './Board3D';
import { Peripherals3D, type SimulationVisualState } from './Peripherals3D';
import { JumperWires3D } from './JumperWires3D';
import {
  GeminiChatPanel,
  type ChatSendMeta,
  type StudioChatMessage,
} from './GeminiChatPanel';
import type { ActiveComponentView, ComponentBehavior } from '../data/catalog';
import type { Esp32PinSpec } from '../data/esp32Pinout';
import type { PinValidationResult } from '../engine/pinValidator';
import { ChromeDinoEngine, OLED_HEIGHT, OLED_WIDTH } from '../engine/dinoEngine';
import {
  renderLightShowOled,
  type LightShowPattern,
} from '../engine/lightShowOled';
import { renderChristmasOled } from '../engine/christmasOled';
import type { PowerBudgetReport } from '../engine/powerBudget';
import type { WireLayoutMetrics } from '../engine/wireLayoutOptimizer';
import { piezoAudio, type MelodyConfig } from '../engine/audioEngine';
import type { SerialConnectionMode } from '../engine/webSerialBridge';
import type { BoardCaseId } from '../data/boardCases';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';

function describeBehavior(behavior: ComponentBehavior): string | null {
  switch (behavior) {
    case 'on_game_over':
      return 'Lights up only when Dino hits a barrier (Game Over)';
    case 'when_not_game_over':
      return 'Lights up while Dino runs safely, turns off on barrier hit';
    case 'blink_on_game_over':
      return 'Blinks rapidly when Dino hits a barrier';
    case 'on_milestone':
      return 'Flashes on every 100-point score milestone';
    case 'when_night':
      return 'Lights up in dark / night mode';
    case 'when_near':
      return 'Lights up when ultrasonic distance is under 15 cm';
    case 'when_button_not_pressed':
      return 'Lights up when button is not pressed, turns off when pressed';
    case 'when_button_pressed':
      return 'Lights up while button is pressed';
    case 'always_on':
      return 'Always illuminated';
    case 'always_off':
      return 'Turned off';
    case 'blink':
      return 'Blinks continuously (~2 Hz)';
    case 'flash_wave_1':
    case 'flash_wave_2':
    case 'flash_wave_3':
    case 'flash_wave_4':
      return 'Multi-color flash shine synchronized with OLED visualizer';
    case 'shimmer':
      return 'Sparkling shimmer flash effect';
    case 'on_jump':
    case 'default':
    default:
      return null;
  }
}

function detectCodeRingMode(
  activeCode: string,
  isCustomCode: boolean,
): 'off' | 'reactive' | 'unconditional' {
  // Generated code is already 100% synchronized with component.behavior & live sim triggers
  if (!isCustomCode) {
    return 'reactive';
  }

  const stripped = String(activeCode || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').replace(/\/\/.*$/, ''))
    .join('\n');

  // Remove helper definitions (def pulse_ring / void pulseRing) so only actual invocations count
  const withoutHelpers = stripped
    .replace(/def\s+(?:pulse_ring|clear_ring|update_ring)\s*\([^)]*\):(?:\n(?:[ \t]+.*|))*/g, '')
    .replace(/void\s+(?:pulseRing|clearRing|updateRing)\s*\([^)]*\)\s*\{[^}]*\}/g, '');

  const hasUpdateCall = /\b(update_ring|updateRing)\s*\(/.test(withoutHelpers);
  const hasPulseCall = /\b(pulse_ring|pulseRing)\s*\(/.test(withoutHelpers);
  const hasDirectNonZeroWrite =
    /\bring\.(write|show)\s*\(/.test(withoutHelpers) &&
    (/\bring\.fill\s*\(\s*\([^)]*[1-9]/.test(withoutHelpers) ||
      /\bring\[[^\]]+\]\s*=\s*\([^)]*[1-9]/.test(withoutHelpers) ||
      /\bring\.setPixelColor\s*\([^)]*[1-9]/.test(withoutHelpers));

  if (!hasUpdateCall && !hasPulseCall && !hasDirectNonZeroWrite) {
    return 'off';
  }
  if (hasUpdateCall) {
    return 'reactive';
  }
  // If user directly calls pulse_ring / ring.fill in custom code without update_ring guard,
  // check if it's gated by a score/event conditional vs unconditional loop activation.
  if (
    hasPulseCall &&
    /(?:if\s+.*(?:score|game_over|gameOver|btn_pressed|btnPressed|jump|dist_cm|distCm)|play_jingle_bells|playJingleBells|play_melody|playMelody)/.test(
      withoutHelpers,
    )
  ) {
    return 'reactive';
  }
  return 'unconditional';
}

interface StudioViewport3DProps {
  boardId: BoardId;
  activeCaseId: BoardCaseId;
  activeCaseLabel: string;
  activeCode: string;
  isCustomCode: boolean;
  lightShowPattern: LightShowPattern;
  songConfig: MelodyConfig;
  powerBudget: PowerBudgetReport;
  wireMetrics: WireLayoutMetrics;
  onCycleLightShowPattern: () => void;
  attached: ActiveComponentView[];
  occupiedPinMap: Map<string, ActiveComponentView[]>;
  dinoPlaying: boolean;
  serialMode: SerialConnectionMode;
  highlightedErrorPin: string | null;
  lastValidation: PinValidationResult | null;
  wiringModeComponent: ActiveComponentView | null;
  onClearValidation: () => void;
  onApplyAutoReroute: (result: PinValidationResult) => void;
  onPinClick: (pin: Esp32PinSpec) => void;
  onDropComponentOnBoard: (componentId: string) => void;
  onCancelWiringMode: () => void;
  onClearErrorHighlight: () => void;
  boardOffset: [number, number, number];
  onMoveBoard: (offset: [number, number, number]) => void;
  onMoveComponent: (instanceId: string, position: [number, number, number]) => void;
  chatOpen: boolean;
  onToggleChatOpen: () => void;
  chatMessages: StudioChatMessage[];
  chatBusy: boolean;
  onSendChatMessage: (text: string, meta?: ChatSendMeta) => Promise<void>;
  onOpenCodeTab: () => void;
}

function SimulationTicker({
  engine,
  simRef,
  mirrorCanvasRef,
  onScoreUpdate,
}: {
  engine: ChromeDinoEngine;
  simRef: React.MutableRefObject<SimulationVisualState>;
  mirrorCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  onScoreUpdate: (score: number, highScore: number) => void;
}) {
  const lastScoreRef = useRef(-1);

  useFrame(({ clock }, delta) => {
    if (simRef.current.activeCaseId === 'bulb-lightshow') {
      renderLightShowOled(
        engine.canvas,
        clock.getElapsedTime(),
        simRef.current.rotarySpeed,
        simRef.current.lightShowPattern,
        simRef.current.nightMode,
      );
      simRef.current.buzzerRingPulse = Math.max(0, simRef.current.buzzerRingPulse - delta * 2.8);
    } else if (simRef.current.activeCaseId === 'jingle-bells') {
      renderChristmasOled(
        engine.canvas,
        clock.getElapsedTime(),
        simRef.current.jinglePlaying,
        simRef.current.jingleBeat,
        simRef.current.nightMode,
        simRef.current.songConfig,
      );
      simRef.current.buzzerRingPulse = Math.max(0, simRef.current.buzzerRingPulse - delta * 3.2);
    } else {
      const telemetry = engine.step(delta);

      if (telemetry.isJumping) {
        simRef.current.jumpPulse = Math.max(
          simRef.current.jumpPulse,
          0.55 + telemetry.jumpProgress * 0.45,
        );
      } else {
        simRef.current.jumpPulse = Math.max(0, simRef.current.jumpPulse - delta * 4.2);
      }
      simRef.current.buzzerRingPulse = Math.max(0, simRef.current.buzzerRingPulse - delta * 2.8);
      simRef.current.milestonePulse = telemetry.milestoneFlash;
      simRef.current.isGameOver = telemetry.isGameOver;
      simRef.current.isJumping = telemetry.isJumping;
      simRef.current.isPlaying = engine.active && !telemetry.isGameOver;
      simRef.current.score = telemetry.score;

      if (telemetry.score !== lastScoreRef.current) {
        lastScoreRef.current = telemetry.score;
        onScoreUpdate(telemetry.score, telemetry.highScore);
      }
    }

    const mirror = mirrorCanvasRef.current;
    if (mirror) {
      const mctx = mirror.getContext('2d');
      if (mctx) {
        mctx.imageSmoothingEnabled = false;
        mctx.drawImage(engine.canvas, 0, 0, mirror.width, mirror.height);
      }
    }
  });

  return null;
}

export function StudioViewport3D({
  boardId,
  activeCaseId,
  activeCaseLabel,
  activeCode,
  isCustomCode,
  lightShowPattern,
  songConfig,
  powerBudget,
  wireMetrics,
  onCycleLightShowPattern,
  attached,
  occupiedPinMap,
  dinoPlaying,
  serialMode,
  highlightedErrorPin,
  lastValidation,
  wiringModeComponent,
  onClearValidation,
  onApplyAutoReroute,
  onPinClick,
  onDropComponentOnBoard,
  onCancelWiringMode,
  onClearErrorHighlight,
  boardOffset,
  onMoveBoard,
  onMoveComponent,
  chatOpen,
  onToggleChatOpen,
  chatMessages,
  chatBusy,
  onSendChatMessage,
  onOpenCodeTab,
}: StudioViewport3DProps) {
  const [hoverTarget, setHoverTarget] = useState<HoverTarget>(null);
  const [isDraggingComponent, setIsDraggingComponent] = useState(false);
  const [isDraggingBoard, setIsDraggingBoard] = useState(false);
  const [muted, setMuted] = useState(false);
  const [scoreDisplay, setScoreDisplay] = useState({ score: 0, highScore: 0 });
  const [isDragOver, setIsDragOver] = useState(false);

  // Interactive simulated sensor states
  const [ultrasonicCm, setUltrasonicCm] = useState(42);
  const [rotarySpeed, setRotarySpeed] = useState(1.0);
  const [ambientLux, setAmbientLux] = useState(72);
  const [tempC, setTempC] = useState(24.6);
  const [humidityPct, setHumidityPct] = useState(51);
  const [showSensorsPanel, setShowSensorsPanel] = useState(false);
  const [showPowerPanel, setShowPowerPanel] = useState(false);
  const [jinglePlaying, setJinglePlaying] = useState(false);

  const mirrorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const attachedRef = useRef(attached);
  attachedRef.current = attached;

  const dinoEngineRef = useRef<ChromeDinoEngine | null>(null);
  if (!dinoEngineRef.current) {
    dinoEngineRef.current = new ChromeDinoEngine();
  }
  const dinoEngine = dinoEngineRef.current;

  const simRef = useRef<SimulationVisualState>({
    dinoCanvas: dinoEngine.canvas,
    activeCaseId,
    lightShowPattern,
    jumpPulse: 0,
    buzzerRingPulse: 0,
    milestonePulse: 0,
    buttonPressed: false,
    isGameOver: false,
    isJumping: false,
    isPlaying: false,
    jinglePlaying: false,
    jingleBeat: 0,
    songConfig,
    score: 0,
    rotarySpeed: 1.0,
    nightMode: false,
    temperatureC: 24.6,
    humidityPct: 51,
    ultrasonicCm: 42,
    codeRingMode: detectCodeRingMode(activeCode, isCustomCode),
  });

  useEffect(() => {
    simRef.current.codeRingMode = detectCodeRingMode(activeCode, isCustomCode);
  }, [activeCode, isCustomCode]);

  useEffect(() => {
    simRef.current.songConfig = songConfig;
  }, [songConfig]);

  const playJingleBellsNow = useCallback(() => {
    piezoAudio.unlock();
    const buzzer = attachedRef.current.find((c) => c.baseId === 'buzzer-passive');
    setJinglePlaying(true);
    simRef.current.jinglePlaying = true;
    simRef.current.jingleBeat = 0;

    piezoAudio.playMelody(
      songConfig.notes,
      (noteIndex) => {
        simRef.current.jingleBeat = noteIndex;
        simRef.current.buzzerRingPulse = 1.0;
      },
      () => {
        simRef.current.jinglePlaying = false;
        setJinglePlaying(false);
      },
      buzzer?.effectiveId === 'buzzer-active',
    );
  }, [songConfig]);

  useEffect(() => {
    simRef.current.activeCaseId = activeCaseId;
    if (activeCaseId === 'jingle-bells') {
      playJingleBellsNow();
    } else {
      piezoAudio.stopMelody();
      simRef.current.jinglePlaying = false;
      setJinglePlaying(false);
    }
    return () => {
      piezoAudio.stopMelody();
    };
  }, [activeCaseId, playJingleBellsNow]);

  useEffect(() => {
    simRef.current.lightShowPattern = lightShowPattern;
  }, [lightShowPattern]);

  useEffect(() => {
    dinoEngine.setCallbacks({
      onJump: () => {
        const hasBuzzer = attachedRef.current.find((c) => c.baseId === 'buzzer-passive');
        const hasLed = attachedRef.current.find((c) => c.baseId === 'led-bulb');
        if (hasBuzzer) {
          piezoAudio.playJumpChirp(hasBuzzer.effectiveId === 'buzzer-active');
          simRef.current.buzzerRingPulse = 1.0;
        }
        if (hasLed) {
          simRef.current.jumpPulse = 1.0;
        }
      },
      onMilestone: () => {
        const hasBuzzer = attachedRef.current.some((c) => c.baseId === 'buzzer-passive');
        if (hasBuzzer) {
          piezoAudio.playMilestoneChime();
        }
      },
      onGameOver: () => {
        const hasBuzzer = attachedRef.current.some((c) => c.baseId === 'buzzer-passive');
        if (hasBuzzer) {
          piezoAudio.playGameOver();
        }
      },
    });
  }, [dinoEngine]);

  useEffect(() => {
    dinoEngine.active = dinoPlaying;
    if (dinoPlaying) {
      piezoAudio.unlock();
    }
  }, [dinoEngine, dinoPlaying]);

  useEffect(() => {
    dinoEngine.speedMultiplier = rotarySpeed;
    simRef.current.rotarySpeed = rotarySpeed;
  }, [dinoEngine, rotarySpeed]);

  useEffect(() => {
    const night = ambientLux < 35;
    dinoEngine.nightMode = night;
    simRef.current.nightMode = night;
  }, [dinoEngine, ambientLux]);

  useEffect(() => {
    simRef.current.temperatureC = tempC;
    simRef.current.humidityPct = humidityPct;
    simRef.current.ultrasonicCm = ultrasonicCm;
  }, [tempC, humidityPct, ultrasonicCm]);

  const handleButtonHoldChange = useCallback((pressed: boolean) => {
    simRef.current.buttonPressed = pressed;
  }, []);

  const triggerPrimaryAction = useCallback(() => {
    if (activeCaseId === 'bulb-lightshow') {
      onCycleLightShowPattern();
      return;
    }
    if (activeCaseId === 'jingle-bells') {
      playJingleBellsNow();
      return;
    }
    piezoAudio.unlock();
    if (!dinoEngine.active) {
      dinoEngine.active = true;
    }
    dinoEngine.triggerJump();
  }, [activeCaseId, onCycleLightShowPattern, playJingleBellsNow, dinoEngine]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        simRef.current.buttonPressed = true;
        if (!e.repeat) {
          triggerPrimaryAction();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        simRef.current.buttonPressed = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [triggerPrimaryAction]);

  const prevNearRef = useRef(false);
  useEffect(() => {
    const hasUltrasonic = attached.some((c) => c.baseId === 'ultrasonic-hcsr04');
    const isNear = ultrasonicCm < 15;
    if (hasUltrasonic && isNear && !prevNearRef.current) {
      triggerPrimaryAction();
    }
    prevNearRef.current = isNear;
  }, [ultrasonicCm, attached, triggerPrimaryAction]);

  const handleMuteToggle = () => {
    const next = !muted;
    setMuted(next);
    piezoAudio.setMuted(next);
  };

  const boardProfile = getBoardProfile(boardId);
  const hasOled = attached.some((c) => c.baseId === 'oled-ssd1306');
  const hasUltrasonic = attached.some((c) => c.baseId === 'ultrasonic-hcsr04');
  const hasRotary = attached.some((c) => c.baseId === 'rotary-encoder');
  const hasLdr = attached.some((c) => c.baseId === 'ldr-sensor');
  const hasTemp = attached.some((c) => c.baseId === 'dht22');

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {/* Collapsible Left Gemini Copilot Chat Drawer (collapsed by default) */}
      <GeminiChatPanel
        boardId={boardId}
        activeCaseId={activeCaseId}
        activeCaseLabel={activeCaseLabel}
        wireMetrics={wireMetrics}
        open={chatOpen}
        onToggleOpen={onToggleChatOpen}
        messages={chatMessages}
        busy={chatBusy}
        onSendMessage={onSendChatMessage}
        onOpenCodeTab={onOpenCodeTab}
      />

      {/* Main 3D Workbench Stage */}
      <div
        className={`studio-grid-bg relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${
          isDragOver ? 'ring-2 ring-inset ring-bench-gold' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          const componentId = e.dataTransfer.getData('text/esp32-component');
          if (componentId) {
            onDropComponentOnBoard(componentId);
          }
        }}
      >
        {/* Interactive 3D ESD Workbench Canvas */}
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: [0.4, 6.4, 7.2], fov: 40 }}
          className="h-full w-full"
        >
          <color attach="background" args={['#0c1210']} />
          <fog attach="fog" args={['#0c1210', 14, 28]} />

          <ambientLight intensity={0.68} />
          <directionalLight
            position={[5, 10, 6]}
            intensity={1.4}
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
          />
          <pointLight position={[-6, 5, -4]} intensity={0.6} color="#e6b34a" />
          <pointLight position={[5, 4, 5]} intensity={0.45} color="#7dd3fc" />

          <Grid
            position={[0, -0.09, 0]}
            args={[24, 24]}
            cellSize={0.5}
            cellThickness={0.5}
            cellColor="#1c2924"
            sectionSize={2.5}
            sectionThickness={1}
            sectionColor="#2d4038"
            fadeDistance={20}
            fadeStrength={1.25}
          />

          {/* Unified Board + Connected Peripherals + Jumper Wires Assembly */}
          <group position={[boardOffset[0], 0, boardOffset[2]]}>
            <Board3D
              boardId={boardId}
              boardOffset={boardOffset}
              dinoCanvas={dinoEngine.canvas}
              occupiedPinMap={occupiedPinMap}
              highlightedErrorPin={highlightedErrorPin}
              selectedPinId={null}
              wiringModeComponent={wiringModeComponent}
              serialMode={serialMode}
              dinoPlaying={dinoPlaying}
              onHoverChange={setHoverTarget}
              onPinClick={onPinClick}
              onResetClick={() => dinoEngine.reset(true)}
              onBuiltInButtonClick={triggerPrimaryAction}
              onMoveBoard={onMoveBoard}
              onDragStateChange={setIsDraggingBoard}
            />

            <Peripherals3D
              boardId={boardId}
              attached={attached}
              boardOffset={boardOffset}
              simRef={simRef}
              onHoverChange={setHoverTarget}
              onPushButtonPress={triggerPrimaryAction}
              onButtonHoldChange={handleButtonHoldChange}
              onMoveComponent={onMoveComponent}
              onDragStateChange={setIsDraggingComponent}
            />

            <JumperWires3D
              boardId={boardId}
              attached={attached}
              highlightedErrorPin={highlightedErrorPin}
            />
          </group>

          <SimulationTicker
            engine={dinoEngine}
            simRef={simRef}
            mirrorCanvasRef={mirrorCanvasRef}
            onScoreUpdate={(score, highScore) => setScoreDisplay({ score, highScore })}
          />

          <OrbitControls
            makeDefault
            enabled={!isDraggingComponent && !isDraggingBoard}
            enableDamping
            dampingFactor={0.08}
            minDistance={3.2}
            maxDistance={16}
            maxPolarAngle={Math.PI / 2 - 0.08}
          />
        </Canvas>

        {/* Top-Right Workbench Utility Bar + Optional Wiring Banner */}
        <div className="pointer-events-none absolute left-4 right-4 top-3 flex flex-wrap items-start justify-end gap-2.5 lg:left-6 lg:right-6">
          {wiringModeComponent && (
            <div className="pointer-events-auto mr-auto flex items-center justify-between gap-3 rounded-lg border border-emerald-500/60 bg-[#0d1f16]/95 px-3 py-2 text-[13px] text-emerald-100 shadow-lg backdrop-blur">
              <span>
                Click any 3D header pin to wire{' '}
                <strong className="text-white">{wiringModeComponent.shortName}</strong>
              </span>
              <button
                type="button"
                onClick={onCancelWiringMode}
                className="font-medium text-emerald-300 underline-offset-2 hover:underline"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Connected Workbench Utility Bar */}
          <div className="pointer-events-auto flex items-center divide-x divide-bench-hairline rounded-lg border border-bench-hairline bg-bench-surface/95 text-[13px] shadow-lg backdrop-blur">
            <button
              type="button"
              onClick={() => {
                setShowPowerPanel((p) => {
                  const next = !p;
                  if (next) setShowSensorsPanel(false);
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 font-medium transition-colors duration-200 ease-studio ${
                showPowerPanel
                  ? 'bg-bench-elevated text-bench-gold'
                  : powerBudget.status === 'overload'
                    ? 'text-rose-400 hover:bg-bench-elevated'
                    : powerBudget.status === 'caution'
                      ? 'text-amber-300 hover:bg-bench-elevated'
                      : 'text-emerald-400 hover:bg-bench-elevated'
              }`}
              title={`Power budget: ${powerBudget.totalUsbMa} mA / ${powerBudget.usbTotalLimitMa} mA USB`}
            >
              <Gauge className="h-4 w-4" />
              <span className="tabular-nums">{Math.round(powerBudget.totalUsbMa)} mA</span>
            </button>
            <button
              type="button"
              onClick={handleMuteToggle}
              className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-bench-ink transition-colors duration-200 ease-studio hover:bg-bench-elevated"
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-bench-muted" />
              ) : (
                <Volume2 className="h-4 w-4 text-bench-gold" />
              )}
              {muted ? 'Muted' : 'Audio'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSensorsPanel((s) => {
                  const next = !s;
                  if (next) setShowPowerPanel(false);
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 font-medium transition-colors duration-200 ease-studio ${
                showSensorsPanel
                  ? 'bg-bench-elevated text-bench-gold'
                  : 'text-bench-ink hover:bg-bench-elevated'
              }`}
            >
              <Sliders className="h-4 w-4" />
              Sensors
            </button>
          </div>
        </div>

        {/* Drag-and-Drop Overlay Prompt */}
        {isDragOver && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-bench-canvas/70 backdrop-blur-[1px]">
            <div className="rounded-xl border border-dashed border-bench-gold bg-bench-surface/95 px-6 py-4 text-center shadow-2xl">
              <p className="text-sm font-semibold text-bench-ink">
                Drop component onto {boardProfile.name}
              </p>
              <p className="mt-1 text-[13px] text-bench-muted">
                Signal, power, and ground wires route automatically.
              </p>
            </div>
          </div>
        )}

        {/* Electrical Guardrail / Validation Banner */}
        {lastValidation && (
          <div
            className={`pointer-events-auto absolute bottom-4 left-1/2 z-20 flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 items-start gap-3 rounded-lg border px-4 py-3 text-[13px] shadow-2xl backdrop-blur ${
              lastValidation.severity === 'error'
                ? 'border-rose-500/70 bg-[#221014]/95 text-rose-100'
                : lastValidation.severity === 'warning'
                  ? 'border-amber-500/70 bg-[#211a0e]/95 text-amber-100'
                  : 'border-emerald-500/50 bg-bench-surface/95 text-bench-ink'
            }`}
          >
            {lastValidation.severity === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            ) : lastValidation.severity === 'warning' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            )}

            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">{lastValidation.title}</div>
              <p className="mt-0.5 leading-snug opacity-90">{lastValidation.message}</p>
              {lastValidation.suggestedPinId && lastValidation.severity !== 'ok' && (
                <button
                  type="button"
                  onClick={() => onApplyAutoReroute(lastValidation)}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-bench-gold px-3 py-1 text-[13px] font-semibold text-[#111613] transition-colors duration-200 ease-studio hover:bg-bench-goldHover"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  Auto-reroute to {lastValidation.suggestedPinId}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onClearValidation();
                onClearErrorHighlight();
              }}
              aria-label="Dismiss validation notice"
              className="rounded p-1 opacity-75 transition-opacity duration-200 ease-studio hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Bottom-Left: Precision Hover Inspector HUD */}
        <div
          className={`pointer-events-none absolute bottom-4 left-4 z-10 w-72 lg:left-6 ${
            chatOpen ? 'hidden xl:block' : 'hidden sm:block'
          }`}
        >
          {hoverTarget ? (
            <div className="rounded-lg border border-bench-hairline bg-bench-surface/95 p-3.5 shadow-2xl backdrop-blur">
              {hoverTarget.kind === 'pin' && (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-bench-gold">
                      {hoverTarget.pin.id}
                    </span>
                    <span className="text-[13px] text-bench-muted">{hoverTarget.pin.voltage}</span>
                  </div>

                  {(hoverTarget.pin.inputOnly || hoverTarget.pin.strapping) && (
                    <p
                      className={`mt-1 text-[13px] font-semibold ${
                        hoverTarget.pin.inputOnly ? 'text-rose-400' : 'text-amber-300'
                      }`}
                    >
                      {hoverTarget.pin.inputOnly
                        ? 'Input-only pin (no PWM or output drive)'
                        : 'Boot strapping pin (sampled on reset)'}
                    </p>
                  )}

                  <p className="mt-1 text-[13px] leading-snug text-bench-ink">
                    {hoverTarget.pin.description}
                  </p>

                  <p className="mt-1.5 font-mono text-[13px] text-bench-muted">
                    {hoverTarget.pin.capabilities.join(' · ')}
                  </p>

                  {hoverTarget.wiredComponents.length > 0 && (
                    <p className="mt-2 border-t border-bench-hairline pt-2 text-[13px] text-emerald-400">
                      Wired: {hoverTarget.wiredComponents.map((c) => c.shortName).join(', ')}
                    </p>
                  )}
                </>
              )}

              {hoverTarget.kind === 'onboard' && (
                <>
                  <div className="text-sm font-semibold text-bench-ink">
                    {hoverTarget.part.name}
                  </div>
                  <p className="mt-0.5 text-[13px] text-bench-gold">
                    {hoverTarget.part.partNumber} · {hoverTarget.part.voltage}
                  </p>
                  <p className="mt-1.5 text-[13px] leading-snug text-bench-muted">
                    {hoverTarget.part.description}
                  </p>
                  <ul className="mt-2 space-y-0.5 border-t border-bench-hairline pt-2 text-[13px] text-bench-ink">
                    {hoverTarget.part.specs.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </>
              )}

              {hoverTarget.kind === 'peripheral' && (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-bench-ink">
                      {hoverTarget.component.name}
                    </span>
                    <span className="tabular-nums text-[13px] font-semibold text-bench-gold">
                      ${hoverTarget.component.unitPriceUsd.toFixed(2)}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[13px] text-bench-muted">
                    {hoverTarget.component.primaryPin}
                    {hoverTarget.component.secondaryPin
                      ? ` / ${hoverTarget.component.secondaryPin}`
                      : ''}{' '}
                    · {hoverTarget.component.protocol} · {hoverTarget.component.powerRail}
                  </p>
                  <p className="mt-1.5 text-[13px] leading-snug text-bench-ink">
                    {describeBehavior(hoverTarget.component.behavior) ||
                      hoverTarget.component.simEffect}
                  </p>
                </>
              )}
            </div>
          ) : (
            <p className="inline-block rounded-lg border border-bench-hairline bg-bench-surface/90 px-3 py-2 text-[13px] text-bench-muted backdrop-blur">
              Drag board or parts to move · Orbit empty bench · Hover pins for specs
            </p>
          )}
        </div>

        {/* Bottom-Right: Live Display Mirror (External OLED or Built-in S3-BOX 2.4" LCD) */}
        {(hasOled || boardId === 'esp32-s3-box') && (
          <div className="pointer-events-auto absolute bottom-4 right-4 z-10 w-64 rounded-lg border border-bench-hairline bg-bench-surface/95 p-3 shadow-2xl backdrop-blur lg:right-6">
            <div className="mb-2 flex items-baseline justify-between text-[13px]">
              <span className="font-semibold text-bench-ink">
                {boardId === 'esp32-s3-box' ? 'Built-in 2.4" LCD' : 'OLED mirror'}
              </span>
              <span className="tabular-nums text-bench-gold">
                {activeCaseId === 'bulb-lightshow'
                  ? lightShowPattern
                  : activeCaseId === 'jingle-bells'
                    ? jinglePlaying
                      ? 'PLAYING ♪'
                      : songConfig.idleBanner.slice(0, 12)
                    : `HI ${String(scoreDisplay.highScore).padStart(4, '0')} · ${String(
                        scoreDisplay.score,
                      ).padStart(4, '0')}`}
              </span>
            </div>

            <canvas
              ref={mirrorCanvasRef}
              width={OLED_WIDTH * 2}
              height={OLED_HEIGHT * 2}
              className="w-full rounded border border-bench-hairline bg-[#050b14]"
              style={{ imageRendering: 'pixelated' }}
            />

            <div className="mt-2.5 flex items-center">
              <button
                type="button"
                onPointerDown={() => handleButtonHoldChange(true)}
                onPointerUp={() => handleButtonHoldChange(false)}
                onPointerLeave={() => handleButtonHoldChange(false)}
                onClick={triggerPrimaryAction}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-bench-elevated px-3 py-1.5 text-[13px] font-medium text-bench-ink transition-colors duration-200 ease-studio hover:text-bench-gold"
                title={
                  activeCaseId === 'bulb-lightshow'
                    ? 'Cycle multi-color flash shine pattern (Spacebar or 3D Push Button)'
                    : 'Press or hold to trigger button input (Spacebar or 3D Push Button)'
                }
              >
                <Hand className="h-3.5 w-3.5" />
                {activeCaseId === 'bulb-lightshow'
                  ? 'Next pattern (Space)'
                  : activeCaseId === 'jingle-bells'
                    ? jinglePlaying
                      ? `Replay ${songConfig.title} (Space)`
                      : `Play ${songConfig.title} (Space)`
                    : 'Jump (Space)'}
              </button>
            </div>
          </div>
        )}

        {/* Live Power Budget & Electrical Safety Drawer */}
        {showPowerPanel && (
          <div className="pointer-events-auto absolute right-4 top-16 z-20 w-80 space-y-3.5 rounded-lg border border-bench-hairline bg-bench-surface/95 p-4 text-[13px] shadow-2xl backdrop-blur lg:right-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-bench-ink">Power &amp; safety meter</h3>
                <p className="text-[13px] text-bench-muted">{powerBudget.boardName}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPowerPanel(false)}
                aria-label="Close power meter"
                className="rounded p-1 text-bench-muted hover:text-bench-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <PowerRailBar
                label="3.3V Rail"
                usedMa={powerBudget.rail3v3Ma}
                limitMa={powerBudget.rail3v3LimitMa}
                pct={powerBudget.rail3v3Pct}
              />
              <PowerRailBar
                label="5V Rail"
                usedMa={powerBudget.rail5vMa}
                limitMa={powerBudget.rail5vLimitMa}
                pct={powerBudget.rail5vPct}
              />
              <PowerRailBar
                label={`Total USB (incl. ${powerBudget.boardBaseMa} mA MCU)`}
                usedMa={powerBudget.totalUsbMa}
                limitMa={powerBudget.usbTotalLimitMa}
                pct={powerBudget.totalUsbPct}
              />
            </div>

            {powerBudget.warnings.length > 0 ? (
              <div className="space-y-1.5 border-t border-bench-hairline pt-2.5">
                {powerBudget.warnings.map((warn, idx) => (
                  <p
                    key={idx}
                    className={`border-l-2 pl-2.5 leading-snug ${
                      powerBudget.status === 'overload'
                        ? 'border-rose-400 text-rose-200'
                        : 'border-amber-400 text-amber-200'
                    }`}
                  >
                    {warn}
                  </p>
                ))}
              </div>
            ) : (
              <p className="border-t border-bench-hairline pt-2.5 text-emerald-400">
                All voltage rails and USB current limits are within safe operating margins.
              </p>
            )}

            <div className="max-h-36 space-y-1 overflow-y-auto border-t border-bench-hairline pt-2.5">
              {powerBudget.breakdown.map((item) => (
                <div
                  key={item.instanceId}
                  className="flex items-center justify-between gap-2 text-[13px]"
                >
                  <span className="truncate text-bench-ink">{item.name}</span>
                  <span className="shrink-0 font-mono tabular-nums text-bench-muted">
                    {item.typicalMa} mA · {item.powerRail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Interactive Sensor Lab Drawer */}
        {showSensorsPanel && (
          <div className="pointer-events-auto absolute right-4 top-16 z-20 w-72 space-y-3.5 rounded-lg border border-bench-hairline bg-bench-surface/95 p-4 text-[13px] shadow-2xl backdrop-blur lg:right-6">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-bench-ink">Simulated sensor inputs</h3>
              <button
                type="button"
                onClick={() => setShowSensorsPanel(false)}
                aria-label="Close sensor controls"
                className="rounded p-1 text-bench-muted hover:text-bench-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-bench-ink">
                  {ambientLux < 35 ? (
                    <Moon className="h-3.5 w-3.5 text-bench-gold" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 text-bench-gold" />
                  )}
                  Ambient light {hasLdr ? '' : '(unwired)'}
                </span>
                <span className="tabular-nums text-bench-muted">
                  {ambientLux < 35 ? 'Night' : 'Day'} ({ambientLux}%)
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={ambientLux}
                onChange={(e) => setAmbientLux(Number(e.target.value))}
                className="w-full accent-[#e6b34a]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-bench-ink">
                  Ultrasonic distance {hasUltrasonic ? '' : '(unwired)'}
                </span>
                <span
                  className={`tabular-nums ${
                    ultrasonicCm < 15 ? 'font-semibold text-emerald-400' : 'text-bench-muted'
                  }`}
                >
                  {ultrasonicCm} cm
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={80}
                value={ultrasonicCm}
                onChange={(e) => setUltrasonicCm(Number(e.target.value))}
                className="w-full accent-[#e6b34a]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-bench-ink">
                  Rotary speed {hasRotary ? '' : '(unwired)'}
                </span>
                <span className="tabular-nums text-bench-muted">{rotarySpeed.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.1}
                value={rotarySpeed}
                onChange={(e) => setRotarySpeed(Number(e.target.value))}
                className="w-full accent-[#e6b34a]"
              />
            </div>

            <div className="border-t border-bench-hairline pt-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-bench-ink">
                  Environment {hasTemp ? '' : '(unwired)'}
                </span>
                <span className="tabular-nums text-bench-muted">
                  {tempC.toFixed(1)}°C · {humidityPct}% RH
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="range"
                  min={10}
                  max={45}
                  step={0.5}
                  value={tempC}
                  onChange={(e) => setTempC(Number(e.target.value))}
                  aria-label="Simulated temperature in Celsius"
                  className="w-full accent-[#e6b34a]"
                />
                <input
                  type="range"
                  min={15}
                  max={95}
                  value={humidityPct}
                  onChange={(e) => setHumidityPct(Number(e.target.value))}
                  aria-label="Simulated humidity percentage"
                  className="w-full accent-[#e6b34a]"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PowerRailBar({
  label,
  usedMa,
  limitMa,
  pct,
}: {
  label: string;
  usedMa: number;
  limitMa: number;
  pct: number;
}) {
  const barColor =
    pct > 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-400' : 'bg-emerald-400';
  const textColor =
    pct > 100 ? 'text-rose-400 font-semibold' : pct >= 80 ? 'text-amber-300' : 'text-bench-ink';

  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-bench-muted">{label}</span>
        <span className={`tabular-nums ${textColor}`}>
          {usedMa} / {limitMa} mA ({pct}%)
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-bench-canvas">
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${barColor}`}
          style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
        />
      </div>
    </div>
  );
}
