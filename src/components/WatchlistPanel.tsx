import React from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  HorizontalPriceLevel,
  MarketChartPayload,
  WatchlistQuote,
} from '../types/market';
import { formatMarketPrice, formatVolumeCompact } from '../utils/indicators';

interface WatchlistPanelProps {
  quotes: WatchlistQuote[];
  activeSymbol: string;
  activeChart: MarketChartPayload | null;
  priceLevels: HorizontalPriceLevel[];
  onSelectSymbol: (symbol: string) => void;
  onRemoveFromWatchlist: (symbol: string) => void;
  onOpenSearch: () => void;
  onRemovePriceLevel: (id: string) => void;
}

const Sparkline: React.FC<{ data: number[]; positive: boolean }> = ({ data, positive }) => {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const width = 52;
  const height = 20;

  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * width;
      const y = height - ((v - min) / range) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} className="shrink-0" aria-hidden="true">
      <polyline
        fill="none"
        stroke={positive ? '#26A69A' : '#EF5350'}
        strokeWidth="1.5"
        points={points}
      />
    </svg>
  );
};

export const WatchlistPanel: React.FC<WatchlistPanelProps> = ({
  quotes,
  activeSymbol,
  activeChart,
  priceLevels,
  onSelectSymbol,
  onRemoveFromWatchlist,
  onOpenSearch,
  onRemovePriceLevel,
}) => {
  const symbolLevels = priceLevels.filter(
    (l) => l.symbol.toUpperCase() === activeSymbol.toUpperCase()
  );

  return (
    <aside className="flex h-full w-full flex-col border-l border-[#2A2E39] bg-[#131722] lg:w-80">
      {/* Watchlist Header */}
      <div className="flex items-center justify-between border-b border-[#2A2E39] px-4 py-3">
        <span className="font-display text-xs font-semibold tracking-wide text-slate-200">
          Market Watchlist
        </span>
        <button
          type="button"
          onClick={onOpenSearch}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#2A2E39] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-500/60 hover:text-white"
        >
          <Plus className="h-3 w-3" />
          Add Symbol
        </button>
      </div>

      {/* Watchlist Rows */}
      <div className="flex-1 divide-y divide-[#1E222D] overflow-y-auto">
        {quotes.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500">
            Loading live market quotes...
          </div>
        ) : (
          quotes.map((q) => {
            const isPositive = q.change >= 0;
            const isActive = q.symbol.toUpperCase() === activeSymbol.toUpperCase();

            return (
              <div
                key={q.symbol}
                className={`group flex items-center justify-between gap-2 px-4 py-2.5 transition-colors ${
                  isActive ? 'bg-[#1E222D]' : 'hover:bg-[#191E29]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSymbol(q.symbol)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-white">
                        {q.displaySymbol}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-slate-500">
                      {q.exchange} · <span className="capitalize">{q.assetClass}</span>
                    </div>
                  </div>

                  <Sparkline data={q.sparkline} positive={isPositive} />

                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <div className="text-xs font-semibold text-slate-100">
                      {formatMarketPrice(q.price, q.assetClass, q.symbol)}
                    </div>
                    <div
                      className={`text-[11px] font-medium ${
                        isPositive ? 'text-[#26A69A]' : 'text-[#EF5350]'
                      }`}
                    >
                      {isPositive ? '+' : ''}
                      {q.changePercent.toFixed(2)}%
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onRemoveFromWatchlist(q.symbol)}
                  aria-label={`Remove ${q.displaySymbol} from watchlist`}
                  className="rounded p-1 text-slate-600 opacity-0 transition-opacity hover:text-red-400 group-hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Active Asset Details & Pinned Levels */}
      {activeChart && (
        <div className="border-t border-[#2A2E39] bg-[#0F131A] p-4">
          <div className="flex items-center justify-between">
            <span className="font-display text-xs font-semibold text-slate-200">
              {activeChart.displaySymbol} Snapshot
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              {activeChart.exchange} · {activeChart.currency}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Prev Close</span>
              <span className="font-mono tabular-nums text-slate-200">
                {formatMarketPrice(
                  activeChart.previousClose,
                  activeChart.assetClass,
                  activeChart.symbol
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Volume</span>
              <span className="font-mono tabular-nums text-slate-200">
                {formatVolumeCompact(activeChart.volume)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Day High</span>
              <span className="font-mono tabular-nums text-[#26A69A]">
                {formatMarketPrice(
                  activeChart.high24h,
                  activeChart.assetClass,
                  activeChart.symbol
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Day Low</span>
              <span className="font-mono tabular-nums text-[#EF5350]">
                {formatMarketPrice(
                  activeChart.low24h,
                  activeChart.assetClass,
                  activeChart.symbol
                )}
              </span>
            </div>
          </div>

          {symbolLevels.length > 0 && (
            <div className="mt-4 border-t border-[#1E222D] pt-3">
              <div className="mb-2 text-[11px] font-medium text-slate-400">
                Pinned Price Levels
              </div>
              <div className="space-y-1.5">
                {symbolLevels.map((lvl) => (
                  <div
                    key={lvl.id}
                    className="flex items-center justify-between text-xs font-mono tabular-nums"
                  >
                    <span className="text-amber-400">
                      {lvl.label} · {formatMarketPrice(lvl.price, activeChart.assetClass, activeChart.symbol)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemovePriceLevel(lvl.id)}
                      className="text-slate-500 hover:text-red-400"
                      aria-label={`Remove level ${lvl.price}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
