import { useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  Bug,
  Check,
  Copy,
  Download,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Usb,
  Wand2,
  Zap,
} from 'lucide-react';
import type { ActiveComponentView } from '../data/catalog';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';
import { WebSerialBridge, type SerialConnectionMode } from '../engine/webSerialBridge';
import { GroundingCitations, type GroundingResult } from './GroundingCitations';

export interface GeminiDebugDiagnosis {
  mode?: string;
  model?: string;
  rootCause: string;
  offendingPin: string | null;
  severity: 'error' | 'warning' | 'info';
  explanation: string;
  fixedCodeSnippet?: string;
  suggestedPinReroute?: { componentId?: string; fromPin: string; toPin: string } | null;
  grounding?: GroundingResult | null;
  groundingLoading?: boolean;
}

export interface FirmwareAuditFinding {
  severity: 'error' | 'warning' | 'info';
  category: 'syntax' | 'security' | 'electrical' | 'secrets';
  line: number;
  rule: string;
  message: string;
}

export interface FirmwareSandboxAuditReport {
  verdict: 'pass' | 'warn' | 'blocked';
  syntaxValid: boolean;
  boardId: string;
  language: string;
  lineCount: number;
  errorCount: number;
  warningCount: number;
  checksRun: string[];
  findings: FirmwareAuditFinding[];
  sandbox: {
    isolatedProcess: boolean;
    envStripped: boolean;
    nonExecutingStaticAst: boolean;
    engine: string;
    timeoutMs: number;
    durationMs: number;
  };
}

interface CodeStudioViewProps {
  boardId: BoardId;
  code: string;
  isCustomEdited: boolean;
  attached: ActiveComponentView[];
  serialMode: SerialConnectionMode;
  serialLogs: string[];
  flashing: boolean;
  debugDiagnosis: GeminiDebugDiagnosis | null;
  debugBusy: boolean;
  sandboxAudit: FirmwareSandboxAuditReport | null;
  sandboxAuditBusy: boolean;
  onCodeChange: (nextCode: string) => void;
  onResyncCode: () => void;
  onRunSandboxAudit: () => void;
  onConnectHardware: () => void;
  onConnectSimulated: () => void;
  onDisconnectSerial: () => void;
  onFlashCode: () => void;
  onSoftReset: () => void;
  onClearLogs: () => void;
  onInjectSampleTraceback: () => void;
  onDiagnoseTraceback: (tracebackText: string) => void;
  onApplyDebugFix: (diagnosis: GeminiDebugDiagnosis) => void;
  onExportBuildPack: () => void;
}

export function CodeStudioView({
  boardId,
  code,
  isCustomEdited,
  serialMode,
  serialLogs,
  flashing,
  debugDiagnosis,
  debugBusy,
  sandboxAudit,
  sandboxAuditBusy,
  onCodeChange,
  onResyncCode,
  onRunSandboxAudit,
  onConnectHardware,
  onConnectSimulated,
  onDisconnectSerial,
  onFlashCode,
  onSoftReset,
  onClearLogs,
  onInjectSampleTraceback,
  onDiagnoseTraceback,
  onApplyDebugFix,
  onExportBuildPack,
}: CodeStudioViewProps) {
  const [copied, setCopied] = useState(false);
  const [editorFailed, setEditorFailed] = useState(false);
  const boardProfile = getBoardProfile(boardId);
  const isArduino = boardId === 'arduino-uno';

  const webSerialSupported = WebSerialBridge.isSupported();
  const isSecure = WebSerialBridge.isSecureContext();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownload = () => {
    const mime = isArduino ? 'text/x-c++src;charset=utf-8' : 'text/x-python;charset=utf-8';
    const blob = new Blob([code], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = boardProfile.firmwareFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const latestTraceback = serialLogs.slice(-16).join('\n');

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-bench-hairline bg-bench-canvas lg:grid-cols-3 lg:divide-x lg:divide-y-0">
      {/* Left 2/3: MicroPython Editor */}
      <section className="flex min-h-0 flex-col bg-bench-surface lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-bench-hairline px-4 py-3 lg:px-6">
          <div className="flex items-baseline gap-3">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-bench-ink">
              Firmware editor
            </h2>
            <span className="font-mono text-[13px] text-bench-muted">
              {boardProfile.firmwareFilename}
            </span>
            <span
              className={`text-[13px] ${
                isCustomEdited ? 'text-amber-300' : 'text-emerald-400'
              }`}
            >
              {isCustomEdited ? 'Edited manually' : `Synced to ${boardProfile.shortName} pins`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isCustomEdited && (
              <button
                type="button"
                onClick={onResyncCode}
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Resync
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-ink"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-ink"
            >
              <Download className="h-3.5 w-3.5" />
              Download {boardProfile.firmwareFilename}
            </button>
            <button
              type="button"
              onClick={onRunSandboxAudit}
              disabled={sandboxAuditBusy}
              title="Build-check and security-audit firmware inside an isolated stripped-env sandbox subprocess"
              className="inline-flex items-center gap-1.5 rounded-lg border border-bench-hairline bg-bench-elevated px-3 py-1.5 text-[13px] font-medium text-sky-300 transition-colors duration-200 ease-studio hover:border-sky-400/60 hover:text-sky-200 disabled:opacity-45"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
              {sandboxAuditBusy ? 'Auditing...' : 'Sandbox audit'}
            </button>
            <button
              type="button"
              onClick={onExportBuildPack}
              title="Download ZIP with firmware, BOM.csv, pin-by-pin WIRING_GUIDE.md, and power audit"
              className="inline-flex items-center gap-1.5 rounded-lg border border-bench-hairline bg-bench-elevated px-3 py-1.5 text-[13px] font-medium text-bench-ink transition-colors duration-200 ease-studio hover:border-bench-gold/60 hover:text-bench-gold"
            >
              <Package className="h-3.5 w-3.5 text-bench-gold" />
              Export build pack
            </button>
            <button
              type="button"
              onClick={onFlashCode}
              disabled={flashing || serialMode === 'disconnected'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-bench-gold px-3.5 py-1.5 text-sm font-semibold text-[#111613] transition-colors duration-200 ease-studio hover:bg-bench-goldHover disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Zap className="h-4 w-4" />
              {flashing
                ? isArduino
                  ? 'Uploading...'
                  : 'Flashing...'
                : isArduino
                  ? serialMode === 'simulated'
                    ? 'Simulate upload'
                    : 'Verify serial'
                  : `Flash to ${boardProfile.shortName}`}
            </button>
          </div>
        </div>

        {/* Isolated Sandbox Build & Security Audit Strip */}
        {sandboxAudit && (
          <div
            className={`border-b border-bench-hairline px-4 py-2.5 text-[13px] ${
              sandboxAudit.verdict === 'blocked'
                ? 'bg-rose-950/40 text-rose-200'
                : sandboxAudit.verdict === 'warn'
                  ? 'bg-amber-950/35 text-amber-200'
                  : 'bg-emerald-950/30 text-emerald-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {sandboxAudit.verdict === 'pass' ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                )}
                Sandbox build &amp; security audit: {sandboxAudit.verdict.toUpperCase()}
                {sandboxAudit.syntaxValid ? ' · Syntax valid' : ' · Syntax error'}
              </span>
              <span className="font-mono text-[12px] text-bench-muted">
                {sandboxAudit.sandbox.engine} · isolated env · {sandboxAudit.sandbox.durationMs} ms
              </span>
            </div>
            {sandboxAudit.findings.length > 0 && (
              <ul className="mt-1.5 space-y-1 font-mono text-[12px]">
                {sandboxAudit.findings.slice(0, 5).map((f, idx) => (
                  <li
                    key={idx}
                    className={f.severity === 'error' ? 'text-rose-300' : 'text-amber-300'}
                  >
                    L{f.line} [{f.category}/{f.rule}]: {f.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 bg-[#0b100e]">
          {editorFailed ? (
            <textarea
              value={code}
              onChange={(e) => onCodeChange(e.target.value)}
              spellCheck={false}
              className="h-full w-full resize-none bg-[#0b100e] p-4 font-mono text-[13px] leading-relaxed text-bench-ink focus:outline-none"
            />
          ) : (
            <Editor
              height="100%"
              language={boardProfile.firmwareLanguage}
              theme="vs-dark"
              value={code}
              onChange={(val) => onCodeChange(val ?? '')}
              loading={
                <div className="flex h-full items-center justify-center bg-[#0b100e] text-[13px] text-bench-muted">
                  Loading {boardProfile.firmwareLabel} editor...
                </div>
              }
              onMount={() => setEditorFailed(false)}
              options={{
                minimap: { enabled: false },
                fontSize: 13,
                lineHeight: 21,
                scrollBeyondLastLine: false,
                wordWrap: 'on',
                automaticLayout: true,
                padding: { top: 14, bottom: 14 },
              }}
            />
          )}
        </div>
      </section>

      {/* Right 1/3: WebSerial Console + Gemini Debugger */}
      <section className="flex min-h-0 flex-col bg-bench-surface">
        <div className="flex items-center justify-between border-b border-bench-hairline px-4 py-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-bench-gold" />
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-bench-ink">
              Serial monitor
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {serialMode !== 'disconnected' && (
              <button
                type="button"
                onClick={onSoftReset}
                aria-label="Soft reset ESP32"
                title="Send soft reset (Ctrl-D)"
                className="rounded p-1.5 text-bench-muted transition-colors duration-200 ease-studio hover:bg-bench-elevated hover:text-bench-ink"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClearLogs}
              aria-label="Clear serial monitor"
              title="Clear console"
              className="rounded p-1.5 text-bench-muted transition-colors duration-200 ease-studio hover:bg-bench-elevated hover:text-bench-ink"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Serial Mode Control Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-bench-hairline bg-bench-elevated/60 px-4 py-2.5 text-[13px]">
          {serialMode === 'disconnected' ? (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onConnectHardware}
                disabled={!webSerialSupported || !isSecure}
                className="inline-flex items-center gap-1.5 font-semibold text-bench-gold transition-colors duration-200 ease-studio hover:text-bench-goldHover disabled:opacity-40"
                title={
                  !webSerialSupported
                    ? 'WebSerial requires Chrome or Edge desktop'
                    : !isSecure
                      ? 'WebSerial requires HTTPS or localhost'
                      : `Attach physical ${boardProfile.shortName} over USB`
                }
              >
                <Usb className="h-4 w-4" />
                Connect USB {boardProfile.shortName}
              </button>
              <span className="text-bench-hairline">|</span>
              <button
                type="button"
                onClick={onConnectSimulated}
                className="font-medium text-bench-ink transition-colors duration-200 ease-studio hover:text-bench-gold"
              >
                Use virtual {boardProfile.shortName}
              </button>
            </div>
          ) : (
            <>
              <span className="font-medium text-emerald-400">
                {serialMode === 'webserial'
                  ? `USB ${boardProfile.shortName} connected at 115200 baud`
                  : `Virtual ${boardProfile.shortName} active at 115200 baud`}
              </span>
              <button
                type="button"
                onClick={onDisconnectSerial}
                className="font-medium text-bench-muted transition-colors duration-200 ease-studio hover:text-rose-300"
              >
                Disconnect
              </button>
            </>
          )}
        </div>

        {/* Scrolling Serial Terminal */}
        <div className="min-h-0 flex-1 space-y-1 overflow-auto bg-bench-canvas p-4 font-mono text-[13px] leading-relaxed">
          {serialLogs.map((line, i) => {
            const isErr =
              line.includes('Traceback') ||
              line.includes('Error') ||
              line.includes('[error]');
            const isOk = line.includes('[ok]') || line.includes('[flash] OK');
            const isAi = line.includes('[gemini]');
            return (
              <div
                key={i}
                className={
                  isErr
                    ? 'text-rose-400'
                    : isOk
                      ? 'text-emerald-400'
                      : isAi
                        ? 'text-bench-gold'
                        : 'text-bench-muted'
                }
              >
                {line}
              </div>
            );
          })}
        </div>

        {/* Serial Diagnostics Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-bench-hairline bg-bench-surface px-4 py-3 text-[13px]">
          <button
            type="button"
            onClick={onInjectSampleTraceback}
            className="inline-flex items-center gap-1.5 font-medium text-rose-300 transition-colors duration-200 ease-studio hover:text-rose-200"
          >
            <Bug className="h-4 w-4" />
            {isArduino
              ? 'Simulate D4 PWM error'
              : boardId === 'esp32-s3-box'
                ? 'Simulate GPIO 43 UART error'
                : 'Simulate GPIO 34 error'}
          </button>

          <button
            type="button"
            disabled={debugBusy}
            onClick={() => onDiagnoseTraceback(latestTraceback)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-bench-elevated px-3 py-1.5 font-semibold text-bench-gold transition-colors duration-200 ease-studio hover:bg-bench-hairline disabled:opacity-45"
          >
            <Sparkles className="h-4 w-4" />
            {debugBusy ? 'Diagnosing...' : 'Diagnose with Gemini'}
          </button>
        </div>

        {/* Gemini Diagnosis Output Panel */}
        {debugDiagnosis && (
          <div className="border-t border-bench-hairline bg-bench-elevated p-4 text-[13px]">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-bench-gold">Gemini hardware diagnosis</h3>
              {debugDiagnosis.offendingPin && (
                <span className="font-mono font-semibold text-rose-400">
                  {debugDiagnosis.offendingPin}
                </span>
              )}
            </div>
            <p className="mt-1.5 font-medium text-bench-ink">{debugDiagnosis.rootCause}</p>
            <p className="mt-1 leading-snug text-bench-muted">{debugDiagnosis.explanation}</p>
            {debugDiagnosis.fixedCodeSnippet && (
              <pre className="mt-2.5 overflow-x-auto rounded-md bg-bench-canvas p-2.5 font-mono text-[13px] text-emerald-300">
                {debugDiagnosis.fixedCodeSnippet}
              </pre>
            )}
            <button
              type="button"
              onClick={() => onApplyDebugFix(debugDiagnosis)}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-[#09140e] transition-colors duration-200 ease-studio hover:bg-emerald-400"
            >
              <Wand2 className="h-4 w-4" />
              Apply fix and highlight pin in 3D
            </button>
            <GroundingCitations
              grounding={debugDiagnosis.grounding}
              loading={debugDiagnosis.groundingLoading}
              compact
            />
          </div>
        )}
      </section>
    </div>
  );
}
