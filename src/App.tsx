import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  GripHorizontal,
  Pin,
  Plus,
  Usb,
} from 'lucide-react';
import {
  BOARD_CASES,
  getBoardCasePreset,
  type BoardCaseId,
} from './data/boardCases';
import {
  BOARD_LIST,
  getBoardProfile,
  isValidPinForBoard,
  type BoardId,
} from './data/boardProfiles';
import {
  GALLERY_COMPONENTS,
  getEcommerceLinks,
  INITIAL_ATTACHED_IDS,
  resolveComponentView,
  resolveExtraInstanceView,
  type ActiveComponentView,
  type ComponentAlternative,
  type ComponentBehavior,
  type ComponentItem,
  type ExtraComponentInstance,
} from './data/catalog';
import type { Esp32PinSpec } from './data/esp32Pinout';
import {
  findNearestSafePin,
  getOccupiedPinMap,
  validatePinAssignment,
  type AttachedAssignment,
  type PinValidationResult,
} from './engine/pinValidator';
import { resolvePeripheralPosition } from './engine/collision3D';
import {
  analyzeWireLayout,
  computeOptimalSpatialLayout,
  findSmartNonCrossingPosition,
  getBoardHeaderPinSummary,
} from './engine/wireLayoutOptimizer';
import { generateMicroPythonCode } from './engine/micropythonGenerator';
import { generateArduinoCode } from './engine/arduinoCodeGenerator';
import { computePowerBudget } from './engine/powerBudget';
import { downloadBuildPack } from './engine/buildPackExporter';
import {
  LIGHT_SHOW_PATTERNS,
  type LightShowPattern,
} from './engine/lightShowOled';
import {
  DEFAULT_JINGLE_SONG,
  parseMelodyFromCode,
  piezoAudio,
  type MelodyConfig,
  type SongTheme,
} from './engine/audioEngine';
import { WebSerialBridge, type SerialConnectionMode } from './engine/webSerialBridge';
import { StudioViewport3D } from './components/StudioViewport3D';
import {
  CodeStudioView,
  type FirmwareSandboxAuditReport,
  type GeminiDebugDiagnosis,
} from './components/CodeStudioView';
import {
  InventoryBomView,
  type GeminiAlternativeAdvice,
} from './components/InventoryBomView';
import type { GroundingResult } from './components/GroundingCitations';
import type {
  ChatBoardOperation,
  ChatSendMeta,
  ContextCacheInfo,
  DecisionGateInfo,
  RagContextInfo,
  StudioChatMessage,
} from './components/GeminiChatPanel';

type TabId = '3d' | 'code' | 'inventory';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('3d');
  const [activeBoardId, setActiveBoardId] = useState<BoardId>('esp32');
  const [activeCaseId, setActiveCaseId] = useState<BoardCaseId>('dino-arcade');
  const [lightShowPattern, setLightShowPattern] = useState<LightShowPattern>('CHASE');
  const [songConfig, setSongConfig] = useState<MelodyConfig>(DEFAULT_JINGLE_SONG);
  const [attachedIds, setAttachedIds] = useState<string[]>(INITIAL_ATTACHED_IDS);
  const [extraInstances, setExtraInstances] = useState<ExtraComponentInstance[]>([]);
  const [swappedMap, setSwappedMap] = useState<Record<string, ComponentAlternative>>({});
  const [pinOverrides, setPinOverrides] = useState<
    Record<string, { primaryPin: string; secondaryPin?: string }>
  >({});
  const [positionOverrides, setPositionOverrides] = useState<
    Record<string, [number, number, number]>
  >({});
  const [boardOffset, setBoardOffset] = useState<[number, number, number]>([0, 0, 0]);
  const [behaviorOverrides, setBehaviorOverrides] = useState<
    Record<string, { behavior: ComponentBehavior; customColor?: string }>
  >({});

  const [lastValidation, setLastValidation] = useState<PinValidationResult | null>(null);
  const [highlightedErrorPin, setHighlightedErrorPin] = useState<string | null>(null);
  const [wiringModeId, setWiringModeId] = useState<string | null>(null);

  // Collapsible Left Gemini Chat Panel (collapsed by default!)
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<StudioChatMessage[]>([]);
  const [chatBusy, setChatBusy] = useState(false);

  // Code editor state
  const [customCode, setCustomCode] = useState<string | null>(null);

  // WebSerial state
  const [serialMode, setSerialMode] = useState<SerialConnectionMode>('disconnected');
  const [flashing, setFlashing] = useState(false);
  const [serialLogs, setSerialLogs] = useState<string[]>([
    '[info] ESP32 Studio ready over Cloud Run HTTPS WebSerial.',
    '[info] Connect a physical USB ESP32 or switch to Virtual ESP32 mode to flash main.py.',
  ]);

  // Gemini BOM, Debug & Async Non-Blocking Google Search Grounding responses
  const [adviceMap, setAdviceMap] = useState<Record<string, GeminiAlternativeAdvice>>({});
  const [bomGroundingMap, setBomGroundingMap] = useState<
    Record<string, { loading: boolean; result: GroundingResult | null }>
  >({});
  const [loadingAdviceId, setLoadingAdviceId] = useState<string | null>(null);
  const [debugDiagnosis, setDebugDiagnosis] = useState<GeminiDebugDiagnosis | null>(null);
  const [debugBusy, setDebugBusy] = useState(false);
  const [sandboxAudit, setSandboxAudit] = useState<FirmwareSandboxAuditReport | null>(null);
  const [sandboxAuditBusy, setSandboxAuditBusy] = useState(false);

  // Detached, non-blocking helper for Vertex AI Google Search Grounding (never blocks UI actions)
  const requestGroundingAsync = useCallback(
    async (params: {
      kind: 'chat' | 'bom' | 'debug';
      boardName: string;
      query: string;
      context?: string;
    }): Promise<GroundingResult | null> => {
      try {
        const res = await fetch('/api/gemini/grounding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        if (!res.ok) return null;
        return (await res.json()) as GroundingResult;
      } catch {
        return null;
      }
    },
    [],
  );

  const appendLog = useCallback((line: string) => {
    setSerialLogs((prev) => [...prev.slice(-140), line]);
  }, []);

  const serialBridgeRef = useRef<WebSerialBridge | null>(null);
  if (!serialBridgeRef.current) {
    serialBridgeRef.current = new WebSerialBridge(
      (line) => appendLog(line),
      (mode) => setSerialMode(mode),
    );
  }

  const activeBoardProfile = useMemo(() => getBoardProfile(activeBoardId), [activeBoardId]);

  // Resolve all 10 catalog components + any extra cloned instances (e.g., Light Bulb #2)
  const resolvedAll = useMemo<ActiveComponentView[]>(
    () =>
      GALLERY_COMPONENTS.map((item) =>
        resolveComponentView(
          item,
          swappedMap,
          pinOverrides,
          positionOverrides,
          behaviorOverrides,
          activeBoardId,
        ),
      ),
    [swappedMap, pinOverrides, positionOverrides, behaviorOverrides, activeBoardId],
  );

  const resolvedExtras = useMemo<ActiveComponentView[]>(
    () =>
      extraInstances
        .map((extra) =>
          resolveExtraInstanceView(
            extra,
            swappedMap,
            pinOverrides,
            positionOverrides,
            behaviorOverrides,
            activeBoardId,
          ),
        )
        .filter((v): v is ActiveComponentView => v !== null),
    [extraInstances, swappedMap, pinOverrides, positionOverrides, behaviorOverrides, activeBoardId],
  );

  const attachedViews = useMemo<ActiveComponentView[]>(
    () => [
      ...resolvedAll.filter((c) => attachedIds.includes(c.baseId)),
      ...resolvedExtras,
    ],
    [resolvedAll, attachedIds, resolvedExtras],
  );

  const handleMoveComponent = useCallback(
    (instanceId: string, position: [number, number, number]) => {
      setPositionOverrides((prev) => ({
        ...prev,
        [instanceId]: position,
      }));
    },
    [],
  );

  const attachedAssignments = useMemo<AttachedAssignment[]>(
    () =>
      attachedViews.map((component) => ({
        component,
        primaryPin: component.primaryPin,
        secondaryPin: component.secondaryPin,
      })),
    [attachedViews],
  );

  const occupiedPinMap = useMemo(
    () => getOccupiedPinMap(attachedAssignments),
    [attachedAssignments],
  );

  const wiringModeComponent = useMemo(
    () =>
      attachedViews.find((c) => c.instanceId === wiringModeId) ??
      resolvedAll.find((c) => c.instanceId === wiringModeId) ??
      null,
    [attachedViews, resolvedAll, wiringModeId],
  );

  const totalCostUsd = useMemo(() => {
    const partsSum = attachedViews.reduce((acc, item) => acc + item.unitPriceUsd, 0);
    return activeBoardProfile.baseCostUsd + partsSum;
  }, [activeBoardProfile.baseCostUsd, attachedViews]);

  const powerBudget = useMemo(
    () => computePowerBudget(attachedViews, activeBoardId),
    [attachedViews, activeBoardId],
  );

  const wireMetrics = useMemo(
    () => analyzeWireLayout(attachedViews, activeBoardId),
    [attachedViews, activeBoardId],
  );

  const activeCasePreset = useMemo(
    () => getBoardCasePreset(activeCaseId, activeBoardId),
    [activeCaseId, activeBoardId],
  );

  const handleCycleLightShowPattern = useCallback(() => {
    setLightShowPattern((prev) => {
      const idx = LIGHT_SHOW_PATTERNS.indexOf(prev);
      return LIGHT_SHOW_PATTERNS[(idx + 1) % LIGHT_SHOW_PATTERNS.length];
    });
  }, []);

  const handleSelectCase = useCallback(
    (caseId: BoardCaseId) => {
      const preset = getBoardCasePreset(caseId, activeBoardId);
      setActiveCaseId(preset.id);
      setLightShowPattern('CHASE');
      setSongConfig(DEFAULT_JINGLE_SONG);
      setAttachedIds([...preset.attachedIds]);
      setExtraInstances(preset.extraInstances.map((e) => ({ ...e })));
      setPinOverrides({ ...preset.pinOverrides });
      setPositionOverrides({ ...preset.positionOverrides });
      setBehaviorOverrides({ ...preset.behaviorOverrides });
      setBoardOffset([0, 0, 0]);
      setCustomCode(null);
      setLastValidation(null);
      setHighlightedErrorPin(null);
      setWiringModeId(null);
    },
    [activeBoardId],
  );

  const handleSelectBoard = useCallback(
    (nextBoardId: BoardId) => {
      if (nextBoardId === activeBoardId) return;
      const nextProfile = getBoardProfile(nextBoardId);
      serialBridgeRef.current?.setBoard(nextBoardId);

      // Compute pins already taken by attached catalog components on the target board
      const occupied = new Set<string>();
      for (const baseId of attachedIds) {
        const item = GALLERY_COMPONENTS.find((c) => c.id === baseId);
        if (!item) continue;
        const resolved = resolveComponentView(item, swappedMap, {}, {}, {}, nextBoardId);
        if (resolved.protocol !== 'I2C') {
          occupied.add(resolved.primaryPin);
          if (resolved.secondaryPin) occupied.add(resolved.secondaryPin);
        }
      }

      // Remap extra instances cleanly to safe, conflict-free pins + non-colliding positions on target board
      const casePresetForTarget = getBoardCasePreset(activeCaseId, nextBoardId);
      const presetExtraPinMap = new Map(
        casePresetForTarget.extraInstances.map((e) => [e.instanceId, e.primaryPin]),
      );

      const remappedExtras = extraInstances.map((extra) => {
        const baseItem = GALLERY_COMPONENTS.find((c) => c.id === extra.baseId);
        const preferred = presetExtraPinMap.get(extra.instanceId);
        const targetPin = findNearestSafePin(
          baseItem?.requiredCapability ?? 'PWM',
          occupied,
          preferred,
          nextBoardId,
        );
        occupied.add(targetPin);

        const safePos = resolvePeripheralPosition(
          extra.baseId,
          extra.baseId,
          extra.slotPosition3D[0],
          extra.slotPosition3D[1],
          extra.slotPosition3D[2],
          nextBoardId,
        ).position;

        return {
          ...extra,
          primaryPin: targetPin,
          slotPosition3D: safePos,
        };
      });

      // Ensure any custom dragged positions don't collide with the new board's footprint
      const nextPositions: Record<string, [number, number, number]> = {};
      for (const [id, pos] of Object.entries(positionOverrides)) {
        const comp = GALLERY_COMPONENTS.find((c) => c.id === id);
        const baseId = comp?.id ?? 'led-bulb';
        nextPositions[id] = resolvePeripheralPosition(
          baseId,
          baseId,
          pos[0],
          pos[1],
          pos[2],
          nextBoardId,
        ).position;
      }

      setActiveBoardId(nextBoardId);
      setExtraInstances(remappedExtras);
      setPinOverrides({});
      setPositionOverrides(nextPositions);
      setBoardOffset([0, 0, 0]);
      setCustomCode(null);
      setLastValidation(null);
      setHighlightedErrorPin(null);
      setWiringModeId(null);
      setDebugDiagnosis(null);
      appendLog(
        `[info] Switched active board to ${nextProfile.name} (${nextProfile.firmwareLabel} · ${nextProfile.firmwareFilename}).`,
      );
    },
    [
      activeBoardId,
      attachedIds,
      swappedMap,
      activeCaseId,
      extraInstances,
      positionOverrides,
      appendLog,
    ],
  );

  const generatedCode = useMemo(
    () =>
      activeBoardId === 'arduino-uno'
        ? generateArduinoCode(attachedViews, activeCaseId, songConfig)
        : generateMicroPythonCode(attachedViews, activeCaseId, activeBoardId, songConfig),
    [activeBoardId, attachedViews, activeCaseId, songConfig],
  );

  const activeCode = customCode ?? generatedCode;

  const handleExportBuildPack = useCallback(() => {
    const zipName = downloadBuildPack({
      boardId: activeBoardId,
      activeCase: activeCasePreset,
      attached: attachedViews,
      code: activeCode,
      totalCostUsd,
      powerBudget,
    });
    appendLog(`[ok] Exported ${zipName} (${activeBoardProfile.firmwareFilename}, BOM.csv, WIRING_GUIDE.md, project.json).`);
  }, [
    activeBoardId,
    activeCasePreset,
    attachedViews,
    activeCode,
    totalCostUsd,
    powerBudget,
    activeBoardProfile.firmwareFilename,
    appendLog,
  ]);

  const wireComponentToPin = useCallback(
    (component: ActiveComponentView, targetPinId: string) => {
      const result = validatePinAssignment(
        component,
        targetPinId,
        attachedAssignments,
        activeBoardId,
      );
      setLastValidation(result);

      if (!result.valid) {
        setHighlightedErrorPin(targetPinId);
        return;
      }

      setHighlightedErrorPin(null);
      setPinOverrides((prev) => ({
        ...prev,
        [component.instanceId]: {
          primaryPin: targetPinId,
          secondaryPin:
            component.protocol === 'I2C'
              ? activeBoardProfile.i2cSclPin
              : component.secondaryPin,
        },
      }));
      if (!component.isExtraInstance) {
        setAttachedIds((prev) =>
          prev.includes(component.baseId) ? prev : [...prev, component.baseId],
        );
      }
      setWiringModeId(null);
    },
    [attachedAssignments, activeBoardId, activeBoardProfile.i2cSclPin],
  );

  const toggleAttach = useCallback(
    (baseId: string) => {
      const comp = resolvedAll.find((c) => c.baseId === baseId);
      if (!comp) return;

      if (attachedIds.includes(baseId)) {
        setAttachedIds((prev) => prev.filter((id) => id !== baseId));
        setLastValidation(null);
        setHighlightedErrorPin(null);
        if (wiringModeId === baseId) setWiringModeId(null);
        return;
      }

      const result = validatePinAssignment(
        comp,
        comp.primaryPin,
        attachedAssignments,
        activeBoardId,
      );
      setLastValidation(result);
      if (!result.valid && result.suggestedPinId) {
        setPinOverrides((prev) => ({
          ...prev,
          [baseId]: {
            primaryPin: result.suggestedPinId!,
            secondaryPin: result.suggestedSecondaryPinId ?? comp.secondaryPin,
          },
        }));
      }
      setAttachedIds((prev) => [...prev, baseId]);
      setHighlightedErrorPin(null);
    },
    [resolvedAll, attachedIds, attachedAssignments, activeBoardId, wiringModeId],
  );

  const handleDropComponentOnBoard = useCallback(
    (componentId: string) => {
      const comp = resolvedAll.find((c) => c.baseId === componentId);
      if (!comp) return;
      if (!attachedIds.includes(componentId)) {
        toggleAttach(componentId);
      } else {
        setWiringModeId(componentId);
      }
    },
    [resolvedAll, attachedIds, toggleAttach],
  );

  const handlePinClick = useCallback(
    (pin: Esp32PinSpec) => {
      if (wiringModeComponent) {
        wireComponentToPin(wiringModeComponent, pin.id);
        return;
      }
      const wired = occupiedPinMap.get(pin.id);
      if (wired && wired.length > 0) {
        setWiringModeId(wired[0].instanceId);
      }
    },
    [wiringModeComponent, wireComponentToPin, occupiedPinMap],
  );

  const handleApplyAutoReroute = useCallback(
    (result: PinValidationResult) => {
      if (!result.suggestedPinId) return;
      const comp =
        attachedViews.find((c) => c.instanceId === result.componentId || c.baseId === result.componentId) ??
        resolvedAll.find((c) => c.baseId === result.componentId);
      if (!comp) return;
      wireComponentToPin(comp, result.suggestedPinId);
    },
    [attachedViews, resolvedAll, wireComponentToPin],
  );

  // Apply structured Gemini 4 Neon Chat operations to 3D board layout & firmware code (with live SSE thinking stream)
  const handleSendChatMessage = useCallback(
    async (text: string, meta?: ChatSendMeta) => {
      piezoAudio.unlock();
      const now = Date.now();
      const userMsg: StudioChatMessage = {
        id: `u-${now}`,
        role: 'user',
        content: text,
        inputMode: meta?.inputMode ?? 'text',
        sttModel: meta?.sttModel,
        sttLatencyMs: meta?.sttLatencyMs,
      };
      const streamMsgId = `a-${now + 1}`;
      const placeholderMsg: StudioChatMessage = {
        id: streamMsgId,
        role: 'assistant',
        content: '',
        thinking: '',
        streaming: true,
        streamingPhase: 'thinking',
        modelLabel: 'gemini-4-neon',
        mode: 'live',
      };

      setChatMessages((prev) => [...prev, userMsg, placeholderMsg]);
      setChatBusy(true);

      const payload = {
        message: text,
        activeBoard: {
          id: activeBoardProfile.id,
          name: activeBoardProfile.name,
          chipLabel: activeBoardProfile.chipLabel,
          logicVoltage: activeBoardProfile.logicVoltage,
          firmwareLanguage: activeBoardProfile.firmwareLanguage,
          firmwareFilename: activeBoardProfile.firmwareFilename,
          firmwareLabel: activeBoardProfile.firmwareLabel,
          i2cSdaPin: activeBoardProfile.i2cSdaPin,
          i2cSclPin: activeBoardProfile.i2cSclPin,
          safeGeneralPins: activeBoardProfile.safeGeneralPins,
          safePwmPins: activeBoardProfile.safePwmPins,
          safeAdcPins: activeBoardProfile.safeAdcPins,
        },
        activeCase: {
          id: activeCasePreset.id,
          label: activeCasePreset.label,
          description: activeCasePreset.description,
          lightShowPattern:
            activeCasePreset.id === 'bulb-lightshow' ? lightShowPattern : undefined,
          songTitle: activeCasePreset.id === 'jingle-bells' ? songConfig.title : undefined,
          songTheme: activeCasePreset.id === 'jingle-bells' ? songConfig.theme : undefined,
        },
        history: chatMessages.slice(-6).map((m) => ({
          role: m.role,
          content: m.content,
        })),
        boardState: attachedViews.map((c) => {
          const pinSpec = activeBoardProfile.pinMap[c.primaryPin];
          return {
            instanceId: c.instanceId,
            baseId: c.baseId,
            shortName: c.shortName,
            primaryPin: c.primaryPin,
            secondaryPin: c.secondaryPin,
            pinSide: pinSpec?.side ?? 'right',
            pinZ: pinSpec ? Number(pinSpec.position3D[2].toFixed(2)) : 0,
            protocol: c.protocol,
            behavior: c.behavior,
            customColor: c.customColor,
            position: c.slotPosition3D,
            componentSide: c.slotPosition3D[0] < 0 ? 'left' : 'right',
          };
        }),
        wireAnalysis: wireMetrics,
        boardPinGeometry: getBoardHeaderPinSummary(activeBoardId),
        currentCode: activeCode,
        catalog: resolvedAll.map((c) => ({
          id: c.baseId,
          name: c.name,
          protocol: c.protocol,
          defaultPin: c.primaryPin,
        })),
      };

      try {
        const res = await fetch('/api/gemini/chat-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        let finalData: {
          mode?: 'live' | 'local-fallback' | 'filtered';
          model?: string;
          decisionGate?: DecisionGateInfo | null;
          activeSkills?: string[];
          ragContext?: RagContextInfo | null;
          contextCache?: ContextCacheInfo | null;
          thinking?: string;
          reply?: string;
          operations?: ChatBoardOperation[];
          lightShowPattern?: string | null;
          songConfig?: Partial<MelodyConfig> | null;
          updatedCode?: string | null;
        } | null = null;

        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          const processSseFrame = (frame: string) => {
            const lines = frame.split(/\r?\n/);
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) return;
            const rawData = dataLines.join('\n');
            let parsed: Record<string, unknown>;
            try {
              parsed = JSON.parse(rawData);
            } catch {
              return;
            }

            if (eventName === 'meta') {
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.id === streamMsgId
                    ? {
                        ...m,
                        modelLabel:
                          typeof parsed.model === 'string' ? parsed.model : m.modelLabel,
                        mode:
                          parsed.mode === 'live' ||
                          parsed.mode === 'local-fallback' ||
                          parsed.mode === 'filtered'
                            ? parsed.mode
                            : m.mode,
                        decisionGate:
                          parsed.decisionGate && typeof parsed.decisionGate === 'object'
                            ? (parsed.decisionGate as DecisionGateInfo)
                            : m.decisionGate,
                        activeSkills: Array.isArray(parsed.activeSkills)
                          ? (parsed.activeSkills as string[])
                          : m.activeSkills,
                        ragContext:
                          parsed.ragContext && typeof parsed.ragContext === 'object'
                            ? (parsed.ragContext as RagContextInfo)
                            : m.ragContext,
                        contextCache:
                          parsed.contextCache && typeof parsed.contextCache === 'object'
                            ? (parsed.contextCache as ContextCacheInfo)
                            : m.contextCache,
                      }
                    : m,
                ),
              );
            } else if (eventName === 'thought' && typeof parsed.delta === 'string') {
              const delta = parsed.delta;
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.id === streamMsgId
                    ? { ...m, thinking: `${m.thinking || ''}${delta}` }
                    : m,
                ),
              );
            } else if (eventName === 'status' && parsed.phase === 'applying') {
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.id === streamMsgId ? { ...m, streamingPhase: 'applying' } : m,
                ),
              );
            } else if (eventName === 'done') {
              finalData = parsed as typeof finalData;
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split(/\r?\n\r?\n/);
            buffer = frames.pop() ?? '';
            for (const frame of frames) {
              if (frame.trim()) processSseFrame(frame);
            }
          }
          if (buffer.trim()) {
            processSseFrame(buffer);
          }
        } else {
          finalData = await res.json();
        }

        const data = finalData || {};
        const operations: ChatBoardOperation[] = Array.isArray(data.operations)
          ? data.operations
          : [];

        const appliedSummary: string[] = [];
        const occupiedSet = new Set<string>(
          attachedViews.flatMap((c) => [c.primaryPin, c.secondaryPin].filter(Boolean) as string[]),
        );
        const existingPositions: Array<[number, number, number]> = attachedViews.map(
          (c) => c.slotPosition3D,
        );

        let nextAttachedIds = [...attachedIds];
        let nextExtras = [...extraInstances];
        const nextPinOverrides = { ...pinOverrides };
        const nextPositionOverrides = { ...positionOverrides };
        const nextBehaviorOverrides = { ...behaviorOverrides };

        for (const op of operations) {
          if (op.action === 'add_instance' && op.baseId) {
            const baseItem = GALLERY_COMPONENTS.find((c) => c.id === op.baseId);
            const resolvedBase = resolvedAll.find((c) => c.baseId === op.baseId);
            if (!baseItem || !resolvedBase) continue;

            const existingCount =
              (nextAttachedIds.includes(op.baseId) ? 1 : 0) +
              nextExtras.filter((e) => e.baseId === op.baseId).length;

            // Validate or allocate a safe conflict-free pin for the active board
            const candidatePin =
              op.pin &&
              isValidPinForBoard(op.pin, activeBoardId) &&
              !occupiedSet.has(op.pin) &&
              activeBoardProfile.pinMap[op.pin]?.capabilities.includes(
                resolvedBase.requiredCapability,
              )
                ? op.pin
                : findNearestSafePin(
                    resolvedBase.requiredCapability,
                    occupiedSet,
                    resolvedBase.primaryPin,
                    activeBoardId,
                  );
            occupiedSet.add(candidatePin);

            const instanceNum = existingCount + 1;
            const instanceId = `${op.baseId}-${instanceNum}-${Date.now().toString(36).slice(-3)}`;
            const pos =
              typeof op.positionX === 'number' && typeof op.positionZ === 'number'
                ? resolvePeripheralPosition(
                    baseItem.id,
                    resolvedBase.effectiveId,
                    op.positionX,
                    baseItem.slotPosition3D[1],
                    op.positionZ,
                    activeBoardId,
                  ).position
                : findSmartNonCrossingPosition(
                    baseItem.id,
                    resolvedBase.effectiveId,
                    baseItem.slotPosition3D[1],
                    candidatePin,
                    existingPositions,
                    activeBoardId,
                  );
            existingPositions.push(pos);

            const behavior = (op.behavior || 'default') as ComponentBehavior;
            const label = op.label || `${baseItem.shortName} #${instanceNum}`;

            nextExtras.push({
              instanceId,
              baseId: baseItem.id,
              customName: label,
              primaryPin: candidatePin,
              secondaryPin: resolvedBase.secondaryPin,
              behavior,
              customColor: op.color || undefined,
              slotPosition3D: pos,
            });
            appliedSummary.push(`Added ${label} on ${candidatePin}`);
          } else if (op.action === 'attach_catalog' && op.baseId) {
            const baseItem = GALLERY_COMPONENTS.find((c) => c.id === op.baseId);
            const resolvedBase = resolvedAll.find((c) => c.baseId === op.baseId);
            if (!baseItem || !resolvedBase) continue;

            if (!nextAttachedIds.includes(baseItem.id)) {
              nextAttachedIds.push(baseItem.id);
              const pin =
                op.pin &&
                isValidPinForBoard(op.pin, activeBoardId) &&
                !occupiedSet.has(op.pin) &&
                activeBoardProfile.pinMap[op.pin]?.capabilities.includes(
                  resolvedBase.requiredCapability,
                )
                  ? op.pin
                  : findNearestSafePin(
                      resolvedBase.requiredCapability,
                      occupiedSet,
                      resolvedBase.primaryPin,
                      activeBoardId,
                    );
              occupiedSet.add(pin);
              nextPinOverrides[baseItem.id] = {
                primaryPin: pin,
                secondaryPin: resolvedBase.secondaryPin,
              };
              const smartPos =
                typeof op.positionX === 'number' && typeof op.positionZ === 'number'
                  ? resolvePeripheralPosition(
                      baseItem.id,
                      resolvedBase.effectiveId,
                      op.positionX,
                      baseItem.slotPosition3D[1],
                      op.positionZ,
                      activeBoardId,
                    ).position
                  : findSmartNonCrossingPosition(
                      baseItem.id,
                      resolvedBase.effectiveId,
                      baseItem.slotPosition3D[1],
                      pin,
                      existingPositions,
                      activeBoardId,
                    );
              nextPositionOverrides[baseItem.id] = smartPos;
              existingPositions.push(smartPos);
              appliedSummary.push(`Attached ${baseItem.shortName} on ${pin}`);
            }
            if (op.behavior || op.color) {
              nextBehaviorOverrides[baseItem.id] = {
                behavior: (op.behavior || 'default') as ComponentBehavior,
                customColor: op.color || undefined,
              };
            }
          } else if (op.action === 'update_instance') {
            // Smart target matching: exact instanceId -> color/label match -> latest matching baseId
            let matchedView = attachedViews.find((v) => v.instanceId === op.instanceId);
            if (!matchedView && op.color) {
              matchedView = attachedViews.find(
                (v) =>
                  (!op.baseId || v.baseId === op.baseId) &&
                  (v.customColor || '').toLowerCase() === op.color!.toLowerCase(),
              );
            }
            if (!matchedView && op.label) {
              matchedView = attachedViews.find(
                (v) => v.shortName.toLowerCase() === op.label!.toLowerCase(),
              );
            }
            if (!matchedView && op.baseId) {
              const sameBase = attachedViews.filter((v) => v.baseId === op.baseId);
              matchedView = sameBase[sameBase.length - 1];
            }

            const targetId = matchedView?.instanceId || op.instanceId || op.baseId;
            if (!targetId) continue;

            if (op.behavior || op.color) {
              const nextBeh = (op.behavior ||
                nextBehaviorOverrides[targetId]?.behavior ||
                matchedView?.behavior ||
                'default') as ComponentBehavior;
              const nextColor =
                (op.color || undefined) ??
                nextBehaviorOverrides[targetId]?.customColor ??
                matchedView?.customColor;

              nextBehaviorOverrides[targetId] = {
                behavior: nextBeh,
                customColor: nextColor,
              };

              nextExtras = nextExtras.map((ex) =>
                ex.instanceId === targetId
                  ? { ...ex, behavior: nextBeh, customColor: nextColor }
                  : ex,
              );
            }
            if (op.pin && isValidPinForBoard(op.pin, activeBoardId)) {
              nextPinOverrides[targetId] = {
                primaryPin: op.pin,
                secondaryPin: nextPinOverrides[targetId]?.secondaryPin,
              };
              nextExtras = nextExtras.map((ex) =>
                ex.instanceId === targetId ? { ...ex, primaryPin: op.pin! } : ex,
              );
            }
            if (
              typeof op.positionX === 'number' &&
              typeof op.positionZ === 'number' &&
              matchedView
            ) {
              const movedPos = resolvePeripheralPosition(
                matchedView.baseId,
                matchedView.effectiveId,
                op.positionX,
                matchedView.slotPosition3D[1],
                op.positionZ,
                activeBoardId,
              ).position;
              nextPositionOverrides[targetId] = movedPos;
              nextExtras = nextExtras.map((ex) =>
                ex.instanceId === targetId ? { ...ex, slotPosition3D: movedPos } : ex,
              );
            }
            appliedSummary.push(
              `Updated ${matchedView?.shortName || targetId}${
                op.behavior && op.behavior !== 'default' ? ` (${op.behavior})` : ''
              }${op.pin ? ` → ${op.pin}` : ''}`,
            );
          } else if (op.action === 'move_component') {
            let matchedView = attachedViews.find((v) => v.instanceId === op.instanceId);
            if (!matchedView && op.label) {
              matchedView = attachedViews.find(
                (v) => v.shortName.toLowerCase() === op.label!.toLowerCase(),
              );
            }
            if (!matchedView && op.baseId) {
              matchedView = attachedViews.find((v) => v.baseId === op.baseId);
            }
            const targetId = matchedView?.instanceId || op.instanceId || op.baseId;
            if (!targetId || !matchedView) continue;

            const desiredX =
              typeof op.positionX === 'number' ? op.positionX : matchedView.slotPosition3D[0];
            const desiredZ =
              typeof op.positionZ === 'number' ? op.positionZ : matchedView.slotPosition3D[2];
            const movedPos = resolvePeripheralPosition(
              matchedView.baseId,
              matchedView.effectiveId,
              desiredX,
              matchedView.slotPosition3D[1],
              desiredZ,
              activeBoardId,
            ).position;

            nextPositionOverrides[targetId] = movedPos;
            nextExtras = nextExtras.map((ex) =>
              ex.instanceId === targetId ? { ...ex, slotPosition3D: movedPos } : ex,
            );

            if (op.pin && isValidPinForBoard(op.pin, activeBoardId)) {
              nextPinOverrides[targetId] = {
                primaryPin: op.pin,
                secondaryPin: nextPinOverrides[targetId]?.secondaryPin,
              };
              nextExtras = nextExtras.map((ex) =>
                ex.instanceId === targetId ? { ...ex, primaryPin: op.pin! } : ex,
              );
            }
            appliedSummary.push(
              `Moved ${matchedView.shortName} to (${movedPos[0].toFixed(1)}, ${movedPos[2].toFixed(1)})${
                op.pin ? ` on ${op.pin}` : ''
              }`,
            );
          } else if (op.action === 'optimize_wiring') {
            // Rebuild current full attached list including any parts added/updated earlier in this turn
            const workingViews: ActiveComponentView[] = [
              ...GALLERY_COMPONENTS.filter((item) => nextAttachedIds.includes(item.id)).map((item) =>
                resolveComponentView(
                  item,
                  swappedMap,
                  nextPinOverrides,
                  nextPositionOverrides,
                  nextBehaviorOverrides,
                  activeBoardId,
                ),
              ),
              ...nextExtras
                .map((extra) =>
                  resolveExtraInstanceView(
                    extra,
                    swappedMap,
                    nextPinOverrides,
                    nextPositionOverrides,
                    nextBehaviorOverrides,
                    activeBoardId,
                  ),
                )
                .filter((v): v is ActiveComponentView => v !== null),
            ];

            const opt = computeOptimalSpatialLayout(workingViews, activeBoardId, {
              allowPinReassign: op.allowPinReassign !== false,
            });

            Object.entries(opt.pinOverrides).forEach(([id, pins]) => {
              nextPinOverrides[id] = pins;
            });
            Object.entries(opt.positionOverrides).forEach(([id, pos]) => {
              nextPositionOverrides[id] = pos;
            });
            nextExtras = nextExtras.map((ex) => ({
              ...ex,
              primaryPin: opt.pinOverrides[ex.instanceId]?.primaryPin ?? ex.primaryPin,
              secondaryPin: opt.pinOverrides[ex.instanceId]?.secondaryPin ?? ex.secondaryPin,
              slotPosition3D: opt.positionOverrides[ex.instanceId] ?? ex.slotPosition3D,
            }));

            const lenDeltaPct =
              opt.before.totalSignalLength > 0
                ? Math.round(
                    ((opt.before.totalSignalLength - opt.after.totalSignalLength) /
                      opt.before.totalSignalLength) *
                      100,
                  )
                : 0;
            appliedSummary.push(
              `Spatial wire optimization: ${opt.before.signalCrossings} → ${opt.after.signalCrossings} crossings · ${opt.before.crossBoardCount} → ${opt.after.crossBoardCount} cross-PCB${
                lenDeltaPct > 0 ? ` · wire length -${lenDeltaPct}%` : ''
              }`,
            );
            for (const ch of opt.changes.slice(0, 4)) {
              appliedSummary.push(ch);
            }
          } else if (op.action === 'remove_instance') {
            const targetId = op.instanceId || op.baseId;
            if (!targetId) continue;
            if (nextExtras.some((e) => e.instanceId === targetId)) {
              nextExtras = nextExtras.filter((e) => e.instanceId !== targetId);
              appliedSummary.push(`Removed ${targetId}`);
            } else if (nextAttachedIds.includes(targetId)) {
              nextAttachedIds = nextAttachedIds.filter((id) => id !== targetId);
              appliedSummary.push(`Detached ${targetId}`);
            }
          }
        }

        const boardChanged = operations.length > 0;
        if (boardChanged) {
          setAttachedIds(nextAttachedIds);
          setExtraInstances(nextExtras);
          setPinOverrides(nextPinOverrides);
          setPositionOverrides(nextPositionOverrides);
          setBehaviorOverrides(nextBehaviorOverrides);
        }

        if (
          typeof data.lightShowPattern === 'string' &&
          LIGHT_SHOW_PATTERNS.includes(data.lightShowPattern as LightShowPattern)
        ) {
          setLightShowPattern(data.lightShowPattern as LightShowPattern);
          appliedSummary.push(`Set light show pattern to ${data.lightShowPattern}`);
        }

        const VALID_THEMES: SongTheme[] = ['christmas', 'birthday', 'stars', 'celebration', 'music'];
        let songChanged = false;
        if (
          data.songConfig &&
          Array.isArray(data.songConfig.notes) &&
          data.songConfig.notes.length >= 3
        ) {
          const cleanNotes = data.songConfig.notes
            .slice(0, 48)
            .map((n) => ({
              freq: Math.min(4000, Math.max(80, Math.round(Number(n.freq) || 440))),
              durMs: Math.min(1800, Math.max(50, Math.round(Number(n.durMs) || 240))),
              gapMs: Math.min(500, Math.max(20, Math.round(Number(n.gapMs) || 65))),
            }));
          const rawTheme = String(data.songConfig.theme || 'music') as SongTheme;
          const nextSong: MelodyConfig = {
            title: String(data.songConfig.title || 'Custom Song').slice(0, 28),
            idleBanner: String(data.songConfig.idleBanner || 'MELODY READY').slice(0, 18),
            lyricA: String(data.songConfig.lyricA || 'NOW PLAYING').slice(0, 19),
            lyricB: String(data.songConfig.lyricB || 'ENJOY THE SONG!').slice(0, 19),
            theme: VALID_THEMES.includes(rawTheme) ? rawTheme : 'music',
            notes: cleanNotes,
          };
          setSongConfig(nextSong);
          songChanged = true;
          appliedSummary.push(
            `Updated 3D melody & OLED animation to "${nextSong.title}" (${cleanNotes.length} notes · ${nextSong.theme})`,
          );
        } else if (
          activeCaseId === 'jingle-bells' &&
          typeof data.updatedCode === 'string' &&
          data.updatedCode.trim().length > 20
        ) {
          const parsedSong = parseMelodyFromCode(data.updatedCode);
          if (parsedSong) {
            setSongConfig(parsedSong);
            songChanged = true;
            appliedSummary.push(
              `Synced 3D melody & OLED animation from code: "${parsedSong.title}" (${parsedSong.notes.length} notes)`,
            );
          }
        }

        let codeUpdated = false;
        if (typeof data.updatedCode === 'string' && data.updatedCode.trim().length > 20) {
          setCustomCode(data.updatedCode);
          codeUpdated = true;
        } else if (boardChanged || songChanged) {
          // Clear custom override so auto-synced firmware immediately reflects new hardware, rules & melody
          setCustomCode(null);
          codeUpdated = true;
        }

        const shouldRunAsyncGrounding = data.mode === 'live' && !data.decisionGate?.blocked;
        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === streamMsgId
              ? {
                  ...m,
                  content: data.reply || 'Updated the 3D board layout and firmware.',
                  thinking: data.thinking || m.thinking,
                  streaming: false,
                  streamingPhase: undefined,
                  modelLabel: data.model || m.modelLabel,
                  mode: data.mode || m.mode,
                  decisionGate: data.decisionGate ?? m.decisionGate,
                  activeSkills: data.activeSkills ?? m.activeSkills,
                  ragContext: data.ragContext ?? m.ragContext,
                  contextCache: data.contextCache ?? m.contextCache,
                  appliedSummary,
                  codeUpdated,
                  groundingLoading: shouldRunAsyncGrounding,
                }
              : m,
          ),
        );

        // Fire-and-forget async Google Search Grounding AFTER primary 3D & firmware update completes
        if (shouldRunAsyncGrounding) {
          void requestGroundingAsync({
            kind: 'chat',
            boardName: activeBoardProfile.name,
            query: text,
            context: [data.reply, ...appliedSummary].filter(Boolean).join(' | '),
          }).then((grounding) => {
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === streamMsgId
                  ? {
                      ...m,
                      grounding: grounding?.grounded || grounding?.summary ? grounding : null,
                      groundingLoading: false,
                    }
                  : m,
              ),
            );
          });
        }
      } catch (err) {
        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === streamMsgId
              ? {
                  ...m,
                  streaming: false,
                  streamingPhase: undefined,
                  content: `Could not reach Gemini Copilot: ${
                    err instanceof Error ? err.message : String(err)
                  }`,
                }
              : m,
          ),
        );
      } finally {
        setChatBusy(false);
      }
    },
    [
      activeBoardId,
      activeBoardProfile,
      activeCasePreset,
      activeCaseId,
      lightShowPattern,
      songConfig,
      chatMessages,
      attachedViews,
      resolvedAll,
      activeCode,
      attachedIds,
      extraInstances,
      pinOverrides,
      positionOverrides,
      behaviorOverrides,
      swappedMap,
      wireMetrics,
      requestGroundingAsync,
    ],
  );

  const handleVerifyBomWithSearch = useCallback(
    (item: ComponentItem) => {
      setBomGroundingMap((prev) => ({
        ...prev,
        [item.id]: { loading: true, result: prev[item.id]?.result ?? null },
      }));
      const altLabel = item.alternative ? ` vs drop-in alternative ${item.alternative.name}` : '';
      void requestGroundingAsync({
        kind: 'bom',
        boardName: activeBoardProfile.name,
        query: `${item.name} (${item.sku})${altLabel}`,
        context: `Protocol: ${item.protocol}, Rail: ${item.powerRail}, Studio price: $${item.unitPriceUsd.toFixed(2)}`,
      }).then((grounding) => {
        setBomGroundingMap((prev) => ({
          ...prev,
          [item.id]: {
            loading: false,
            result: grounding?.grounded || grounding?.summary ? grounding : null,
          },
        }));
      });
    },
    [activeBoardProfile.name, requestGroundingAsync],
  );

  const handleRequestGeminiAlternative = useCallback(
    async (item: ComponentItem) => {
      setLoadingAdviceId(item.id);
      try {
        const res = await fetch('/api/gemini/suggest-alternative', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            activeBoard: {
              id: activeBoardProfile.id,
              name: activeBoardProfile.name,
              firmwareLabel: activeBoardProfile.firmwareLabel,
              logicVoltage: activeBoardProfile.logicVoltage,
            },
            componentId: item.id,
            componentName: item.name,
            sku: item.sku,
            unitPriceUsd: item.unitPriceUsd,
            stockCount: item.stockCount,
            protocol: item.protocol,
            defaultPin:
              resolvedAll.find((c) => c.baseId === item.id)?.primaryPin ?? item.primaryPin,
            catalogAlternative: item.alternative,
            attachedPins: attachedViews.map((c) => ({
              id: c.instanceId,
              pin: c.primaryPin,
              protocol: c.protocol,
            })),
          }),
        });
        const data = await res.json();
        if (data.suggestion) {
          setAdviceMap((prev) => ({
            ...prev,
            [item.id]: {
              componentId: item.id,
              mode: data.mode,
              model: data.model,
              ...data.suggestion,
            },
          }));
          // Non-blocking async Google Search grounding for live market pricing & datasheet verification
          handleVerifyBomWithSearch(item);
        }
      } catch (err) {
        appendLog(`[error] Gemini alternative query failed: ${String(err)}`);
      } finally {
        setLoadingAdviceId(null);
      }
    },
    [activeBoardProfile, resolvedAll, attachedViews, appendLog, handleVerifyBomWithSearch],
  );

  const handleApplySwap = useCallback(
    (baseId: string) => {
      const base = GALLERY_COMPONENTS.find((c) => c.id === baseId);
      if (!base?.alternative) return;
      const alt = base.alternative;
      setSwappedMap((prev) => ({ ...prev, [baseId]: alt }));
      setPinOverrides((prev) => {
        const copy = { ...prev };
        delete copy[baseId];
        return copy;
      });
      setAttachedIds((prev) => (prev.includes(baseId) ? prev : [...prev, baseId]));
      const altBoardPin =
        activeBoardProfile.defaultComponentPins[alt.id]?.primaryPin ?? alt.primaryPin;
      setLastValidation({
        valid: true,
        severity: 'ok',
        pinId: altBoardPin,
        componentId: baseId,
        title: `Swapped to ${alt.name}`,
        message: `${alt.note}. Total cost, 3D model, and ${activeBoardProfile.firmwareLabel} driver are now synced.`,
        powerRailPinId:
          alt.powerRail === '5V'
            ? activeBoardProfile.power5vPin
            : activeBoardProfile.power3v3Pin,
        gndPinId: activeBoardProfile.gndRightPin,
      });
    },
    [activeBoardProfile],
  );

  const handleRevertSwap = useCallback((baseId: string) => {
    setSwappedMap((prev) => {
      const copy = { ...prev };
      delete copy[baseId];
      return copy;
    });
  }, []);

  const handleConnectHardware = async () => {
    await serialBridgeRef.current?.connectHardware(activeBoardId);
  };

  const handleConnectSimulated = () => {
    serialBridgeRef.current?.connectSimulated(activeBoardId);
  };

  const handleDisconnectSerial = async () => {
    await serialBridgeRef.current?.disconnect();
  };

  const handleRunSandboxAudit = useCallback(
    async (codeOverride?: string): Promise<FirmwareSandboxAuditReport | null> => {
      setSandboxAuditBusy(true);
      try {
        const res = await fetch('/api/firmware/audit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: codeOverride ?? activeCode,
            boardId: activeBoardId,
            language: activeBoardId === 'arduino-uno' ? 'arduino-cpp' : 'micropython',
          }),
        });
        if (!res.ok) return null;
        const report = (await res.json()) as FirmwareSandboxAuditReport;
        setSandboxAudit(report);
        appendLog(
          `[sandbox] Firmware build & security audit (${report.sandbox.engine}, ${report.sandbox.durationMs}ms): ${report.verdict.toUpperCase()} (${report.errorCount} errors, ${report.warningCount} warnings)`,
        );
        return report;
      } catch (err) {
        appendLog(`[sandbox] Audit skipped: ${String(err)}`);
        return null;
      } finally {
        setSandboxAuditBusy(false);
      }
    },
    [activeCode, activeBoardId, appendLog],
  );

  const handleFlashCode = async () => {
    setFlashing(true);
    try {
      const audit = await handleRunSandboxAudit(activeCode);
      if (audit && audit.verdict === 'blocked') {
        appendLog(
          '[error] Flash halted by isolated security sandbox — resolve syntax/security/electrical errors above before flashing.',
        );
        return;
      }
      await serialBridgeRef.current?.flashFirmware(activeCode, activeBoardId);
    } finally {
      setFlashing(false);
    }
  };

  const handleInjectSampleTraceback = () => {
    if (activeBoardId === 'arduino-uno') {
      appendLog('[avr-check] sketch.ino:42:3: error: analogWrite(4, 230) on Arduino Uno R3');
      appendLog('  const int PIN_LAMP = 4;');
      appendLog('HardwareError: Pin D4 lacks hardware PWM (~) on ATmega328P. Use ~D3, ~D5, ~D6, ~D9, ~D10, or ~D11.');
      return;
    }
    if (activeBoardId === 'esp32-s3-box') {
      appendLog('Traceback (most recent call last):');
      appendLog('  File "main.py", line 44, in <module>');
      appendLog('ValueError: Pin(43) is reserved for UART0 TX on ESP32-S3-BOX Pmod2. Use Pmod PWM pins GPIO 12, 13, 38, or 39.');
      return;
    }
    appendLog('Traceback (most recent call last):');
    appendLog('  File "main.py", line 18, in <module>');
    appendLog('  File "main.py", line 12, in init_lamp');
    appendLog('ValueError: Pin(34) cannot be used as PWM/OUT. GPIO 34 is input-only on ESP32.');
  };

  const handleDiagnoseTraceback = async (tracebackText: string) => {
    setDebugBusy(true);
    appendLog(
      `[gemini] Analyzing ${activeBoardProfile.firmwareLabel} error against ${activeBoardProfile.name} pinout...`,
    );
    try {
      const res = await fetch('/api/gemini/debug-serial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activeBoard: {
            id: activeBoardProfile.id,
            name: activeBoardProfile.name,
            chipLabel: activeBoardProfile.chipLabel,
            firmwareLabel: activeBoardProfile.firmwareLabel,
            firmwareFilename: activeBoardProfile.firmwareFilename,
            safePwmPins: activeBoardProfile.safePwmPins,
            safeAdcPins: activeBoardProfile.safeAdcPins,
            i2cSdaPin: activeBoardProfile.i2cSdaPin,
            i2cSclPin: activeBoardProfile.i2cSclPin,
          },
          traceback: tracebackText,
          code: activeCode,
          attachedComponents: attachedViews.map((c) => ({
            id: c.instanceId,
            name: c.name,
            pin: c.primaryPin,
            protocol: c.protocol,
          })),
        }),
      });
      const data = await res.json();
      if (data.diagnosis) {
        const diag: GeminiDebugDiagnosis = {
          mode: data.mode,
          model: data.model,
          ...data.diagnosis,
          groundingLoading: true,
        };
        setDebugDiagnosis(diag);
        if (diag.offendingPin) {
          setHighlightedErrorPin(diag.offendingPin);
        }
        appendLog(
          `[gemini] ${diag.rootCause}${
            diag.offendingPin ? ` (highlighted ${diag.offendingPin} on 3D board)` : ''
          }`,
        );
        // Fire-and-forget async Google Search grounding for official datasheet / MicroPython / Arduino references
        void requestGroundingAsync({
          kind: 'debug',
          boardName: activeBoardProfile.name,
          query: `${diag.rootCause}${diag.offendingPin ? ` (${diag.offendingPin})` : ''}`,
          context: tracebackText.slice(0, 400),
        }).then((grounding) => {
          setDebugDiagnosis((prev) =>
            prev && prev.rootCause === diag.rootCause
              ? {
                  ...prev,
                  grounding: grounding?.grounded || grounding?.summary ? grounding : null,
                  groundingLoading: false,
                }
              : prev,
          );
        });
      }
    } catch (err) {
      appendLog(`[error] Gemini debug request failed: ${String(err)}`);
    } finally {
      setDebugBusy(false);
    }
  };

  const handleApplyDebugFix = (diag: GeminiDebugDiagnosis) => {
    if (diag.suggestedPinReroute?.fromPin && diag.suggestedPinReroute?.toPin) {
      const fromNum = diag.suggestedPinReroute.fromPin.replace(/\D/g, '');
      const toNum = diag.suggestedPinReroute.toPin.replace(/\D/g, '');
      if (fromNum && toNum) {
        const patched =
          activeBoardId === 'arduino-uno'
            ? activeCode.replace(
                new RegExp(`(PIN_\\w+\\s*=\\s*)${fromNum}\\b`, 'g'),
                `$1${toNum}`,
              )
            : activeCode.replace(new RegExp(`Pin\\(${fromNum}\\)`, 'g'), `Pin(${toNum})`);
        setCustomCode(patched);
      }
    }
    setHighlightedErrorPin(diag.offendingPin);
    appendLog('[ok] Applied Gemini fix and highlighted pin on 3D workbench.');
    setActiveTab('3d');
  };

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-bench-canvas text-bench-ink">
      {/* Single Compact Precision Header Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-bench-hairline bg-bench-surface px-4 py-2.5 lg:flex-nowrap lg:px-6">
        <div className="flex items-center gap-3">
          <span className="h-3.5 w-3.5 shrink-0 rounded-[3px] bg-bench-gold" aria-hidden="true" />
          <h1 className="text-[19px] font-bold tracking-[-0.03em] text-bench-ink">
            {activeBoardProfile.studioTitle}
          </h1>

          {/* Microcontroller Board Selector */}
          <div
            role="group"
            aria-label="Board selector"
            className="flex items-center rounded-lg border border-bench-hairline bg-bench-canvas p-0.5 text-[13px]"
          >
            {BOARD_LIST.map((board) => {
              const selected = activeBoardId === board.id;
              return (
                <button
                  key={board.id}
                  type="button"
                  onClick={() => handleSelectBoard(board.id)}
                  title={`${board.name} (${board.chipLabel} · ${board.firmwareLabel})`}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors duration-200 ease-studio ${
                    selected
                      ? 'bg-bench-elevated text-bench-gold'
                      : 'text-bench-muted hover:text-bench-ink'
                  }`}
                >
                  {board.shortName}
                </button>
              );
            })}
          </div>
        </div>

        <nav
          role="tablist"
          aria-label="Studio workspaces"
          className="order-3 flex w-full items-center rounded-lg border border-bench-hairline bg-bench-canvas p-0.5 sm:w-auto lg:order-2"
        >
          {(
            [
              { id: '3d', label: '3D Workbench' },
              { id: 'code', label: 'Code & Serial' },
              { id: 'inventory', label: 'Bill of Materials' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 rounded-md px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-200 ease-studio sm:flex-initial ${
                  active
                    ? 'bg-bench-elevated text-bench-ink'
                    : 'text-bench-muted hover:text-bench-ink'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="order-2 flex flex-wrap items-center gap-3 lg:order-3">
          {/* Top-Right Demo Case Selector */}
          <div
            role="group"
            aria-label="Demo case selector"
            className="flex items-center rounded-lg border border-bench-hairline bg-bench-canvas p-0.5 text-[13px]"
          >
            {BOARD_CASES.map((preset) => {
              const selected = activeCaseId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectCase(preset.id)}
                  title={preset.description}
                  className={`rounded-md px-3 py-1 font-medium transition-colors duration-200 ease-studio ${
                    selected
                      ? 'bg-bench-gold text-[#111613]'
                      : 'text-bench-muted hover:text-bench-ink'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className="hidden items-baseline gap-2 text-left transition-colors duration-200 ease-studio hover:text-bench-gold xl:flex"
            title="View full Bill of Materials"
          >
            <span className="text-[13px] text-bench-muted">Board cost</span>
            <span className="tabular-nums text-sm font-semibold text-bench-ink">
              ${totalCostUsd.toFixed(2)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (serialMode === 'disconnected') {
                setActiveTab('code');
                if (WebSerialBridge.isSupported() && WebSerialBridge.isSecureContext()) {
                  void handleConnectHardware();
                } else {
                  handleConnectSimulated();
                }
              } else {
                setActiveTab('code');
              }
            }}
            className={`hidden items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors duration-200 ease-studio sm:inline-flex ${
              serialMode !== 'disconnected'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/20'
                : 'border-bench-hairline bg-bench-elevated text-bench-ink hover:border-bench-gold/60 hover:text-bench-gold'
            }`}
          >
            <Usb className="h-4 w-4" />
            {serialMode === 'webserial'
              ? 'USB connected'
              : serialMode === 'simulated'
                ? `Virtual ${activeBoardProfile.shortName}`
                : `Connect ${activeBoardProfile.shortName}`}
          </button>
        </div>
      </header>

      {/* Main Active Workspace */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {activeTab === '3d' && (
          <div className="flex min-h-0 flex-1 flex-col">
            <StudioViewport3D
              boardId={activeBoardId}
              activeCaseId={activeCaseId}
              activeCaseLabel={activeCasePreset.label}
              activeCode={activeCode}
              isCustomCode={customCode !== null}
              lightShowPattern={lightShowPattern}
              songConfig={songConfig}
              powerBudget={powerBudget}
              wireMetrics={wireMetrics}
              onCycleLightShowPattern={handleCycleLightShowPattern}
              attached={attachedViews}
              occupiedPinMap={occupiedPinMap}
              dinoPlaying={false}
              serialMode={serialMode}
              highlightedErrorPin={highlightedErrorPin}
              lastValidation={lastValidation}
              wiringModeComponent={wiringModeComponent}
              onClearValidation={() => setLastValidation(null)}
              onApplyAutoReroute={handleApplyAutoReroute}
              onPinClick={handlePinClick}
              onDropComponentOnBoard={handleDropComponentOnBoard}
              onCancelWiringMode={() => setWiringModeId(null)}
              onClearErrorHighlight={() => setHighlightedErrorPin(null)}
              boardOffset={boardOffset}
              onMoveBoard={setBoardOffset}
              onMoveComponent={handleMoveComponent}
              chatOpen={chatOpen}
              onToggleChatOpen={() => setChatOpen((o) => !o)}
              chatMessages={chatMessages}
              chatBusy={chatBusy}
              onSendChatMessage={handleSendChatMessage}
              onOpenCodeTab={() => setActiveTab('code')}
            />

            {/* Bottom Horizontal Component Dock */}
            <section
              aria-label="Supported components gallery"
              className="shrink-0 border-t border-bench-hairline bg-bench-surface px-4 py-3 lg:px-6"
            >
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-bench-ink">Hardware components</h2>
                <p className="tabular-nums text-[13px] text-bench-muted">
                  {attachedViews.length} wired on board · Drag onto PCB or select pin
                </p>
              </div>

              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {resolvedAll.map((comp) => {
                  const isAttached = attachedIds.includes(comp.baseId);
                  const extraCount = extraInstances.filter((e) => e.baseId === comp.baseId).length;
                  const isWiring = wiringModeId === comp.baseId;
                  return (
                    <div
                      key={comp.baseId}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/esp32-component', comp.baseId);
                      }}
                      className={`flex w-52 shrink-0 flex-col justify-between rounded-lg border p-3 text-left transition-colors duration-200 ease-studio ${
                        isWiring
                          ? 'border-emerald-400 bg-emerald-950/40'
                          : isAttached
                            ? 'border-bench-gold/60 bg-bench-elevated'
                            : 'border-bench-hairline bg-bench-canvas hover:border-bench-muted/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleAttach(comp.baseId)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-bench-muted" />
                          <span className="truncate text-sm font-semibold text-bench-ink">
                            {comp.shortName}
                            {extraCount > 0 ? ` (${extraCount + (isAttached ? 1 : 0)})` : ''}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setWiringModeId((prev) =>
                                prev === comp.baseId ? null : comp.baseId,
                              )
                            }
                            aria-label={`Assign GPIO pin for ${comp.shortName}`}
                            title="Assign custom GPIO pin on 3D PCB"
                            className={`rounded p-1 transition-colors duration-200 ease-studio ${
                              isWiring
                                ? 'bg-emerald-400 text-[#09140e]'
                                : 'text-bench-muted hover:bg-bench-surface hover:text-bench-gold'
                            }`}
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleAttach(comp.baseId)}
                            aria-label={
                              isAttached
                                ? `Detach ${comp.shortName}`
                                : `Attach ${comp.shortName}`
                            }
                            className="rounded p-1 text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-ink"
                          >
                            {isAttached ? (
                              <Check className="h-4 w-4 text-bench-gold" />
                            ) : (
                              <Plus className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 flex items-baseline justify-between gap-2 text-[13px]">
                        <span className="font-mono text-bench-muted">{comp.primaryPin}</span>
                        <span className="tabular-nums font-semibold text-bench-ink">
                          ${comp.unitPriceUsd.toFixed(2)}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center gap-3 text-[13px]">
                        <PurchaseLinks itemId={comp.effectiveId} label={comp.name} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'code' && (
          <CodeStudioView
            boardId={activeBoardId}
            code={activeCode}
            isCustomEdited={customCode !== null}
            attached={attachedViews}
            serialMode={serialMode}
            serialLogs={serialLogs}
            flashing={flashing}
            debugDiagnosis={debugDiagnosis}
            debugBusy={debugBusy}
            sandboxAudit={sandboxAudit}
            sandboxAuditBusy={sandboxAuditBusy}
            onCodeChange={(next) => {
              setCustomCode(next);
              setSandboxAudit(null);
            }}
            onResyncCode={() => {
              setCustomCode(null);
              setSandboxAudit(null);
            }}
            onRunSandboxAudit={() => void handleRunSandboxAudit()}
            onConnectHardware={handleConnectHardware}
            onConnectSimulated={handleConnectSimulated}
            onDisconnectSerial={handleDisconnectSerial}
            onFlashCode={handleFlashCode}
            onSoftReset={() => void serialBridgeRef.current?.sendSoftReset()}
            onClearLogs={() => setSerialLogs(['[info] Serial console cleared.'])}
            onInjectSampleTraceback={handleInjectSampleTraceback}
            onDiagnoseTraceback={handleDiagnoseTraceback}
            onApplyDebugFix={handleApplyDebugFix}
            onExportBuildPack={handleExportBuildPack}
          />
        )}

        {activeTab === 'inventory' && (
          <InventoryBomView
            boardId={activeBoardId}
            attachedIds={attachedIds}
            attachedViews={attachedViews}
            resolvedAll={resolvedAll}
            swappedMap={swappedMap}
            totalCostUsd={totalCostUsd}
            powerBudget={powerBudget}
            adviceMap={adviceMap}
            bomGroundingMap={bomGroundingMap}
            loadingAdviceId={loadingAdviceId}
            onRequestGeminiAlternative={handleRequestGeminiAlternative}
            onVerifyBomWithSearch={handleVerifyBomWithSearch}
            onApplySwap={handleApplySwap}
            onRevertSwap={handleRevertSwap}
            onToggleAttach={toggleAttach}
            onExportBuildPack={handleExportBuildPack}
          />
        )}
      </main>
    </div>
  );
}

function PurchaseLinks({ itemId, label }: { itemId: string; label: string }) {
  const { amazonUrl, taobaoUrl } = getEcommerceLinks(itemId, label);
  return (
    <div
      className="flex items-center gap-3 text-[13px]"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <a
        href={amazonUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-gold"
      >
        Amazon
        <ExternalLink className="h-3 w-3" />
      </a>
      <a
        href={taobaoUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-gold"
      >
        Taobao
        <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}
