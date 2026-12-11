import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  FolderOpen,
  Layers,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  AssetClass,
  ChartDrawing,
  ChartInterval,
  HorizontalPriceLevel,
  SavedChartLayout,
} from '../types/market';
import { getTimezoneOption } from '../utils/chartSettings';
import { getDrawingTypeLabel } from '../utils/drawingGeometry';
import { formatMarketPrice, getPipConfig } from '../utils/indicators';

interface SavedLayoutsDrawerProps {
  isOpen: boolean;
  activeLayoutId: string | null;
  hasUnsavedChanges: boolean;
  activeSymbol: string;
  displaySymbol: string;
  assetClass: AssetClass;
  interval: ChartInterval;
  drawings: ChartDrawing[];
  priceLevels: HorizontalPriceLevel[];
  selectedDrawingId: string | null;
  layouts: SavedChartLayout[];
  timezone: string;
  isLightTheme?: boolean;
  onClose: () => void;
  onSaveLayout: (name: string) => void;
  onLoadLayout: (layout: SavedChartLayout) => void;
  onUpdateLayout: (layoutId: string) => void;
  onDeleteLayout: (layoutId: string) => void;
  onDetachActiveLayout?: () => void;
  onSelectAndFocusDrawing: (drawing: ChartDrawing) => void;
  onDeleteDrawing: (drawingId: string) => void;
  onRemovePriceLevel?: (id: string) => void;
  onClearPriceLevels?: () => void;
}

function describeDrawingSummary(
  d: ChartDrawing,
  assetClass: AssetClass,
  symbol: string,
  dtFmt: Intl.DateTimeFormat,
  tzShort: string
): string {
  if (d.type === 'measure' && d.points.length >= 2) {
    const pA = d.points[0];
    const pB = d.points[1];
    const diff = pB.price - pA.price;
    const pipCfg = getPipConfig(assetClass, symbol, pA.price);
    const pips = diff / pipCfg.pipSize;
    const sign = pips >= 0 ? '+' : '-';
    return `${sign}${Math.abs(pips).toFixed(pipCfg.decimals)} ${pipCfg.unit} (${sign}${formatMarketPrice(
      Math.abs(diff),
      assetClass,
      symbol
    )})`;
  }
  if (d.type === 'text' && d.text) {
    return `"${d.text}"`;
  }
  if ((d.type === 'hline' || d.type === 'hsegment' || d.type === 'brush') && d.points[0]) {
    return `@ ${formatMarketPrice(d.points[0].price, assetClass, symbol)}`;
  }
  if (d.type === 'vline' && d.points[0]) {
    return `${dtFmt.format(new Date(d.points[0].time * 1000))} ${tzShort}`;
  }
  if (d.type === 'elliott' && d.points.length >= 2) {
    return `(0)→(${d.points.length - 1}) · ${formatMarketPrice(
      d.points[0].price,
      assetClass,
      symbol
    )} → ${formatMarketPrice(d.points[d.points.length - 1].price, assetClass, symbol)}`;
  }
  if (d.type === 'polyline' && d.points.length >= 2) {
    return `${d.points.length} pts · ${formatMarketPrice(
      d.points[0].price,
      assetClass,
      symbol
    )} → ${formatMarketPrice(d.points[d.points.length - 1].price, assetClass, symbol)}`;
  }
  if (d.points.length >= 2) {
    return `${formatMarketPrice(d.points[0].price, assetClass, symbol)} → ${formatMarketPrice(
      d.points[1].price,
      assetClass,
      symbol
    )}`;
  }
  return '';
}

export const SavedLayoutsDrawer: React.FC<SavedLayoutsDrawerProps> = ({
  isOpen,
  activeLayoutId,
  hasUnsavedChanges,
  activeSymbol,
  displaySymbol,
  assetClass,
  interval,
  drawings,
  priceLevels,
  selectedDrawingId,
  layouts,
  timezone,
  isLightTheme = false,
  onClose,
  onSaveLayout,
  onLoadLayout,
  onUpdateLayout,
  onDeleteLayout,
  onDetachActiveLayout,
  onSelectAndFocusDrawing,
  onDeleteDrawing,
  onRemovePriceLevel,
  onClearPriceLevels,
}) => {
  const [layoutName, setLayoutName] = useState('');
  const [justSavedNotice, setJustSavedNotice] = useState(false);
  const [justUpdatedId, setJustUpdatedId] = useState<string | null>(null);

  const tzOpt = useMemo(() => getTimezoneOption(timezone), [timezone]);
  const dtFmt = useMemo(
    () =>
      new Intl.DateTimeFormat('en-IN', {
        timeZone: tzOpt.id,
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    [tzOpt.id]
  );

  if (!isOpen) return null;

  const activeLayout = activeLayoutId
    ? layouts.find((l) => l.id === activeLayoutId) ?? null
    : null;
  const sortedDrawings = [...drawings].reverse();

  const handleSubmitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = layoutName.trim() || `${displaySymbol} · ${interval} Setup`;
    onSaveLayout(finalName);
    setLayoutName('');
    setJustSavedNotice(true);
    window.setTimeout(() => setJustSavedNotice(false), 1800);
  };

  const handleUpdateCurrent = (layoutId: string) => {
    onUpdateLayout(layoutId);
    setJustUpdatedId(layoutId);
    window.setTimeout(() => {
      setJustUpdatedId((prev) => (prev === layoutId ? null : prev));
    }, 1800);
  };

  return (
    <aside
      aria-label="Saved layouts and chart drawings"
      className={`absolute top-0 right-0 bottom-0 z-30 flex w-80 max-w-full flex-col overflow-x-hidden border-l shadow-2xl backdrop-blur-sm sm:w-96 ${
        isLightTheme
          ? 'border-slate-200 bg-white/98 text-slate-900'
          : 'border-[#2A2E39] bg-[#131722]/98 text-slate-100'
      }`}
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b px-4 py-3 ${
          isLightTheme ? 'border-slate-200' : 'border-[#2A2E39]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Layers className="h-4 w-4 shrink-0 text-teal-500" />
          <span className="truncate font-display text-xs font-semibold tracking-wide">
            {activeLayout ? activeLayout.name : 'Saved Layouts & Drawings'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close layouts drawer"
          className={`shrink-0 rounded p-1 transition-colors ${
            isLightTheme
              ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              : 'text-slate-400 hover:bg-[#1E222D] hover:text-white'
          }`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Active Loaded Layout Quick-Save Banner */}
      {activeLayout && (
        <div
          className={`border-b px-4 py-3 ${
            isLightTheme
              ? 'border-slate-200 bg-teal-50/70'
              : 'border-[#2A2E39] bg-teal-500/8'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="font-semibold text-teal-500">Open Layout</span>
                <span className="text-slate-500">·</span>
                <span
                  className={
                    hasUnsavedChanges
                      ? 'font-medium text-amber-400'
                      : isLightTheme
                      ? 'text-slate-500'
                      : 'text-slate-400'
                  }
                >
                  {hasUnsavedChanges ? 'Unsaved changes' : 'All changes saved'}
                </span>
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold">{activeLayout.name}</div>
            </div>
            {onDetachActiveLayout && (
              <button
                type="button"
                onClick={onDetachActiveLayout}
                title="Close active layout selection"
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                  isLightTheme
                    ? 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-800'
                    : 'text-slate-400 hover:bg-[#1E222D] hover:text-slate-200'
                }`}
              >
                Close
              </button>
            )}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleUpdateCurrent(activeLayout.id)}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                justUpdatedId === activeLayout.id
                  ? 'bg-emerald-600 text-white'
                  : hasUnsavedChanges
                  ? 'bg-teal-600 text-white hover:bg-teal-500'
                  : isLightTheme
                  ? 'border border-teal-600/40 bg-white text-teal-700 hover:bg-teal-50'
                  : 'border border-teal-500/40 bg-[#0F131A] text-teal-300 hover:bg-teal-500/15'
              }`}
            >
              {justUpdatedId === activeLayout.id ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Saved to {activeLayout.name}
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  Save Changes
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Save as New Layout Form */}
      <form
        onSubmit={handleSubmitNew}
        className={`border-b p-4 ${
          isLightTheme
            ? 'border-slate-200 bg-slate-50'
            : 'border-[#2A2E39] bg-[#0F131A]'
        }`}
      >
        <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
          <span className={`font-medium ${isLightTheme ? 'text-slate-700' : 'text-slate-300'}`}>
            {activeLayout ? 'Save as New Layout' : 'Save Current Setup'}
          </span>
          <span
            className={`truncate font-mono tabular-nums ${
              isLightTheme ? 'text-slate-500' : 'text-slate-400'
            }`}
          >
            {displaySymbol} · {interval} · {drawings.length} drw
            {priceLevels.length > 0 ? ` · ${priceLevels.length} lvl` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={layoutName}
            onChange={(e) => setLayoutName(e.target.value)}
            placeholder={`${displaySymbol} · ${interval} Setup`}
            className={`min-w-0 flex-1 rounded-md border px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none ${
              isLightTheme
                ? 'border-slate-200 bg-white text-slate-900 placeholder-slate-400'
                : 'border-[#2A2E39] bg-[#0B0E14] text-white placeholder-slate-500'
            }`}
          />
          <button
            type="submit"
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeLayout
                ? isLightTheme
                  ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  : 'border border-[#2A2E39] bg-[#131722] text-slate-200 hover:border-slate-500 hover:text-white'
                : 'bg-teal-600 text-white hover:bg-teal-500'
            }`}
          >
            {justSavedNotice ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Saved
              </>
            ) : activeLayout ? (
              <>
                <Plus className="h-3.5 w-3.5" />
                Save New
              </>
            ) : (
              <>
                <Bookmark className="h-3.5 w-3.5" />
                Save
              </>
            )}
          </button>
        </div>
      </form>

      <div
        className={`flex-1 divide-y overflow-x-hidden overflow-y-auto ${
          isLightTheme ? 'divide-slate-200' : 'divide-[#2A2E39]'
        }`}
      >
        {/* Section 1: Saved Layouts */}
        <section className="p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h3
              className={`font-display text-[11px] font-semibold uppercase tracking-wider ${
                isLightTheme ? 'text-slate-500' : 'text-slate-400'
              }`}
            >
              Saved Layouts ({layouts.length})
            </h3>
          </div>

          {layouts.length === 0 ? (
            <div
              className={`rounded-md border border-dashed px-3 py-4 text-center text-xs ${
                isLightTheme
                  ? 'border-slate-200 bg-slate-50 text-slate-500'
                  : 'border-[#2A2E39] bg-[#0B0E14]/60 text-slate-500'
              }`}
            >
              No saved layouts yet. Save your current chart lines, colors, and levels above to restore them anytime.
            </div>
          ) : (
            <div className="space-y-2">
              {layouts.map((layout) => {
                const isActive = layout.id === activeLayoutId;
                const isSameSymbol =
                  layout.symbol.toUpperCase() === activeSymbol.toUpperCase() &&
                  layout.interval === interval;
                return (
                  <div
                    key={layout.id}
                    className={`rounded-md border p-2.5 transition-colors ${
                      isActive
                        ? isLightTheme
                          ? 'border-teal-500 bg-teal-50/70'
                          : 'border-teal-500/70 bg-[#182232]'
                        : isSameSymbol
                        ? isLightTheme
                          ? 'border-teal-500/40 bg-teal-50/30'
                          : 'border-teal-500/30 bg-[#151A25]'
                        : isLightTheme
                        ? 'border-slate-200 bg-white hover:border-slate-300'
                        : 'border-[#2A2E39] bg-[#0F131A] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold">{layout.name}</span>
                          {isActive && (
                            <span className="shrink-0 font-mono text-[10px] font-semibold text-teal-500">
                              Active
                            </span>
                          )}
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                            isLightTheme ? 'text-slate-500' : 'text-slate-400'
                          }`}
                        >
                          {layout.displaySymbol} · {layout.interval} · {layout.drawings.length} drw
                          {layout.priceLevels.length > 0
                            ? ` · ${layout.priceLevels.length} lvl`
                            : ''}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                          Saved {dtFmt.format(new Date(layout.savedAt))} {tzOpt.shortLabel}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {isActive ? (
                          <button
                            type="button"
                            onClick={() => handleUpdateCurrent(layout.id)}
                            title="Save changes to this layout"
                            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                              justUpdatedId === layout.id
                                ? 'border-emerald-500 bg-emerald-600 text-white'
                                : isLightTheme
                                ? 'border-teal-600/50 bg-teal-600 text-white hover:bg-teal-500'
                                : 'border-teal-500/60 bg-teal-600 text-white hover:bg-teal-500'
                            }`}
                          >
                            {justUpdatedId === layout.id ? (
                              <>
                                <Check className="h-3 w-3" />
                                Saved
                              </>
                            ) : (
                              <>
                                <Save className="h-3 w-3" />
                                Save
                              </>
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onLoadLayout(layout)}
                            title="Load this saved layout & restore drawings"
                            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                              isLightTheme
                                ? 'border-teal-500/60 bg-teal-50 text-teal-700 hover:bg-teal-100'
                                : 'border-teal-500/50 bg-teal-500/15 text-teal-300 hover:bg-teal-500/25 hover:text-white'
                            }`}
                          >
                            <FolderOpen className="h-3 w-3" />
                            Load
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteLayout(layout.id)}
                          title="Delete saved layout"
                          aria-label={`Delete ${layout.name}`}
                          className={`rounded border p-1 transition-colors hover:border-red-500/50 hover:text-red-500 ${
                            isLightTheme
                              ? 'border-slate-200 text-slate-400'
                              : 'border-[#2A2E39] text-slate-500'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Active / Previous Drawings on Current Symbol */}
        <section className="p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h3
              className={`font-display text-[11px] font-semibold uppercase tracking-wider ${
                isLightTheme ? 'text-slate-500' : 'text-slate-400'
              }`}
            >
              {displaySymbol} Drawings ({drawings.length})
            </h3>
          </div>

          {sortedDrawings.length === 0 ? (
            <div
              className={`rounded-md border border-dashed px-3 py-4 text-center text-xs ${
                isLightTheme
                  ? 'border-slate-200 bg-slate-50 text-slate-500'
                  : 'border-[#2A2E39] bg-[#0B0E14]/60 text-slate-500'
              }`}
            >
              No drawings on {displaySymbol} yet. Pick a tool on the left toolbar to draw lines, waves, or measure pips.
            </div>
          ) : (
            <div className="space-y-1.5">
              {sortedDrawings.map((d) => {
                const isSelected = d.id === selectedDrawingId;
                const summary = describeDrawingSummary(
                  d,
                  assetClass,
                  activeSymbol,
                  dtFmt,
                  tzOpt.shortLabel
                );
                const anchorTime = d.points[0]?.time;
                const dotColor =
                  isLightTheme && d.color.toUpperCase() === '#E2E8F0' ? '#0F172A' : d.color;
                return (
                  <div
                    key={d.id}
                    className={`group flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 transition-colors ${
                      isSelected
                        ? isLightTheme
                          ? 'border-teal-500 bg-teal-50/70'
                          : 'border-teal-500/60 bg-[#1B2230]'
                        : isLightTheme
                        ? 'border-slate-200 bg-white hover:border-slate-300'
                        : 'border-[#2A2E39] bg-[#0F131A] hover:border-slate-600'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectAndFocusDrawing(d)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                      title="Click to select & locate on chart"
                    >
                      <span
                        className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: dotColor }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium">
                            {getDrawingTypeLabel(d.type)}
                          </span>
                          {anchorTime && (
                            <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                              {dtFmt.format(new Date(anchorTime * 1000))}
                            </span>
                          )}
                        </div>
                        {summary && (
                          <div
                            className={`mt-0.5 truncate font-mono text-[11px] tabular-nums ${
                              isLightTheme ? 'text-slate-500' : 'text-slate-400'
                            }`}
                          >
                            {summary}
                          </div>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteDrawing(d.id)}
                      aria-label="Delete drawing"
                      className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-red-500/15 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {priceLevels.length > 0 && (
            <div
              className={`mt-4 border-t pt-3 ${
                isLightTheme ? 'border-slate-200' : 'border-[#2A2E39]'
              }`}
            >
              <div className="mb-2 flex items-center justify-between">
                <h4
                  className={`font-display text-[11px] font-semibold uppercase tracking-wider ${
                    isLightTheme ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  Pinned Levels ({priceLevels.length})
                </h4>
                {priceLevels.length > 1 && onClearPriceLevels && (
                  <button
                    type="button"
                    onClick={onClearPriceLevels}
                    className="text-[11px] font-medium text-slate-400 transition-colors hover:text-red-500"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                {priceLevels.map((lvl) => (
                  <div
                    key={lvl.id}
                    className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 font-mono text-xs tabular-nums ${
                      isLightTheme
                        ? 'border-slate-200 bg-white'
                        : 'border-[#2A2E39] bg-[#0F131A]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: lvl.color }}
                      />
                      <span className="text-[11px] font-medium text-amber-500">
                        {lvl.label}
                      </span>
                      <span className="truncate">
                        {formatMarketPrice(lvl.price, assetClass, activeSymbol)}
                      </span>
                    </div>
                    {onRemovePriceLevel && (
                      <button
                        type="button"
                        onClick={() => onRemovePriceLevel(lvl.id)}
                        aria-label={`Remove ${lvl.label}`}
                        title="Remove pinned level"
                        className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-red-500/15 hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
