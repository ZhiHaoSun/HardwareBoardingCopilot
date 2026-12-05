import { useMemo, useState } from 'react';
import {
  Box,
  Code2,
  Package,
  Play,
  Square,
  Usb,
  Sparkles,
  Plus,
  Check,
  AlertTriangle,
  Cloud,
  Cpu,
  Terminal,
} from 'lucide-react';
import {
  BASE_BOARD_COST_USD,
  GALLERY_COMPONENTS,
  INITIAL_ATTACHED_IDS,
  ComponentItem,
} from './data/catalog';

type TabId = '3d' | 'code' | 'inventory';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('3d');
  const [attachedIds, setAttachedIds] = useState<string[]>(INITIAL_ATTACHED_IDS);
  const [dinoDemoPlaying, setDinoDemoPlaying] = useState(false);

  const attachedItems = useMemo(
    () => GALLERY_COMPONENTS.filter((c) => attachedIds.includes(c.id)),
    [attachedIds],
  );

  const totalCostUsd = useMemo(() => {
    const partsSum = attachedItems.reduce((acc, item) => acc + item.unitPriceUsd, 0);
    return BASE_BOARD_COST_USD + partsSum;
  }, [attachedItems]);

  const toggleAttach = (id: string) => {
    setAttachedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const samplePythonCode = useMemo(() => {
    const lines = [
      '# Auto-generated MicroPython Skeleton — ESP32 DevKit V1',
      'from machine import Pin, PWM, SoftI2C',
      'import time',
      '',
      '# Connected peripherals:',
      ...attachedItems.map(
        (item) => `# - ${item.name} (${item.protocol}) -> ${item.defaultPin}`,
      ),
      '',
      'def main():',
      '    print("ESP32 Chrome Dino Studio Ready!")',
      '    # Phase 4 will generate full runnable SSD1306 Dino + Buzzer + LED firmware',
      '    while True:',
      '        time.sleep_ms(100)',
      '',
      'if __name__ == "__main__":',
      '    main()',
    ];
    return lines.join('\n');
  }, [attachedItems]);

  return (
    <div className="flex h-screen w-screen flex-col bg-[#080c14] text-slate-100">
      {/* Top Header Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800 bg-[#0f1623] px-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/40">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-white">
              ESP32 Hardware Programming Studio
            </h1>
            <p className="text-[11px] text-slate-400">
              3D Digital Twin · Gemini 4 Copilot · Cloud Run Skeleton
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setDinoDemoPlaying((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              dinoDemoPlaying
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
            }`}
          >
            {dinoDemoPlaying ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {dinoDemoPlaying ? 'Stop Dino 3D Demo' : 'Play Dino 3D Demo'}
          </button>

          <button
            type="button"
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-white"
            title="WebSerial ESP32 connection (Phase 4)"
          >
            <Usb className="h-3.5 w-3.5 text-cyan-400" />
            Connect ESP32
          </button>

          <span className="hidden items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-400 sm:flex">
            <Cloud className="h-3 w-3 text-cyan-400" />
            Cloud Run Ready
          </span>
        </div>
      </header>

      {/* Main Studio Body */}
      <div className="flex min-h-0 flex-1">
        {/* Left Navigation Panel */}
        <aside className="flex w-60 shrink-0 flex-col justify-between border-r border-slate-800 bg-[#0f1623] p-3">
          <nav className="space-y-1.5">
            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Workspace Views
            </p>
            <NavButton
              active={activeTab === '3d'}
              onClick={() => setActiveTab('3d')}
              icon={<Box className="h-4 w-4" />}
              label="3D Board Studio"
              subtitle="Orbit, hover pins, wire parts"
            />
            <NavButton
              active={activeTab === 'code'}
              onClick={() => setActiveTab('code')}
              icon={<Code2 className="h-4 w-4" />}
              label="Python Code & Flash"
              subtitle="MicroPython + WebSerial"
            />
            <NavButton
              active={activeTab === 'inventory'}
              onClick={() => setActiveTab('inventory')}
              icon={<Package className="h-4 w-4" />}
              label="Stock & BOM Cost"
              subtitle="Alternatives & total price"
            />
          </nav>

          {/* Estimated Board Cost Card */}
          <div className="space-y-2 rounded-xl border border-slate-800 bg-[#161f30] p-3">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Est. Board Cost</span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-cyan-300">
                {attachedItems.length} parts
              </span>
            </div>
            <div className="text-2xl font-bold tracking-tight text-white">
              ${totalCostUsd.toFixed(2)}
            </div>
            <p className="text-[11px] text-slate-400">
              Base ESP32 (${BASE_BOARD_COST_USD.toFixed(2)}) + attached modules
            </p>
          </div>
        </aside>

        {/* Active Main Content Area */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeTab === '3d' && (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* 3D Viewport Skeleton */}
              <div className="studio-grid-bg relative flex min-h-0 flex-1 flex-col items-center justify-center p-6">
                <div className="max-w-lg rounded-2xl border border-slate-700/80 bg-[#0f1623]/90 p-6 text-center shadow-2xl backdrop-blur">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/30">
                    <Box className="h-6 w-6" />
                  </div>
                  <h2 className="text-base font-semibold text-white">
                    3D ESP32 DevKit V1 Viewport (Skeleton)
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Phase 2–3 mounts the interactive React Three Fiber 3D PCB here: orbit/zoom,
                    hover pins &amp; chips for live parameters, and run the live{' '}
                    <span className="text-cyan-300">Chrome Dino</span> 3D OLED simulation with
                    synchronized Ring Bell audio &amp; Light Bulb glow.
                  </p>

                  {dinoDemoPlaying && (
                    <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                      Dino Demo Active (Skeleton Mode) — OLED jumping · Ring Bell chirping · Light
                      Bulb glowing
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                    {attachedItems.map((item) => (
                      <span
                        key={item.id}
                        className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] text-cyan-200"
                      >
                        {item.shortName} · {item.defaultPin}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom Horizontal Component Gallery */}
              <section className="shrink-0 border-t border-slate-800 bg-[#0f1623] px-4 py-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    Supported Components Gallery (Click to attach/detach in skeleton)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Drag-and-drop pin snapping added in Phase 2
                  </span>
                </div>
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {GALLERY_COMPONENTS.map((comp) => {
                    const isAttached = attachedIds.includes(comp.id);
                    return (
                      <button
                        key={comp.id}
                        type="button"
                        onClick={() => toggleAttach(comp.id)}
                        className={`flex w-44 shrink-0 flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                          isAttached
                            ? 'border-cyan-500/60 bg-cyan-500/10'
                            : 'border-slate-800 bg-[#161f30] hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-xs font-semibold text-white">{comp.shortName}</span>
                          {isAttached ? (
                            <Check className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                          ) : (
                            <Plus className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[10px] text-slate-400">
                          {comp.simEffect}
                        </p>
                        <div className="mt-2 flex items-center justify-between text-[10px]">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-300">
                            {comp.protocol}
                          </span>
                          <span className="font-semibold text-slate-200">
                            ${comp.unitPriceUsd.toFixed(2)}
                          </span>
                        </div>
                        <StockBadge status={comp.stockStatus} count={comp.stockCount} />
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {activeTab === 'code' && (
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-3">
              <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-[#0f1623] lg:col-span-2">
                <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
                  <span className="font-mono text-xs text-cyan-300">main.py (MicroPython)</span>
                  <button
                    type="button"
                    className="rounded-lg bg-cyan-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                  >
                    Flash to ESP32 (Phase 4)
                  </button>
                </div>
                <pre className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200">
                  {samplePythonCode}
                </pre>
              </div>

              <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-[#0f1623]">
                <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-2.5">
                  <Terminal className="h-4 w-4 text-emerald-400" />
                  <span className="text-xs font-semibold text-slate-200">
                    WebSerial Console &amp; Gemini 4 Debug
                  </span>
                </div>
                <div className="flex-1 space-y-2 p-4 font-mono text-[11px] text-slate-400">
                  <p>[info] Cloud Run HTTPS enables browser WebSerial API.</p>
                  <p>[info] Click &quot;Connect ESP32&quot; to attach at 115200 baud.</p>
                  <p className="text-cyan-400">
                    [gemini-4] Ready to diagnose MicroPython tracebacks → /api/gemini/debug-serial
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'inventory' && (
            <div className="flex-1 overflow-auto p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Bill of Materials, Stock &amp; Gemini 4 Alternatives
                  </h2>
                  <p className="text-xs text-slate-400">
                    Real-time board cost estimation and out-of-stock substitution preview.
                  </p>
                </div>
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2 text-right">
                  <div className="text-[10px] uppercase tracking-wider text-cyan-300">
                    Estimated Total
                  </div>
                  <div className="text-lg font-bold text-white">${totalCostUsd.toFixed(2)}</div>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0f1623]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-[#161f30] text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Component</th>
                      <th className="px-4 py-3">Pin / Bus</th>
                      <th className="px-4 py-3">Stock</th>
                      <th className="px-4 py-3">Unit Price</th>
                      <th className="px-4 py-3">Gemini 4 Alternative</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    <tr>
                      <td className="px-4 py-3 font-medium text-white">
                        ESP32 DevKit V1 (Base PCB + Harness)
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-400">30-Pin MCU</td>
                      <td className="px-4 py-3">
                        <span className="text-emerald-400">In Stock</span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-white">
                        ${BASE_BOARD_COST_USD.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-slate-500">Base Board</td>
                    </tr>
                    {GALLERY_COMPONENTS.map((comp) => (
                      <tr
                        key={comp.id}
                        className={attachedIds.includes(comp.id) ? 'bg-cyan-500/5' : ''}
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-white">
                            {comp.name}{' '}
                            {attachedIds.includes(comp.id) && (
                              <span className="ml-1.5 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] text-cyan-300">
                                On Board
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500">{comp.sku}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-300">{comp.defaultPin}</td>
                        <td className="px-4 py-3">
                          <StockBadge status={comp.stockStatus} count={comp.stockCount} />
                        </td>
                        <td className="px-4 py-3 font-semibold text-white">
                          ${comp.unitPriceUsd.toFixed(2)}
                        </td>
                        <td className="px-4 py-3">
                          {comp.stockStatus === 'out_of_stock' && comp.alternative ? (
                            <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                              <div>
                                <div className="font-semibold">
                                  {comp.alternative.name} (${comp.alternative.unitPriceUsd.toFixed(2)}
                                  )
                                </div>
                                <div className="text-[10px] text-amber-200/80">
                                  {comp.alternative.note}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function NavButton({
  active,
  onClick,
  icon,
  label,
  subtitle,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  subtitle: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
        active
          ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40'
          : 'text-slate-300 hover:bg-slate-800/70'
      }`}
    >
      <div className="shrink-0">{icon}</div>
      <div className="min-w-0">
        <div className="truncate text-xs font-semibold">{label}</div>
        <div className="truncate text-[10px] text-slate-400">{subtitle}</div>
      </div>
    </button>
  );
}

function StockBadge({ status, count }: { status: ComponentItem['stockStatus']; count: number }) {
  if (status === 'out_of_stock') {
    return (
      <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-rose-400">
        <AlertTriangle className="h-3 w-3" />
        Out of Stock (0)
      </span>
    );
  }
  if (status === 'low_stock') {
    return (
      <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-amber-400">
        Low Stock ({count})
      </span>
    );
  }
  return (
    <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400">
      In Stock ({count})
    </span>
  );
}
