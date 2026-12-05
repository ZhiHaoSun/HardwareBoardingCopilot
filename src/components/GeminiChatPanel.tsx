import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ChevronRight,
  Code2,
  GitBranch,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Sparkles,
} from 'lucide-react';
import type { ComponentBehavior } from '../data/catalog';
import type { BoardCaseId } from '../data/boardCases';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';
import type { WireLayoutMetrics } from '../engine/wireLayoutOptimizer';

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

export interface StudioChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  streaming?: boolean;
  streamingPhase?: 'thinking' | 'applying';
  modelLabel?: string;
  mode?: 'live' | 'local-fallback' | 'filtered';
  decisionGate?: DecisionGateInfo | null;
  appliedSummary?: string[];
  codeUpdated?: boolean;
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
  onSendMessage: (text: string) => Promise<void>;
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const liveThoughtRef = useRef<HTMLParagraphElement | null>(null);
  const starterPrompts = STARTER_PROMPTS_BY_CASE[activeCaseId];
  const boardProfile = getBoardProfile(boardId);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    if (liveThoughtRef.current) {
      liveThoughtRef.current.scrollTop = liveThoughtRef.current.scrollHeight;
    }
  }, [messages, busy, open]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    setDraft('');
    await onSendMessage(trimmed);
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
                      ? 'font-semibold text-bench-ink'
                      : 'font-semibold text-bench-gold'
                  }
                >
                  {msg.role === 'user' ? 'You' : msg.modelLabel || 'Gemini 4 Neon'}
                </span>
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
        <textarea
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder="Ask Gemini to add/edit parts, optimize wire layout, or update code..."
          className="w-full resize-none rounded-lg border border-bench-hairline bg-bench-surface px-3 py-2 text-sm text-bench-ink placeholder-bench-muted focus:border-bench-gold focus:outline-none"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[13px] text-bench-muted">Enter to send</span>
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-bench-gold px-3.5 py-1.5 text-[13px] font-semibold text-[#111613] transition-colors duration-200 ease-studio hover:bg-bench-goldHover disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            {busy ? 'Thinking' : 'Send'}
          </button>
        </div>
      </form>
    </aside>
  );
}
