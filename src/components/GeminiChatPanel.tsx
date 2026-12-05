import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ChevronRight,
  Code2,
  GitBranch,
  Loader2,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { ComponentBehavior } from '../data/catalog';
import type { BoardCaseId } from '../data/boardCases';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';
import type { WireLayoutMetrics } from '../engine/wireLayoutOptimizer';
import { GroundingCitations, type GroundingResult } from './GroundingCitations';

export interface ChatSendMeta {
  inputMode?: 'text' | 'voice';
  sttModel?: string;
  sttLatencyMs?: number;
}

export interface ChatBoardOperation {
  action:
    | 'add_instance'
    | 'update_instance'
    | 'remove_instance'
    | 'attach_catalog'
    | 'move_component'
    | 'optimize_wiring';
  baseId?: string;
  instanceId?: string | null;
  label?: string | null;
  pin?: string | null;
  behavior?: ComponentBehavior;
  color?: string | null;
  positionX?: number | null;
  positionZ?: number | null;
  allowPinReassign?: boolean | null;
}

export interface DecisionGateInfo {
  model: string;
  choice: 'hardware_studio' | 'off_topic' | string;
  offTopicProbability: number;
  hardwareProbability?: number;
  confidence: number;
  threshold: number;
  blocked: boolean;
  outputTokens: number;
  latencyMs: number;
}

export interface RagContextInfo {
  engine: string;
  latencyMs?: number;
  chunks: Array<{ id: string; title: string; source: string; score: number }>;
}

export interface ContextCacheInfo {
  mode: 'explicit' | 'implicit-prefix' | string;
  cacheName?: string | null;
  cachedTokens?: number;
  promptTokens?: number;
  cacheHitRatio?: number;
}

export interface StudioChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  inputMode?: 'text' | 'voice';
  sttModel?: string;
  sttLatencyMs?: number;
  thinking?: string;
  streaming?: boolean;
  streamingPhase?: 'thinking' | 'applying';
  modelLabel?: string;
  mode?: 'live' | 'local-fallback' | 'filtered';
  decisionGate?: DecisionGateInfo | null;
  activeSkills?: string[];
  ragContext?: RagContextInfo | null;
  contextCache?: ContextCacheInfo | null;
  appliedSummary?: string[];
  codeUpdated?: boolean;
  grounding?: GroundingResult | null;
  groundingLoading?: boolean;
}

interface GeminiChatPanelProps {
  boardId: BoardId;
  activeCaseId: BoardCaseId;
  activeCaseLabel: string;
  wireMetrics: WireLayoutMetrics;
  open: boolean;
  onToggleOpen: () => void;
  messages: StudioChatMessage[];
  busy: boolean;
  onSendMessage: (text: string, meta?: ChatSendMeta) => Promise<void>;
  onOpenCodeTab: () => void;
}

const STARTER_PROMPTS_BY_CASE: Record<BoardCaseId, string[]> = {
  'dino-arcade': [
    'Optimize the 3D spatial layout and pin wiring so no wires cross each other',
    'Add another bulb that lights up when the button is not pressed and lights down when pressed',
    'Add a blue bulb that lights up only when Dino hits a barrier',
    'Add a NeoPixel ring and an ultrasonic distance sensor, then organize the wiring neatly',
  ],
  'bulb-lightshow': [
    'Optimize the 3D spatial layout and pin wiring so all 4 bulbs are neatly organized without crossing wires',
    'Switch the light show to SPARKLE mode and add a purple shimmering bulb',
    'Change the Cyan Bulb to light up only when the push button is pressed',
    'Add a Ring Bell buzzer and a NeoPixel ring, then untangle all wires',
  ],
  'jingle-bells': [
    'Optimize the 3D spatial layout and pin wiring so no wires cross each other',
    'Add a blue sparkling bulb that shimmers during Jingle Bells',
    'Add a NeoPixel RGB ring to celebrate along with the Christmas song',
    'Change the Gold Xmas Bulb to light up only when the push button is pressed',
  ],
};

function pickBestAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const idx = dataUrl.indexOf(',');
      resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read audio recording'));
    reader.readAsDataURL(blob);
  });
}

export function GeminiChatPanel({
  boardId,
  activeCaseId,
  activeCaseLabel,
  wireMetrics,
  open,
  onToggleOpen,
  messages,
  busy,
  onSendMessage,
  onOpenCodeTab,
}: GeminiChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>(() => Array(10).fill(0.15));
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const liveThoughtRef = useRef<HTMLParagraphElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const peakRmsRef = useRef(0);
  const startedAtRef = useRef(0);
  const cancelledRef = useRef(false);

  const starterPrompts = STARTER_PROMPTS_BY_CASE[activeCaseId];
  const boardProfile = getBoardProfile(boardId);

  const cleanupAudioHardware = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setRecording(false);
    setRecordingSec(0);
    setAudioLevels(Array(10).fill(0.15));
  };

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      cleanupAudioHardware();
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    if (liveThoughtRef.current) {
      liveThoughtRef.current.scrollTop = liveThoughtRef.current.scrollHeight;
    }
  }, [messages, busy, open]);

  const startVoiceRecording = async () => {
    if (busy || transcribing || recording) return;
    setVoiceError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError('Microphone recording is unavailable in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      peakRmsRef.current = 0;
      cancelledRef.current = false;
      startedAtRef.current = Date.now();

      const mimeType = pickBestAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      // Live Web Audio RMS & waveform meter
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const timeBuf = new Float32Array(analyser.fftSize);
          const freqBuf = new Uint8Array(analyser.frequencyBinCount);

          const tickMeter = () => {
            analyser.getFloatTimeDomainData(timeBuf);
            let sumSq = 0;
            for (let i = 0; i < timeBuf.length; i += 1) {
              sumSq += timeBuf[i] * timeBuf[i];
            }
            const rms = Math.sqrt(sumSq / timeBuf.length);
            if (rms > peakRmsRef.current) peakRmsRef.current = rms;

            analyser.getByteFrequencyData(freqBuf);
            const bars: number[] = [];
            for (let b = 0; b < 10; b += 1) {
              const val = freqBuf[2 + b * 4] / 255;
              bars.push(Math.max(0.14, Math.min(1, val * 1.45)));
            }
            setAudioLevels(bars);
            rafRef.current = requestAnimationFrame(tickMeter);
          };
          rafRef.current = requestAnimationFrame(tickMeter);
        }
      } catch {
        // Fallback: recording still works without live AudioContext meter
        peakRmsRef.current = 0.1;
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const wasCancelled = cancelledRef.current;
        const durationMs = Date.now() - startedAtRef.current;
        const peakRms = peakRmsRef.current;
        const actualMime = recorder.mimeType || mimeType || 'audio/webm';
        const chunks = [...audioChunksRef.current];
        cleanupAudioHardware();

        if (wasCancelled) return;
        if (durationMs < 350 || chunks.length === 0) {
          setVoiceError('Recording was too short. Hold and speak your command clearly.');
          return;
        }
        if (peakRms < 0.012) {
          setVoiceError('No speech detected. Check that your microphone is unmuted.');
          return;
        }

        const blob = new Blob(chunks, { type: actualMime });
        setTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await fetch('/api/gemini/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64,
              mimeType: actualMime,
              activeBoardName: boardProfile.name,
              activeCaseLabel,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data?.error || `HTTP ${res.status}`);
          }
          const transcript = typeof data?.transcript === 'string' ? data.transcript.trim() : '';
          if (!data?.hasSpeech || !transcript) {
            setVoiceError('Could not detect intelligible speech. Try speaking closer to the mic.');
            return;
          }
          setTranscribing(false);
          await onSendMessage(transcript, {
            inputMode: 'voice',
            sttModel: typeof data.model === 'string' ? data.model : 'gemini-3-flash-preview',
            sttLatencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
          });
        } catch (err) {
          setVoiceError(
            err instanceof Error ? err.message : 'Audio transcription failed. Please try again.',
          );
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start(200);
      setRecording(true);
      setRecordingSec(0);
      timerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setRecordingSec(sec);
        if (sec >= 40 && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 250);
    } catch (err) {
      cleanupAudioHardware();
      const msg = err instanceof Error ? err.message : String(err);
      setVoiceError(
        msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('notallowed')
          ? 'Microphone access denied. Allow mic permission in browser settings.'
          : `Microphone error: ${msg}`,
      );
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupAudioHardware();
    }
  };

  const cancelVoiceRecording = () => {
    cancelledRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupAudioHardware();
    }
  };

  const formatTimer = (sec: number) =>
    `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || busy || recording || transcribing) return;
    setDraft('');
    await onSendMessage(trimmed, { inputMode: 'text' });
  };

  // Collapsed state: minimal left-edge tap handle leaving 3D workbench unobstructed
  if (!open) {
    return (
      <div className="pointer-events-auto absolute left-4 top-3 z-20 lg:left-6">
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={false}
          aria-label="Open Gemini Copilot chat panel"
          className="inline-flex items-center gap-2 rounded-lg border border-bench-hairline bg-bench-surface/95 px-3.5 py-2 text-[13px] font-medium text-bench-ink shadow-lg backdrop-blur transition-colors duration-200 ease-studio hover:border-bench-gold/60 hover:text-bench-gold"
        >
          <PanelLeftOpen className="h-4 w-4 text-bench-gold" />
          <span>Gemini Chat</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Gemini Copilot hardware chat"
      className="z-20 flex h-full w-[380px] max-w-[92vw] shrink-0 flex-col border-r border-bench-hairline bg-bench-surface"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-bench-hairline px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-bench-gold" />
            <h2 className="text-sm font-semibold text-bench-ink">Gemini Copilot</h2>
          </div>
          <p className="mt-0.5 text-[13px] text-bench-muted">
            {boardProfile.shortName} · {activeCaseLabel}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={true}
          aria-label="Collapse Gemini chat panel"
          className="rounded-md p-1.5 text-bench-muted transition-colors duration-200 ease-studio hover:bg-bench-elevated hover:text-bench-ink"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      {/* Live Spatial Wire Routing Status Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-bench-hairline bg-bench-canvas px-4 py-2 text-[13px]">
        <div className="flex min-w-0 items-center gap-2">
          {wireMetrics.isOptimal ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          ) : (
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          )}
          <span
            className={`truncate ${
              wireMetrics.isOptimal ? 'text-emerald-400' : 'text-amber-300'
            }`}
          >
            {wireMetrics.isOptimal
              ? '0 crossings · Clean layout'
              : `${wireMetrics.signalCrossings} crossing${wireMetrics.signalCrossings === 1 ? '' : 's'}${
                  wireMetrics.crossBoardCount > 0
                    ? ` · ${wireMetrics.crossBoardCount} cross-PCB`
                    : ''
                }`}
          </span>
        </div>

        <button
          type="button"
          disabled={busy || wireMetrics.signalWireCount === 0}
          onClick={() =>
            void onSendMessage(
              'Optimize the 3D spatial layout and pin wiring so no wires cross each other',
            )
          }
          title="Ask Gemini 4 Neon to untangle crossing wires and organize 3D spatial layout"
          className="shrink-0 rounded-md border border-bench-hairline bg-bench-surface px-2.5 py-1 text-[13px] font-medium text-bench-ink transition-colors duration-200 ease-studio hover:border-bench-gold/60 hover:text-bench-gold disabled:opacity-40"
        >
          Optimize wires
        </button>
      </div>

      {/* Scrollable Message Thread */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-bench-muted">
              Describe hardware or behavior changes in plain English. Gemini 4 Neon updates the 3D{' '}
              {boardProfile.name} workbench, wiring, simulation rules, and{' '}
              {boardProfile.firmwareLabel} firmware together.
            </p>

            <div className="space-y-2 border-t border-bench-hairline pt-3">
              <p className="text-[13px] font-medium text-bench-ink">Try a prompt</p>
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void onSendMessage(prompt)}
                  disabled={busy}
                  className="block w-full rounded-lg border border-bench-hairline bg-bench-canvas px-3 py-2.5 text-left text-[13px] leading-snug text-bench-ink transition-colors duration-200 ease-studio hover:border-bench-gold/60 hover:text-bench-gold disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-[13px]">
                <span
                  className={
                    msg.role === 'user'
                      ? 'inline-flex items-center gap-1.5 font-semibold text-bench-ink'
                      : 'font-semibold text-bench-gold'
                  }
                >
                  {msg.role === 'user' ? (
                    <>
                      {msg.inputMode === 'voice' && (
                        <Mic className="h-3.5 w-3.5 text-bench-gold" />
                      )}
                      <span>You</span>
                    </>
                  ) : (
                    msg.modelLabel || 'Gemini 4 Neon'
                  )}
                </span>
                {msg.role === 'user' && msg.inputMode === 'voice' && (
                  <span className="font-mono text-[13px] text-bench-muted">
                    Voice · {msg.sttModel || 'gemini-3-flash-preview'}
                    {typeof msg.sttLatencyMs === 'number'
                      ? ` · ${(msg.sttLatencyMs / 1000).toFixed(1)}s`
                      : ''}
                  </span>
                )}
                {msg.role === 'assistant' && msg.mode && (
                  <span
                    className={
                      msg.mode === 'filtered'
                        ? 'text-sky-300'
                        : msg.mode === 'live'
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                    }
                  >
                    {msg.mode === 'filtered'
                      ? `Filtered · ${((msg.decisionGate?.offTopicProbability ?? 0.95) * 100).toFixed(1)}% off-topic`
                      : msg.mode === 'live'
                        ? 'Live thinking'
                        : 'Local fallback'}
                  </span>
                )}
              </div>

              {msg.role === 'user' ? (
                <div className="rounded-lg bg-bench-elevated px-3.5 py-2.5 text-sm leading-relaxed text-bench-ink">
                  {msg.content}
                </div>
              ) : (
                <div className="space-y-2.5 rounded-lg border border-bench-hairline bg-bench-canvas px-3.5 py-3 text-sm text-bench-ink">
                  {msg.decisionGate && (
                    <div
                      className={`flex items-center justify-between gap-2 border-b border-bench-hairline pb-2 font-mono text-[13px] ${
                        msg.decisionGate.blocked ? 'text-sky-300' : 'text-bench-muted'
                      }`}
                    >
                      <span>
                        {msg.decisionGate.blocked
                          ? `Decision API blocked (${(msg.decisionGate.offTopicProbability * 100).toFixed(1)}% not hardware ≥ ${(msg.decisionGate.threshold * 100).toFixed(0)}%)`
                          : `Decision API passed (${(msg.decisionGate.offTopicProbability * 100).toFixed(1)}% not hardware < ${(msg.decisionGate.threshold * 100).toFixed(0)}%)`}
                      </span>
                      <span>{msg.decisionGate.outputTokens} out tok</span>
                    </div>
                  )}

                  {msg.activeSkills && msg.activeSkills.length > 0 && (
                    <div className="truncate font-mono text-[13px] text-bench-muted" title={msg.activeSkills.join(', ')}>
                      Skills: {msg.activeSkills.join(' · ')}
                    </div>
                  )}

                  {(msg.ragContext || msg.contextCache) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[12px] text-bench-muted">
                      {msg.ragContext && msg.ragContext.chunks?.length > 0 && (
                        <span
                          title={msg.ragContext.chunks
                            .map((c) => `${c.title} (${c.source})`)
                            .join('\n')}
                        >
                          RAG: {msg.ragContext.engine} ({msg.ragContext.chunks.length} datasheet
                          {msg.ragContext.chunks.length === 1 ? '' : 's'})
                        </span>
                      )}
                      {msg.contextCache && (
                        <span>
                          Cache: {msg.contextCache.mode}
                          {typeof msg.contextCache.cachedTokens === 'number' &&
                          msg.contextCache.cachedTokens > 0
                            ? ` · ${msg.contextCache.cachedTokens} tok hit`
                            : ''}
                        </span>
                      )}
                    </div>
                  )}

                  {msg.streaming ? (
                    <div className="space-y-2 text-[13px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-medium text-bench-gold">
                          <Brain className="h-3.5 w-3.5 animate-pulse text-bench-gold" />
                          <span>
                            {msg.streamingPhase === 'applying'
                              ? 'Applying 3D circuit & firmware...'
                              : 'Thinking live...'}
                          </span>
                        </span>
                        <span className="font-mono text-[13px] text-bench-muted">SSE</span>
                      </div>
                      <p
                        ref={liveThoughtRef}
                        className="max-h-60 overflow-y-auto whitespace-pre-wrap border-l-2 border-bench-gold/70 pl-3 font-mono text-[13px] leading-relaxed text-bench-muted"
                      >
                        {msg.thinking || `Inspecting ${boardProfile.name} pins and constraints...`}
                      </p>
                    </div>
                  ) : (
                    msg.thinking && (
                      <details className="group text-[13px] text-bench-muted">
                        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 font-medium text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-gold">
                          <Brain className="h-3.5 w-3.5 text-bench-gold" />
                          <span>Model thinking</span>
                          <ChevronRight className="h-3.5 w-3.5 transition-transform duration-200 ease-studio group-open:rotate-90" />
                        </summary>
                        <p className="mt-2 whitespace-pre-wrap border-l-2 border-bench-hairline pl-3 font-mono text-[13px] leading-relaxed text-bench-muted">
                          {msg.thinking}
                        </p>
                      </details>
                    )
                  )}

                  {msg.content && (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  )}

                  {msg.appliedSummary && msg.appliedSummary.length > 0 && (
                    <div className="space-y-1 border-t border-bench-hairline pt-2 text-[13px] text-emerald-400">
                      {msg.appliedSummary.map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                      {msg.codeUpdated && (
                        <button
                          type="button"
                          onClick={onOpenCodeTab}
                          className="mt-1 inline-flex items-center gap-1.5 font-medium text-bench-gold transition-colors duration-200 ease-studio hover:text-bench-goldHover"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          Inspect updated {boardProfile.firmwareFilename}
                        </button>
                      )}
                    </div>
                  )}

                  {!msg.streaming && (msg.groundingLoading || msg.grounding) && (
                    <GroundingCitations
                      grounding={msg.grounding}
                      loading={msg.groundingLoading}
                    />
                  )}
                </div>
              )}
            </div>
          ))
        )}

        {busy && !messages.some((m) => m.streaming) && (
          <div className="flex items-center gap-2 rounded-lg border border-bench-hairline bg-bench-canvas px-3.5 py-3 text-[13px] text-bench-muted">
            <Brain className="h-4 w-4 animate-pulse text-bench-gold" />
            <span>Gemini 4 Neon is thinking and updating board layout...</span>
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-bench-hairline bg-bench-canvas p-3"
      >
        {voiceError && (
          <div className="mb-2 flex items-start justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-[13px] text-rose-200">
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              aria-label="Dismiss microphone error"
              className="shrink-0 text-rose-300 hover:text-rose-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {recording && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-rose-500/50 bg-rose-950/35 px-3 py-2 text-[13px]">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-400" />
              <span className="font-mono font-medium text-rose-200">
                {formatTimer(recordingSec)}
              </span>
              <div className="flex h-5 items-end gap-0.5" aria-hidden="true">
                {audioLevels.map((lvl, idx) => (
                  <span
                    key={idx}
                    style={{ height: `${Math.round(lvl * 18)}px` }}
                    className="w-1 rounded-sm bg-bench-gold transition-[height] duration-75"
                  />
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancelVoiceRecording}
                className="text-[13px] font-medium text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={stopVoiceRecording}
                className="inline-flex items-center gap-1 rounded-md bg-rose-500 px-2.5 py-1 text-[13px] font-semibold text-white transition-colors duration-200 ease-studio hover:bg-rose-400"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop &amp; send
              </button>
            </div>
          </div>
        )}

        {transcribing && (
          <div className="mb-2 flex items-center gap-2 rounded-lg border border-bench-gold/40 bg-bench-surface px-3 py-2 text-[13px] text-bench-gold">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Transcribing audio with Gemini STT...</span>
          </div>
        )}

        <textarea
          rows={2}
          value={draft}
          disabled={recording || transcribing}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder="Type or tap the mic to ask Gemini to update parts, wires, or code..."
          className="w-full resize-none rounded-lg border border-bench-hairline bg-bench-surface px-3 py-2 text-sm text-bench-ink placeholder-bench-muted focus:border-bench-gold focus:outline-none disabled:opacity-60"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[13px] text-bench-muted">
            {recording ? 'Listening...' : 'Enter to send · Mic for voice'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (recording) stopVoiceRecording();
                else void startVoiceRecording();
              }}
              disabled={busy || transcribing}
              aria-label={recording ? 'Stop voice recording' : 'Start voice input'}
              title={recording ? 'Stop and send voice command' : 'Speak hardware command (Gemini Audio STT)'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-200 ease-studio disabled:opacity-40 ${
                recording
                  ? 'border-rose-500/70 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                  : 'border-bench-hairline bg-bench-surface text-bench-ink hover:border-bench-gold/60 hover:text-bench-gold'
              }`}
            >
              {transcribing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-bench-gold" />
              ) : recording ? (
                <Square className="h-3.5 w-3.5 fill-current text-rose-400" />
              ) : (
                <Mic className="h-3.5 w-3.5 text-bench-gold" />
              )}
              <span>{recording ? 'Stop' : 'Voice'}</span>
            </button>
            <button
              type="submit"
              disabled={busy || recording || transcribing || !draft.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-bench-gold px-3.5 py-1.5 text-[13px] font-semibold text-[#111613] transition-colors duration-200 ease-studio hover:bg-bench-goldHover disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              {busy ? 'Thinking' : 'Send'}
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
}
