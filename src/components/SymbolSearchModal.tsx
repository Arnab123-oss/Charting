import React, { useEffect, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { AssetClass, SearchResultItem } from '../types/market';

interface SymbolSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  watchlistSymbols: string[];
  onSelectSymbol: (symbol: string) => void;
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
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-[#2A2E39] bg-[#131722] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[#2A2E39] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            id="symbol-search-title"
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any asset: XAUUSD, BTC, EURUSD, USDINR, WTI, AAPL, RELIANCE.NS..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-[#1E222D] hover:text-white"
            aria-label="Close symbol search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#2A2E39] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAssetFilter(tab.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  assetFilter === tab.id
                    ? 'bg-teal-600 text-white'
                    : 'text-slate-400 hover:bg-[#1E222D] hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-96 divide-y divide-[#1E222D] overflow-y-auto">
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
                  className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#1E222D]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSymbol(item.symbol);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center justify-between gap-4 text-left"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-sm font-semibold text-white">
                          {item.displaySymbol}
                        </span>
                        <span className="text-xs text-slate-500">·</span>
                        <span className="truncate text-xs text-slate-300">{item.name}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-[11px] text-slate-500">
                      <span className="capitalize">{item.assetClass}</span>
                      <span className="mx-1.5 text-slate-600">·</span>
                      <span>{item.exchange}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={inWatchlist}
                    onClick={() => onAddToWatchlist(item.symbol)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#2A2E39] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-500/60 hover:text-white disabled:opacity-40"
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
