import { useState } from 'react';
import { ArrowLeftRight, ExternalLink, Globe, Package, RotateCcw, Sparkles } from 'lucide-react';
import {
  GALLERY_COMPONENTS,
  getEcommerceLinks,
  type ActiveComponentView,
  type ComponentAlternative,
  type ComponentItem,
} from '../data/catalog';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';
import type { PowerBudgetReport } from '../engine/powerBudget';
import { GroundingCitations, type GroundingResult } from './GroundingCitations';

export interface GeminiAlternativeAdvice {
  componentId: string;
  mode?: string;
  model?: string;
  recommendedName: string;
  sku: string;
  unitPriceUsd: number;
  priceDeltaUsd: number;
  stockCount: number;
  compatiblePin: string;
  driverChangeSummary: string;
  rationale: string;
  grounding?: GroundingResult | null;
  groundingLoading?: boolean;
}

interface InventoryBomViewProps {
  boardId: BoardId;
  attachedIds: string[];
  attachedViews: ActiveComponentView[];
  resolvedAll: ActiveComponentView[];
  swappedMap: Record<string, ComponentAlternative>;
  totalCostUsd: number;
  powerBudget: PowerBudgetReport;
  adviceMap: Record<string, GeminiAlternativeAdvice>;
  bomGroundingMap: Record<string, { loading: boolean; result: GroundingResult | null }>;
  loadingAdviceId: string | null;
  onRequestGeminiAlternative: (item: ComponentItem) => void;
  onVerifyBomWithSearch: (item: ComponentItem) => void;
  onApplySwap: (baseId: string) => void;
  onRevertSwap: (baseId: string) => void;
  onToggleAttach: (baseId: string) => void;
  onExportBuildPack: () => void;
}

export function InventoryBomView({
  boardId,
  attachedIds,
  attachedViews,
  resolvedAll,
  swappedMap,
  totalCostUsd,
  powerBudget,
  adviceMap,
  bomGroundingMap,
  loadingAdviceId,
  onRequestGeminiAlternative,
  onVerifyBomWithSearch,
  onApplySwap,
  onRevertSwap,
  onToggleAttach,
  onExportBuildPack,
}: InventoryBomViewProps) {
  const [filterAttachedOnly, setFilterAttachedOnly] = useState(false);
  const boardProfile = getBoardProfile(boardId);

  const wiredByBase = new Map<string, ActiveComponentView[]>();
  for (const view of attachedViews) {
    const list = wiredByBase.get(view.baseId) ?? [];
    list.push(view);
    wiredByBase.set(view.baseId, list);
  }

  const rows = GALLERY_COMPONENTS.map((baseItem, idx) => {
    const wiredInstances = wiredByBase.get(baseItem.id) ?? [];
    return {
      baseItem,
      activeView: resolvedAll[idx],
      wiredInstances,
      wiredQty: wiredInstances.length,
      isAttached: attachedIds.includes(baseItem.id) || wiredInstances.length > 0,
      isSwapped: Boolean(swappedMap[baseItem.id]),
    };
  }).filter((row) => (!filterAttachedOnly ? true : row.isAttached));

  const totalWiredPartsCount = attachedViews.length;
  const boardLinks = getEcommerceLinks(boardProfile.id, boardProfile.name);

  return (
    <div className="flex-1 overflow-auto bg-bench-canvas px-4 py-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        {/* Direct Heading + Controls (no eyebrow kickers, no nested boxes) */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-bench-hairline pb-5">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-bench-ink">
              Bill of materials and sourcing
            </h2>
            <p className="mt-1 max-w-[65ch] text-sm text-bench-muted">
              Compare drop-in module alternatives, check live power draw, and open Amazon or Taobao
              purchase links synced to your {boardProfile.name} layout.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            {/* Connected segmented filter */}
            <div
              role="group"
              aria-label="Filter bill of materials"
              className="flex rounded-lg border border-bench-hairline bg-bench-surface p-0.5 text-[13px]"
            >
              <button
                type="button"
                onClick={() => setFilterAttachedOnly(false)}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors duration-200 ease-studio ${
                  !filterAttachedOnly ? 'bg-bench-elevated text-bench-ink' : 'text-bench-muted'
                }`}
              >
                All 10 parts
              </button>
              <button
                type="button"
                onClick={() => setFilterAttachedOnly(true)}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors duration-200 ease-studio ${
                  filterAttachedOnly ? 'bg-bench-elevated text-bench-ink' : 'text-bench-muted'
                }`}
              >
                Wired only
              </button>
            </div>

            <div className="text-right">
              <div className="text-[13px] text-bench-muted">Power budget</div>
              <div
                className={`tabular-nums text-lg font-bold ${
                  powerBudget.status === 'overload'
                    ? 'text-rose-400'
                    : powerBudget.status === 'caution'
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                }`}
              >
                {Math.round(powerBudget.totalUsbMa)} / {powerBudget.usbTotalLimitMa} mA
              </div>
            </div>

            <div className="text-right">
              <div className="text-[13px] text-bench-muted">Estimated board cost</div>
              <div className="tabular-nums text-lg font-bold text-bench-gold">
                ${totalCostUsd.toFixed(2)}
              </div>
            </div>

            <button
              type="button"
              onClick={onExportBuildPack}
              title="Download ZIP with firmware, BOM.csv, WIRING_GUIDE.md, and project.json"
              className="inline-flex items-center gap-1.5 rounded-lg bg-bench-gold px-3.5 py-2 text-[13px] font-semibold text-[#111613] transition-colors duration-200 ease-studio hover:bg-bench-goldHover"
            >
              <Package className="h-4 w-4" />
              Export build pack
            </button>
          </div>
        </div>

        {powerBudget.warnings.length > 0 && (
          <div className="mb-5 space-y-1.5">
            {powerBudget.warnings.map((w, idx) => (
              <p
                key={idx}
                className={`border-l-2 pl-3 text-sm ${
                  powerBudget.status === 'overload'
                    ? 'border-rose-400 text-rose-200'
                    : 'border-amber-400 text-amber-200'
                }`}
              >
                {w}
              </p>
            ))}
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-bench-hairline bg-bench-surface">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-bench-hairline bg-bench-elevated text-[13px] font-medium text-bench-muted">
              <tr>
                <th className="px-4 py-3">Component</th>
                <th className="px-4 py-3">Pin and rail</th>
                <th className="px-4 py-3">Buy online</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Unit price</th>
                <th className="px-4 py-3 text-right">Line total</th>
                <th className="px-4 py-3">Gemini drop-in alternative</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-bench-hairline">
              <tr className="bg-bench-elevated/35">
                <td className="px-4 py-3.5 font-medium text-bench-ink">
                  {boardProfile.name} (Base PCB and harness)
                </td>
                <td className="px-4 py-3.5 font-mono text-[13px] text-bench-muted">
                  {boardProfile.pinCountLabel} · {boardProfile.logicVoltage}
                </td>
                <td className="px-4 py-3.5 text-[13px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <a
                      href={boardLinks.amazonUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-bench-gold transition-colors duration-200 ease-studio hover:text-bench-goldHover"
                    >
                      Amazon
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={boardLinks.taobaoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-bench-ink transition-colors duration-200 ease-studio hover:text-bench-gold"
                    >
                      Taobao
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </td>
                <td className="tabular-nums px-4 py-3.5 text-right text-[13px] font-medium text-bench-ink">
                  1
                </td>
                <td className="tabular-nums px-4 py-3.5 text-right font-semibold text-bench-ink">
                  ${boardProfile.baseCostUsd.toFixed(2)}
                </td>
                <td className="tabular-nums px-4 py-3.5 text-right font-semibold text-bench-gold">
                  ${boardProfile.baseCostUsd.toFixed(2)}
                </td>
                <td className="px-4 py-3.5 text-[13px] text-bench-muted">Base board</td>
              </tr>

              {rows.map(({ baseItem, activeView, wiredInstances, wiredQty, isAttached, isSwapped }) => {
                const advice = adviceMap[baseItem.id];
                const isBusy = loadingAdviceId === baseItem.id;
                const alt = baseItem.alternative;
                const lineTotalUsd = wiredQty * activeView.unitPriceUsd;
                const pinSummary =
                  wiredInstances.length > 1
                    ? wiredInstances.map((inst) => inst.primaryPin).join(', ')
                    : `${activeView.primaryPin}${
                        activeView.secondaryPin ? ` / ${activeView.secondaryPin}` : ''
                      }`;

                return (
                  <tr
                    key={baseItem.id}
                    className={isAttached ? 'bg-bench-elevated/45' : undefined}
                  >
                    <td className="px-4 py-3.5 align-top">
                      <div className="font-medium text-bench-ink">
                        {activeView.name}
                        {wiredQty > 1 ? ` (×${wiredQty})` : ''}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[13px] text-bench-muted">
                        <span className="font-mono">{activeView.sku}</span>
                        {isAttached && <span className="text-bench-gold">Wired</span>}
                        {isSwapped && <span className="text-emerald-400">Swapped</span>}
                        <button
                          type="button"
                          onClick={() => onToggleAttach(baseItem.id)}
                          className="font-medium text-bench-ink underline-offset-2 hover:text-bench-gold hover:underline"
                        >
                          {attachedIds.includes(baseItem.id) ? 'Remove' : 'Add to board'}
                        </button>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="font-mono text-[13px] text-bench-ink">{pinSummary}</div>
                      <div className="mt-0.5 text-[13px] text-bench-muted">
                        {activeView.protocol} · {activeView.powerRail}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top text-[13px]">
                      {(() => {
                        const links = getEcommerceLinks(activeView.effectiveId, activeView.name);
                        return (
                          <div className="flex flex-wrap items-center gap-3">
                            <a
                              href={links.amazonUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-bench-gold transition-colors duration-200 ease-studio hover:text-bench-goldHover"
                            >
                              Amazon
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <a
                              href={links.taobaoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-bench-ink transition-colors duration-200 ease-studio hover:text-bench-gold"
                            >
                              Taobao
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        );
                      })()}
                    </td>

                    <td className="tabular-nums px-4 py-3.5 text-right align-top text-[13px] font-medium text-bench-ink">
                      {wiredQty > 0 ? wiredQty : <span className="text-bench-muted">0</span>}
                    </td>

                    <td className="tabular-nums px-4 py-3.5 text-right align-top font-semibold text-bench-ink">
                      ${activeView.unitPriceUsd.toFixed(2)}
                      {isSwapped && (
                        <div className="mt-0.5 text-[13px] font-normal text-emerald-400">
                          was ${baseItem.unitPriceUsd.toFixed(2)}
                        </div>
                      )}
                    </td>

                    <td className="tabular-nums px-4 py-3.5 text-right align-top font-semibold text-bench-gold">
                      {wiredQty > 0 ? (
                        `$${lineTotalUsd.toFixed(2)}`
                      ) : (
                        <span className="font-normal text-bench-muted">$0.00</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top text-[13px]">
                      {isSwapped ? (
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-medium text-emerald-400">Drop-in active</div>
                            <p className="mt-0.5 text-bench-muted">
                              3D geometry and {boardProfile.firmwareLabel} driver synced.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRevertSwap(baseItem.id)}
                            className="inline-flex shrink-0 items-center gap-1 font-medium text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-ink"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Revert
                          </button>
                        </div>
                      ) : alt ? (
                        <div>
                          <div className="font-medium text-bench-ink">
                            {advice ? advice.recommendedName : alt.name}{' '}
                            <span className="tabular-nums text-bench-gold">
                              (${(advice ? advice.unitPriceUsd : alt.unitPriceUsd).toFixed(2)})
                            </span>
                          </div>
                          <p className="mt-0.5 text-bench-muted">
                            {advice ? advice.rationale : alt.note}
                          </p>
                          {advice && (
                            <p className="mt-1 font-mono text-emerald-400">
                              {advice.driverChangeSummary}
                            </p>
                          )}

                          <div className="mt-2 flex flex-wrap items-center gap-4">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onRequestGeminiAlternative(baseItem)}
                              className="inline-flex items-center gap-1.5 font-medium text-bench-muted transition-colors duration-200 ease-studio hover:text-bench-gold disabled:opacity-45"
                            >
                              <Sparkles className="h-3.5 w-3.5 text-bench-gold" />
                              {isBusy ? 'Analyzing...' : 'Ask Gemini'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onVerifyBomWithSearch(baseItem)}
                              className="inline-flex items-center gap-1.5 font-medium text-sky-300 transition-colors duration-200 ease-studio hover:text-sky-200"
                              title="Run async non-blocking Google Search grounding for live market pricing and datasheet specs"
                            >
                              <Globe className="h-3.5 w-3.5 text-sky-400" />
                              {bomGroundingMap[baseItem.id]?.loading ? 'Searching...' : 'Verify price'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onApplySwap(baseItem.id)}
                              className="inline-flex items-center gap-1.5 font-semibold text-emerald-400 transition-colors duration-200 ease-studio hover:text-emerald-300"
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                              Swap part
                            </button>
                          </div>

                          <GroundingCitations
                            grounding={bomGroundingMap[baseItem.id]?.result ?? advice?.grounding}
                            loading={
                              bomGroundingMap[baseItem.id]?.loading || advice?.groundingLoading
                            }
                            compact
                          />
                        </div>
                      ) : (
                        <span className="text-bench-muted">None needed</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-bench-hairline bg-bench-elevated text-sm font-semibold">
              <tr>
                <td colSpan={3} className="px-4 py-3 text-bench-ink">
                  Total wired BOM (1 base board + {totalWiredPartsCount} wired part
                  {totalWiredPartsCount === 1 ? '' : 's'})
                </td>
                <td className="tabular-nums px-4 py-3 text-right text-bench-ink">
                  {1 + totalWiredPartsCount}
                </td>
                <td className="px-4 py-3 text-right text-[13px] font-normal text-bench-muted">
                  Sum
                </td>
                <td className="tabular-nums px-4 py-3 text-right text-base font-bold text-bench-gold">
                  ${totalCostUsd.toFixed(2)}
                </td>
                <td className="px-4 py-3 text-[13px] font-normal text-bench-muted">
                  Matches board cost header
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
