import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  CandlestickChart,
  LineChart,
  PanelRight,
  RefreshCw,
  Search,
  TrendingUp,
} from 'lucide-react';
import { DrawingToolbar } from './components/DrawingToolbar';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { TradingChart } from './components/TradingChart';
import { WatchlistPanel } from './components/WatchlistPanel';
import {
  ChartDrawing,
  ChartInterval,
  ChartStyle,
  DrawingToolId,
  HorizontalPriceLevel,
  IndicatorId,
  LiveTickEvent,
  MarketChartPayload,
  MarketHistoryPayload,
  OhlcvCandle,
  WatchlistQuote,
} from './types/market';
import { formatMarketPrice } from './utils/indicators';

const DEFAULT_WATCHLIST = [
  'GC=F',      // XAU/USD Gold
  'SI=F',      // XAG/USD Silver
  'CL=F',      // WTI Crude Oil
  'BTC-USD',   // Bitcoin
  'ETH-USD',   // Ethereum
  'SOL-USD',   // Solana
  'EURUSD=X',  // EUR/USD
  'GBPUSD=X',  // GBP/USD
  'USDJPY=X',  // USD/JPY
  'USDINR=X',  // USD/INR
  '^GSPC',     // S&P 500
  '^NSEI',     // NIFTY 50
];

const QUICK_MARKETS: { label: string; symbol: string }[] = [
  { label: 'XAU/USD', symbol: 'GC=F' },
  { label: 'BTC/USD', symbol: 'BTC-USD' },
  { label: 'EUR/USD', symbol: 'EURUSD=X' },
  { label: 'USD/INR', symbol: 'USDINR=X' },
  { label: 'WTI Oil', symbol: 'CL=F' },
];

const INTERVALS: ChartInterval[] = ['1m', '5m', '15m', '1h', '4h', '1D', '1W'];

const CHART_STYLES: { id: ChartStyle; label: string; icon: typeof CandlestickChart }[] = [
  { id: 'candles', label: 'Candles', icon: CandlestickChart },
  { id: 'bars', label: 'Bars', icon: BarChart2 },
  { id: 'area', label: 'Area', icon: TrendingUp },
  { id: 'line', label: 'Line', icon: LineChart },
];

const INDICATORS: { id: IndicatorId; label: string }[] = [
  { id: 'volume', label: 'Vol' },
  { id: 'ema20', label: 'EMA 20' },
  { id: 'sma50', label: 'SMA 50' },
  { id: 'bb', label: 'BB(20)' },
  { id: 'rsi', label: 'RSI(14)' },
];

export default function App() {
  const [activeSymbol, setActiveSymbol] = useState<string>('GC=F');
  const [interval, setIntervalState] = useState<ChartInterval>('15m');
  const [chartStyle, setChartStyle] = useState<ChartStyle>('candles');
  const [activeIndicators, setActiveIndicators] = useState<IndicatorId[]>([
    'volume',
    'ema20',
  ]);
  const [liveStreaming, setLiveStreaming] = useState(true);

  const [watchlist, setWatchlist] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ledgerline_watchlist_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fallback to default watchlist
    }
    return DEFAULT_WATCHLIST;
  });

  const [priceLevels, setPriceLevels] = useState<HorizontalPriceLevel[]>(() => {
    try {
      const saved = localStorage.getItem('ledgerline_levels_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Fallback empty
    }
    return [];
  });

  const [chartData, setChartData] = useState<MarketChartPayload | null>(null);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartError, setChartError] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<WatchlistQuote[]>([]);
  const [latestTick, setLatestTick] = useState<LiveTickEvent | null>(null);
  const [liveQuoteOverride, setLiveQuoteOverride] = useState<{
    symbol: string;
    price: number;
    direction: 'up' | 'down' | 'flat';
  } | null>(null);

  const [drawings, setDrawings] = useState<ChartDrawing[]>(() => {
    try {
      const saved = localStorage.getItem('ledgerline_drawings_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Fallback empty
    }
    return [];
  });
  const [activeTool, setActiveTool] = useState<DrawingToolId>('cursor');
  const [drawingColor, setDrawingColor] = useState<string>('#26A69A');
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);

  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [olderCandlesBatch, setOlderCandlesBatch] = useState<{
    symbol: string;
    interval: ChartInterval;
    nonce: number;
    candles: OhlcvCandle[];
  } | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileWatchlistOpen, setMobileWatchlistOpen] = useState(false);

  const chartCacheRef = useRef<
    Map<string, { data: MarketChartPayload; cachedAt: number }>
  >(new Map());
  const activeRequestKeyRef = useRef<string>('');
  const lastSilentRefreshRef = useRef<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem('ledgerline_watchlist_v1', JSON.stringify(watchlist));
    } catch {
      // ignore storage errors
    }
  }, [watchlist]);

  useEffect(() => {
    try {
      localStorage.setItem('ledgerline_levels_v1', JSON.stringify(priceLevels));
    } catch {
      // ignore storage errors
    }
  }, [priceLevels]);

  useEffect(() => {
    try {
      localStorage.setItem('ledgerline_drawings_v1', JSON.stringify(drawings));
    } catch {
      // ignore storage errors
    }
  }, [drawings]);

  // Keyboard shortcut Cmd/Ctrl+K for Symbol Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const fetchActiveChart = useCallback(
    async (silent = false) => {
      const targetSymbol = activeSymbol;
      const targetInterval = interval;
      const cacheKey = `${targetSymbol.toUpperCase()}:${targetInterval}`;
      activeRequestKeyRef.current = cacheKey;

      const cached = chartCacheRef.current.get(cacheKey);
      if (cached && !silent) {
        setChartData(cached.data);
        setHasMoreHistory(Boolean(cached.data.hasMoreHistory));
        setOlderCandlesBatch(null);
        setChartError(null);
        setChartLoading(false);
        // If switched back within 4s, render cached state without blocking
        if (Date.now() - cached.cachedAt < 4000) {
          return;
        }
        silent = true;
      }

      if (!silent) setChartLoading(true);
      try {
        const res = await fetch(
          `/api/market/chart?symbol=${encodeURIComponent(targetSymbol)}&interval=${encodeURIComponent(
            targetInterval
          )}`
        );
        const data = (await res.json()) as MarketChartPayload & { error?: string };
        if (!res.ok || data.error) {
          throw new Error(data.error || 'Failed to load market chart');
        }
        chartCacheRef.current.set(cacheKey, { data, cachedAt: Date.now() });
        // Prevent stale network responses from overwriting newer switches
        if (activeRequestKeyRef.current !== cacheKey) return;

        setChartData(data);
        setHasMoreHistory(Boolean(data.hasMoreHistory));
        setOlderCandlesBatch(null);
        setChartError(null);
      } catch (err) {
        if (!silent && activeRequestKeyRef.current === cacheKey) {
          setChartError(err instanceof Error ? err.message : 'Unable to fetch market data');
        }
      } finally {
        if (!silent && activeRequestKeyRef.current === cacheKey) {
          setChartLoading(false);
        }
      }
    },
    [activeSymbol, interval]
  );

  const handleRequestSilentRefresh = useCallback(() => {
    const nowMs = Date.now();
    if (nowMs - lastSilentRefreshRef.current < 8000) return;
    lastSilentRefreshRef.current = nowMs;
    fetchActiveChart(true);
  }, [fetchActiveChart]);

  const handleLoadMoreHistory = useCallback(
    async (beforeTimeSec: number) => {
      const targetSymbol = chartData?.symbol ?? activeSymbol;
      const targetInterval = interval;
      if (loadingMoreHistory || !hasMoreHistory) return;

      setLoadingMoreHistory(true);
      try {
        const res = await fetch(
          `/api/market/history?symbol=${encodeURIComponent(
            targetSymbol
          )}&interval=${encodeURIComponent(targetInterval)}&before=${beforeTimeSec}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as MarketHistoryPayload;
        if (targetInterval !== interval || targetSymbol !== (chartData?.symbol ?? activeSymbol)) {
          return;
        }
        setHasMoreHistory(Boolean(data.hasMore));
        if (Array.isArray(data.candles) && data.candles.length > 0) {
          setOlderCandlesBatch((prev) => ({
            symbol: targetSymbol,
            interval: targetInterval,
            nonce: (prev?.nonce ?? 0) + 1,
            candles: data.candles,
          }));
        }
      } catch {
        // Ignore transient history pagination hiccup
      } finally {
        setLoadingMoreHistory(false);
      }
    },
    [chartData?.symbol, activeSymbol, interval, loadingMoreHistory, hasMoreHistory]
  );

  const fetchWatchlistQuotes = useCallback(async () => {
    if (watchlist.length === 0) {
      setQuotes([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/market/quotes?symbols=${encodeURIComponent(watchlist.join(','))}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { quotes?: WatchlistQuote[] };
      if (Array.isArray(data.quotes)) {
        setQuotes(data.quotes);
      }
    } catch {
      // Keep existing quotes on transient network hiccup
    }
  }, [watchlist]);

  // Initial & symbol/interval fetch
  useEffect(() => {
    setLatestTick(null);
    setLiveQuoteOverride(null);
    setHasMoreHistory(false);
    setLoadingMoreHistory(false);
    setOlderCandlesBatch(null);
    fetchActiveChart(false);
  }, [fetchActiveChart]);

  // Quietly prefetch companion intraday timeframes for the active symbol so TF switching is 0ms
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const nearby: ChartInterval[] = ['1m', '5m', '15m', '1h'].filter(
        (tf): tf is ChartInterval => tf !== interval
      );
      for (const tf of nearby) {
        if (controller.signal.aborted) return;
        const key = `${activeSymbol.toUpperCase()}:${tf}`;
        const existing = chartCacheRef.current.get(key);
        if (existing && Date.now() - existing.cachedAt < 20_000) continue;
        try {
          const res = await fetch(
            `/api/market/chart?symbol=${encodeURIComponent(activeSymbol)}&interval=${encodeURIComponent(tf)}`,
            { signal: controller.signal }
          );
          if (!res.ok) continue;
          const data = (await res.json()) as MarketChartPayload & { error?: string };
          if (!data.error && Array.isArray(data.candles) && data.candles.length > 0) {
            chartCacheRef.current.set(key, { data, cachedAt: Date.now() });
          }
        } catch {
          // Ignore aborts/errors during background prefetch
        }
      }
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeSymbol, interval]);

  useEffect(() => {
    fetchWatchlistQuotes();
  }, [fetchWatchlistQuotes]);

  // Real-time SSE tick stream for the active symbol & timeframe
  useEffect(() => {
    if (!liveStreaming) return;

    const streamUrl = `/api/market/stream?symbol=${encodeURIComponent(
      activeSymbol
    )}&interval=${encodeURIComponent(interval)}`;
    const es = new EventSource(streamUrl);

    es.onmessage = (event) => {
      try {
        const tick = JSON.parse(event.data) as LiveTickEvent;
        if (!tick || typeof tick.price !== 'number') return;
        setLatestTick(tick);
        setLiveQuoteOverride({
          symbol: tick.symbol,
          price: tick.price,
          direction: tick.tickDirection,
        });
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const quoteTimer = window.setInterval(() => {
      fetchWatchlistQuotes();
    }, 12000);

    return () => {
      es.close();
      window.clearInterval(quoteTimer);
    };
  }, [liveStreaming, activeSymbol, interval, fetchWatchlistQuotes]);

  const toggleIndicator = (id: IndicatorId) => {
    setActiveIndicators((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleAddPriceLevel = (price: number) => {
    setPriceLevels((prev) => [
      ...prev,
      {
        id: `lvl-${Date.now()}`,
        symbol: activeSymbol,
        price,
        label: 'Level',
        color: '#F59E0B',
      },
    ]);
  };

  const handleAddToWatchlist = (symbol: string) => {
    setWatchlist((prev) =>
      prev.some((s) => s.toUpperCase() === symbol.toUpperCase()) ? prev : [symbol, ...prev]
    );
  };

  const handleRemoveFromWatchlist = (symbol: string) => {
    setWatchlist((prev) => prev.filter((s) => s.toUpperCase() !== symbol.toUpperCase()));
  };

  const activeDisplaySymbol = chartData?.symbol ?? activeSymbol;
  const activePriceLevels = useMemo(
    () =>
      priceLevels.filter(
        (l) => l.symbol.toUpperCase() === activeDisplaySymbol.toUpperCase()
      ),
    [priceLevels, activeDisplaySymbol]
  );

  const activeDrawings = useMemo(
    () =>
      drawings.filter(
        (d) => d.symbol.toUpperCase() === activeDisplaySymbol.toUpperCase()
      ),
    [drawings, activeDisplaySymbol]
  );

  const handleAddDrawing = useCallback((drawing: ChartDrawing) => {
    setDrawings((prev) => [...prev, drawing]);
    setSelectedDrawingId(drawing.id);
  }, []);

  const handleUpdateDrawing = useCallback((updated: ChartDrawing) => {
    setDrawings((prev) =>
      prev.map((d) => (d.id === updated.id ? updated : d))
    );
  }, []);

  const handleDeleteSelectedDrawing = useCallback(() => {
    if (!selectedDrawingId) return;
    setDrawings((prev) => prev.filter((d) => d.id !== selectedDrawingId));
    setSelectedDrawingId(null);
  }, [selectedDrawingId]);

  const handleUndoLastDrawing = useCallback(() => {
    setDrawings((prev) => {
      const idx = [...prev]
        .reverse()
        .findIndex((d) => d.symbol.toUpperCase() === activeDisplaySymbol.toUpperCase());
      if (idx === -1) return prev;
      const actualIdx = prev.length - 1 - idx;
      const removed = prev[actualIdx];
      if (removed?.id === selectedDrawingId) setSelectedDrawingId(null);
      return [...prev.slice(0, actualIdx), ...prev.slice(actualIdx + 1)];
    });
  }, [activeDisplaySymbol, selectedDrawingId]);

  const handleClearDrawings = useCallback(() => {
    setDrawings((prev) =>
      prev.filter((d) => d.symbol.toUpperCase() !== activeDisplaySymbol.toUpperCase())
    );
    setSelectedDrawingId(null);
  }, [activeDisplaySymbol]);

  const handleSelectColor = useCallback(
    (color: string) => {
      setDrawingColor(color);
      if (selectedDrawingId) {
        setDrawings((prev) =>
          prev.map((d) => (d.id === selectedDrawingId ? { ...d, color } : d))
        );
      }
    },
    [selectedDrawingId]
  );

  const displayPrice =
    liveQuoteOverride &&
    chartData &&
    liveQuoteOverride.symbol.toUpperCase() === chartData.symbol.toUpperCase()
      ? liveQuoteOverride.price
      : chartData?.price ?? 0;

  const displayChange = chartData
    ? displayPrice - chartData.previousClose
    : 0;
  const displayChangePercent =
    chartData && chartData.previousClose > 0
      ? (displayChange / chartData.previousClose) * 100
      : chartData?.changePercent ?? 0;
  const isPositive = displayChange >= 0;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0B0E14] text-slate-100">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[#2A2E39] bg-[#131722] px-4 sm:px-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5 text-teal-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            aria-hidden="true"
          >
            <path d="M5 17V9M10 17V5M15 17v-6M20 17V7" strokeLinecap="round" />
          </svg>
          <span className="font-display text-base font-bold tracking-tight text-white">
            Ledgerline
          </span>
        </div>

        {/* Zone 2: Clean single-line Market Quick Links */}
        <nav className="hidden items-center gap-6 text-xs font-medium text-slate-400 md:flex">
          {QUICK_MARKETS.map((item) => {
            const isActive = activeSymbol.toUpperCase() === item.symbol.toUpperCase();
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => setActiveSymbol(item.symbol)}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                  isActive ? 'text-white underline decoration-teal-400 underline-offset-8' : ''
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action Button */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-teal-500"
          >
            <Search className="h-3.5 w-3.5" />
            Search Symbol
          </button>
        </div>
      </header>

      {/* Main Chart Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left / Center Chart Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Chart Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2A2E39] bg-[#131722] px-4 py-2">
            {/* Active Asset Ticker & Live Quote */}
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-[#1E222D]"
                title="Click to switch asset"
              >
                <span className="font-display text-sm font-bold text-white">
                  {chartData?.displaySymbol ?? activeSymbol}
                </span>
                <span className="hidden text-xs text-slate-400 sm:inline">
                  {chartData?.name ?? ''}
                </span>
              </button>

              {chartData && (
                <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                  <span
                    className={`text-base font-semibold transition-colors ${
                      liveQuoteOverride?.direction === 'up'
                        ? 'text-[#26A69A]'
                        : liveQuoteOverride?.direction === 'down'
                        ? 'text-[#EF5350]'
                        : 'text-white'
                    }`}
                  >
                    {formatMarketPrice(displayPrice, chartData.assetClass, chartData.symbol)}
                  </span>
                  <span
                    className={`text-xs font-medium ${
                      isPositive ? 'text-[#26A69A]' : 'text-[#EF5350]'
                    }`}
                  >
                    {isPositive ? '+' : ''}
                    {formatMarketPrice(displayChange, chartData.assetClass, chartData.symbol)} (
                    {isPositive ? '+' : ''}
                    {displayChangePercent.toFixed(2)}%)
                  </span>
                </div>
              )}
            </div>

            {/* Timeframes, Styles, Indicators & Live Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Timeframes */}
              <div className="flex items-center rounded-md bg-[#0B0E14] p-0.5">
                {INTERVALS.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setIntervalState(tf)}
                    className={`whitespace-nowrap rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                      interval === tf
                        ? 'bg-[#2A2E39] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              {/* Chart Style */}
              <div className="hidden items-center rounded-md bg-[#0B0E14] p-0.5 sm:flex">
                {CHART_STYLES.map((style) => {
                  const Icon = style.icon;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setChartStyle(style.id)}
                      title={style.label}
                      className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                        chartStyle === style.id
                          ? 'bg-[#2A2E39] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="hidden xl:inline">{style.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Indicators */}
              <div className="flex items-center gap-1">
                {INDICATORS.map((ind) => {
                  const active = activeIndicators.includes(ind.id);
                  return (
                    <button
                      key={ind.id}
                      type="button"
                      onClick={() => toggleIndicator(ind.id)}
                      className={`whitespace-nowrap rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-teal-500/60 bg-teal-500/15 text-teal-300'
                          : 'border-[#2A2E39] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {ind.label}
                    </button>
                  );
                })}
              </div>

              {/* Live Tick Stream Toggle */}
              <button
                type="button"
                onClick={() => setLiveStreaming((v) => !v)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  liveStreaming
                    ? 'border-[#26A69A]/50 bg-[#26A69A]/15 text-[#26A69A]'
                    : 'border-[#2A2E39] text-slate-400 hover:text-white'
                }`}
                title="Toggle real-time tick-by-tick market stream"
              >
                <Activity className="h-3 w-3" />
                {liveStreaming ? 'Live Ticks' : 'Paused'}
              </button>

              <button
                type="button"
                onClick={() => {
                  fetchActiveChart(false);
                  fetchWatchlistQuotes();
                }}
                aria-label="Refresh chart data"
                className="rounded border border-[#2A2E39] p-1.5 text-slate-400 hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${chartLoading ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setMobileWatchlistOpen((v) => !v)}
                aria-label="Toggle watchlist"
                className="rounded border border-[#2A2E39] p-1.5 text-slate-400 hover:text-white lg:hidden"
              >
                <PanelRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Chart Viewport with Left Drawing Toolbar */}
          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <DrawingToolbar
              activeTool={activeTool}
              drawingColor={drawingColor}
              hasSelection={
                selectedDrawingId !== null &&
                activeDrawings.some((d) => d.id === selectedDrawingId)
              }
              drawingCount={activeDrawings.length}
              onSelectTool={(tool) => {
                setActiveTool(tool);
                if (tool !== 'cursor') setSelectedDrawingId(null);
              }}
              onSelectColor={handleSelectColor}
              onDeleteSelected={handleDeleteSelectedDrawing}
              onUndoLast={handleUndoLastDrawing}
              onClearAll={handleClearDrawings}
            />
            <div className="relative min-w-0 flex-1">
              {chartError && !chartData ? (
                <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                  <p className="text-sm font-medium text-red-400">{chartError}</p>
                  <button
                    type="button"
                    onClick={() => fetchActiveChart(false)}
                    className="mt-3 rounded-lg border border-[#2A2E39] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-[#1E222D]"
                  >
                    Retry Live Feed
                  </button>
                </div>
              ) : (
                <TradingChart
                  symbol={chartData?.symbol ?? activeSymbol}
                  displaySymbol={chartData?.displaySymbol ?? activeSymbol}
                  assetClass={chartData?.assetClass ?? 'commodity'}
                  interval={interval}
                  candles={chartData?.candles ?? []}
                  chartStyle={chartStyle}
                  activeIndicators={activeIndicators}
                  priceLevels={activePriceLevels}
                  drawings={activeDrawings}
                  activeTool={activeTool}
                  drawingColor={drawingColor}
                  selectedDrawingId={selectedDrawingId}
                  hasMoreHistory={hasMoreHistory}
                  loadingMoreHistory={loadingMoreHistory}
                  olderCandlesBatch={olderCandlesBatch}
                  onLoadMoreHistory={handleLoadMoreHistory}
                  onSelectTool={setActiveTool}
                  onSelectDrawing={setSelectedDrawingId}
                  onAddDrawing={handleAddDrawing}
                  onUpdateDrawing={handleUpdateDrawing}
                  onDeleteSelectedDrawing={handleDeleteSelectedDrawing}
                  latestTick={latestTick}
                  liveStreaming={liveStreaming}
                  loading={chartLoading}
                  onAddPriceLevel={handleAddPriceLevel}
                  onRequestSilentRefresh={handleRequestSilentRefresh}
                />
              )}
            </div>
          </div>
        </div>

        {/* Desktop Watchlist Sidebar */}
        <div className="hidden lg:flex">
          <WatchlistPanel
            quotes={quotes}
            activeSymbol={chartData?.symbol ?? activeSymbol}
            activeChart={chartData}
            priceLevels={priceLevels}
            onSelectSymbol={(sym) => setActiveSymbol(sym)}
            onRemoveFromWatchlist={handleRemoveFromWatchlist}
            onOpenSearch={() => setSearchOpen(true)}
            onRemovePriceLevel={(id) =>
              setPriceLevels((prev) => prev.filter((l) => l.id !== id))
            }
          />
        </div>

        {/* Mobile Watchlist Slide-over */}
        {mobileWatchlistOpen && (
          <div className="fixed inset-0 z-40 flex justify-end bg-black/60 lg:hidden">
            <div className="h-full w-80 max-w-full">
              <WatchlistPanel
                quotes={quotes}
                activeSymbol={chartData?.symbol ?? activeSymbol}
                activeChart={chartData}
                priceLevels={priceLevels}
                onSelectSymbol={(sym) => {
                  setActiveSymbol(sym);
                  setMobileWatchlistOpen(false);
                }}
                onRemoveFromWatchlist={handleRemoveFromWatchlist}
                onOpenSearch={() => {
                  setMobileWatchlistOpen(false);
                  setSearchOpen(true);
                }}
                onRemovePriceLevel={(id) =>
                  setPriceLevels((prev) => prev.filter((l) => l.id !== id))
                }
              />
            </div>
          </div>
        )}
      </div>

      {/* Symbol Search Dialog */}
      <SymbolSearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        watchlistSymbols={watchlist}
        onSelectSymbol={(sym) => setActiveSymbol(sym)}
        onAddToWatchlist={handleAddToWatchlist}
      />
    </div>
  );
}
