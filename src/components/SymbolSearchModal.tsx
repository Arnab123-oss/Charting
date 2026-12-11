import React, { useEffect, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { AssetClass, SearchResultItem } from '../types/market';

interface SymbolSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  watchlistSymbols: string[];
  isLightTheme?: boolean;
  mode?: 'switch' | 'add-tab';
  onSelectSymbol: (symbol: string, displaySymbol?: string) => void;
  onAddToWatchlist: (symbol: string) => void;
}

const FILTER_TABS: { id: 'all' | AssetClass; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'commodity', label: 'Commodities' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'forex', label: 'Forex' },
  { id: 'stock', label: 'Stocks & Indices' },
];

export const SymbolSearchModal: React.FC<SymbolSearchModalProps> = ({
  isOpen,
  onClose,
  watchlistSymbols,
  isLightTheme = false,
  mode = 'switch',
  onSelectSymbol,
  onAddToWatchlist,
}) => {
  const [query, setQuery] = useState('');
  const [assetFilter, setAssetFilter] = useState<'all' | AssetClass>('all');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/market/search?q=${encodeURIComponent(query.trim())}`);
        if (!res.ok) throw new Error('Search failed');
        const data = (await res.json()) as { results?: SearchResultItem[] };
        if (!cancelled) {
          setResults(data.results ?? []);
        }
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, query]);

  if (!isOpen) return null;

  const filtered = results.filter((item) => {
    if (assetFilter === 'all') return true;
    if (assetFilter === 'stock') return item.assetClass === 'stock' || item.assetClass === 'index';
    return item.assetClass === assetFilter;
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-16 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="symbol-search-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full max-w-2xl overflow-hidden rounded-xl border shadow-2xl ${
          isLightTheme
            ? 'border-slate-200 bg-white text-slate-900'
            : 'border-[#2A2E39] bg-[#131722] text-slate-100'
        }`}
      >
        <div
          className={`flex items-center gap-3 border-b px-4 py-3 ${
            isLightTheme ? 'border-slate-200' : 'border-[#2A2E39]'
          }`}
        >
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            id="symbol-search-title"
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              mode === 'add-tab'
                ? 'Search asset to open in a new tab: XAUUSD, ETH, NVDA, USDJPY...'
                : 'Search any asset: XAUUSD, BTC, EURUSD, USDINR, WTI, AAPL, RELIANCE.NS...'
            }
            className={`flex-1 bg-transparent text-sm placeholder-slate-400 focus:outline-none ${
              isLightTheme ? 'text-slate-900' : 'text-slate-100'
            }`}
          />
          <button
            type="button"
            onClick={onClose}
            className={`rounded-md p-1.5 ${
              isLightTheme
                ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                : 'text-slate-400 hover:bg-[#1E222D] hover:text-white'
            }`}
            aria-label="Close symbol search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className={`border-b px-4 py-2.5 ${
            isLightTheme ? 'border-slate-200' : 'border-[#2A2E39]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAssetFilter(tab.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  assetFilter === tab.id
                    ? 'bg-teal-600 text-white'
                    : isLightTheme
                    ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    : 'text-slate-400 hover:bg-[#1E222D] hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div
          className={`max-h-96 divide-y overflow-y-auto ${
            isLightTheme ? 'divide-slate-100' : 'divide-[#1E222D]'
          }`}
        >
          {loading && filtered.length === 0 ? (
            <div className="px-5 py-8 text-center font-mono text-xs text-slate-500">
              Searching live markets...
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-slate-500">
              No matching symbols found. Try tickers like GC=F, EURUSD=X, BTC-USD, or NVDA.
            </div>
          ) : (
            filtered.map((item) => {
              const inWatchlist = watchlistSymbols.some(
                (s) => s.toUpperCase() === item.symbol.toUpperCase()
              );
              return (
                <div
                  key={item.symbol}
                  className={`flex items-center justify-between gap-3 px-4 py-2.5 ${
                    isLightTheme ? 'hover:bg-slate-50' : 'hover:bg-[#1E222D]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSymbol(item.symbol, item.displaySymbol);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center justify-between gap-4 text-left"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`font-mono text-sm font-semibold ${
                            isLightTheme ? 'text-slate-900' : 'text-white'
                          }`}
                        >
                          {item.displaySymbol}
                        </span>
                        <span className="text-xs text-slate-400">·</span>
                        <span
                          className={`truncate text-xs ${
                            isLightTheme ? 'text-slate-600' : 'text-slate-300'
                          }`}
                        >
                          {item.name}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-[11px] text-slate-500">
                      <span className="capitalize">{item.assetClass}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span>{item.exchange}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={inWatchlist}
                    onClick={() => onAddToWatchlist(item.symbol)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium disabled:opacity-40 ${
                      isLightTheme
                        ? 'border-slate-200 text-slate-700 hover:border-teal-500 hover:text-slate-900'
                        : 'border-[#2A2E39] text-slate-300 hover:border-teal-500/60 hover:text-white'
                    }`}
                    title={inWatchlist ? 'Already in watchlist' : 'Add to watchlist'}
                  >
                    <Plus className="h-3 w-3" />
                    {inWatchlist ? 'Added' : 'Watch'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
