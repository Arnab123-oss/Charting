import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  CandlestickChart,
  Layers,
  LineChart,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Search,
  Settings,
  TrendingUp,
} from 'lucide-react';
import { ChartSettingsModal } from './components/ChartSettingsModal';
import { DrawingToolbar } from './components/DrawingToolbar';
import { SavedLayoutsDrawer } from './components/SavedLayoutsDrawer';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { TradingChart } from './components/TradingChart';
import { WatchlistPanel } from './components/WatchlistPanel';
import {
  ChartDrawing,
  ChartInterval,
  ChartSettings,
  ChartStyle,
  DrawingToolId,
  HorizontalPriceLevel,
  IndicatorId,
  LiveTickEvent,
  MarketChartPayload,
  MarketHistoryPayload,
  OhlcvCandle,
  SavedChartLayout,
  WatchlistQuote,
} from './types/market';
import {
  CHART_SETTINGS_STORAGE_KEY,
  DEFAULT_CHART_SETTINGS,
  loadSavedChartSettings,
} from './utils/chartSettings';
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
  { id: 'orderflow', label: 'Orderflow' },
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
  const [watchlistOpen, setWatchlistOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('ledgerline_watchlist_open_v1');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {
      // ignore
    }
    return typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
  });
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [savedLayouts, setSavedLayouts] = useState<SavedChartLayout[]>(() => {
    try {
      const saved = localStorage.getItem('ledgerline_layouts_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Fallback empty
    }
    return [];
  });
  const [chartSettings, setChartSettings] = useState<ChartSettings>(() =>
    loadSavedChartSettings()
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [focusDrawingRequest, setFocusDrawingRequest] = useState<{
    id: string;
    nonce: number;
  } | null>(null);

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
      localStorage.setItem('ledgerline_watchlist_open_v1', String(watchlistOpen));
    } catch {
      // ignore storage errors
    }
  }, [watchlistOpen]);

  useEffect(() => {
    try {
      localStorage.setItem('ledgerline_layouts_v1', JSON.stringify(savedLayouts));
    } catch {
      // ignore storage errors
    }
  }, [savedLayouts]);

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

  useEffect(() => {
    try {
      localStorage.setItem(CHART_SETTINGS_STORAGE_KEY, JSON.stringify(chartSettings));
    } catch {
      // ignore storage errors
    }
    const isLight = chartSettings.theme === 'light';
    document.documentElement.classList.toggle('dark', !isLight);
    document.documentElement.style.backgroundColor = isLight
      ? '#F8FAFC'
      : chartSettings.theme === 'midnight'
      ? '#05080F'
      : '#0B0E14';
  }, [chartSettings]);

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

  const handleSaveLayout = useCallback(
    (name: string) => {
      const targetSymbol = chartData?.symbol ?? activeSymbol;
      const clonedDrawings = activeDrawings.map((d) => ({
        ...d,
        points: d.points.map((p) => ({ ...p })),
      }));
      const clonedLevels = activePriceLevels.map((l) => ({ ...l }));
      const newLayout: SavedChartLayout = {
        id: `lay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        symbol: targetSymbol,
        displaySymbol: chartData?.displaySymbol ?? activeSymbol,
        interval,
        chartStyle,
        activeIndicators: [...activeIndicators],
        drawings: clonedDrawings,
        priceLevels: clonedLevels,
        settings: { ...chartSettings },
        savedAt: Date.now(),
      };
      setSavedLayouts((prev) => [newLayout, ...prev]);
    },
    [
      chartData?.symbol,
      chartData?.displaySymbol,
      activeSymbol,
      interval,
      chartStyle,
      activeIndicators,
      activeDrawings,
      activePriceLevels,
      chartSettings,
    ]
  );

  const handleUpdateLayout = useCallback(
    (layoutId: string) => {
      const targetSymbol = chartData?.symbol ?? activeSymbol;
      const clonedDrawings = activeDrawings.map((d) => ({
        ...d,
        points: d.points.map((p) => ({ ...p })),
      }));
      const clonedLevels = activePriceLevels.map((l) => ({ ...l }));
      setSavedLayouts((prev) =>
        prev.map((lay) =>
          lay.id === layoutId
            ? {
                ...lay,
                symbol: targetSymbol,
                displaySymbol: chartData?.displaySymbol ?? activeSymbol,
                interval,
                chartStyle,
                activeIndicators: [...activeIndicators],
                drawings: clonedDrawings,
                priceLevels: clonedLevels,
                settings: { ...chartSettings },
                savedAt: Date.now(),
              }
            : lay
        )
      );
    },
    [
      chartData?.symbol,
      chartData?.displaySymbol,
      activeSymbol,
      interval,
      chartStyle,
      activeIndicators,
      activeDrawings,
      activePriceLevels,
      chartSettings,
    ]
  );

  const handleLoadLayout = useCallback((layout: SavedChartLayout) => {
    const restoredDrawings = layout.drawings.map((d) => ({
      ...d,
      symbol: layout.symbol,
      points: d.points.map((p) => ({ ...p })),
    }));
    const restoredLevels = layout.priceLevels.map((l) => ({
      ...l,
      symbol: layout.symbol,
    }));

    setDrawings((prev) => [
      ...prev.filter((d) => d.symbol.toUpperCase() !== layout.symbol.toUpperCase()),
      ...restoredDrawings,
    ]);
    setPriceLevels((prev) => [
      ...prev.filter((l) => l.symbol.toUpperCase() !== layout.symbol.toUpperCase()),
      ...restoredLevels,
    ]);
    setActiveSymbol(layout.symbol);
    setIntervalState(layout.interval);
    setChartStyle(layout.chartStyle);
    setActiveIndicators([...layout.activeIndicators]);
    if (layout.settings) {
      setChartSettings({ ...DEFAULT_CHART_SETTINGS, ...layout.settings });
    }
    setActiveTool('cursor');
    setSelectedDrawingId(null);
  }, []);

  const handleDeleteLayout = useCallback((layoutId: string) => {
    setSavedLayouts((prev) => prev.filter((l) => l.id !== layoutId));
  }, []);

  const handleSelectAndFocusDrawing = useCallback((d: ChartDrawing) => {
    setActiveTool('cursor');
    setSelectedDrawingId(d.id);
    setFocusDrawingRequest((prev) => ({
      id: d.id,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleDeleteDrawingById = useCallback(
    (drawingId: string) => {
      setDrawings((prev) => prev.filter((d) => d.id !== drawingId));
      if (selectedDrawingId === drawingId) {
        setSelectedDrawingId(null);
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

  const isLightTheme = chartSettings.theme === 'light';
  const isMidnightTheme = chartSettings.theme === 'midnight';
  const shellBg = isLightTheme
    ? 'bg-slate-50 text-slate-900'
    : isMidnightTheme
    ? 'bg-[#05080F] text-slate-100'
    : 'bg-[#0B0E14] text-slate-100';
  const chromeBg = isLightTheme
    ? 'border-slate-200 bg-white'
    : isMidnightTheme
    ? 'border-[#182235] bg-[#0B101B]'
    : 'border-[#2A2E39] bg-[#131722]';
  const segmentBg = isLightTheme
    ? 'bg-slate-100'
    : isMidnightTheme
    ? 'bg-[#05080F]'
    : 'bg-[#0B0E14]';
  const activeTabClass = isLightTheme
    ? 'bg-white text-slate-900 shadow-xs'
    : 'bg-[#2A2E39] text-white';
  const inactiveTabClass = isLightTheme
    ? 'text-slate-600 hover:text-slate-900'
    : 'text-slate-400 hover:text-slate-200';
  const borderBtnIdle = isLightTheme
    ? 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
    : 'border-[#2A2E39] text-slate-300 hover:border-slate-500 hover:text-white';
  const activeAccentBtn = isLightTheme
    ? 'border-teal-600/40 bg-teal-50 text-teal-700'
    : 'border-teal-500/50 bg-teal-500/15 text-teal-300';

  return (
    <div className={`flex h-screen flex-col overflow-hidden ${shellBg}`}>
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header
        className={`flex h-14 shrink-0 items-center justify-between gap-8 border-b px-4 sm:px-6 ${chromeBg}`}
      >
        {/* Zone 1: Single-line Brand Wordmark */}
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <svg
            viewBox="0 0 24 24"
            className={`h-5 w-5 ${isLightTheme ? 'text-teal-600' : 'text-teal-400'}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            aria-hidden="true"
          >
            <path d="M5 17V9M10 17V5M15 17v-6M20 17V7" strokeLinecap="round" />
          </svg>
          <span
            className={`font-display text-base font-bold tracking-tight ${
              isLightTheme ? 'text-slate-900' : 'text-white'
            }`}
          >
            Ledgerline
          </span>
        </div>

        {/* Zone 2: Clean single-line Market Quick Links */}
        <nav
          className={`hidden items-center gap-6 text-xs font-medium md:flex ${
            isLightTheme ? 'text-slate-500' : 'text-slate-400'
          }`}
        >
          {QUICK_MARKETS.map((item) => {
            const isActive = activeSymbol.toUpperCase() === item.symbol.toUpperCase();
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => setActiveSymbol(item.symbol)}
                className={`whitespace-nowrap shrink-0 transition-colors ${
                  isLightTheme ? 'hover:text-slate-900' : 'hover:text-white'
                } ${
                  isActive
                    ? `${
                        isLightTheme ? 'text-slate-900 decoration-teal-600' : 'text-white decoration-teal-400'
                      } underline underline-offset-8`
                    : ''
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Action Button */}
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
          <div
            className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2 ${chromeBg}`}
          >
            {/* Active Asset Ticker & Live Quote */}
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className={`flex items-center gap-2 rounded-md px-2 py-1 text-left transition-colors ${
                  isLightTheme ? 'hover:bg-slate-100' : 'hover:bg-[#1E222D]'
                }`}
                title="Click to switch asset"
              >
                <span
                  className={`font-display text-sm font-bold ${
                    isLightTheme ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  {chartData?.displaySymbol ?? activeSymbol}
                </span>
                <span
                  className={`hidden text-xs sm:inline ${
                    isLightTheme ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  {chartData?.name ?? ''}
                </span>
              </button>

              {chartData && (
                <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                  <span
                    className="text-base font-semibold transition-colors"
                    style={{
                      color:
                        liveQuoteOverride?.direction === 'up'
                          ? chartSettings.upCandleColor
                          : liveQuoteOverride?.direction === 'down'
                          ? chartSettings.downCandleColor
                          : isLightTheme
                          ? '#0F172A'
                          : '#FFFFFF',
                    }}
                  >
                    {formatMarketPrice(displayPrice, chartData.assetClass, chartData.symbol)}
                  </span>
                  <span
                    className="text-xs font-medium"
                    style={{
                      color: isPositive
                        ? chartSettings.upCandleColor
                        : chartSettings.downCandleColor,
                    }}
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
              <div className={`flex items-center rounded-md p-0.5 ${segmentBg}`}>
                {INTERVALS.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setIntervalState(tf)}
                    className={`whitespace-nowrap rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                      interval === tf ? activeTabClass : inactiveTabClass
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              {/* Chart Style */}
              <div className={`hidden items-center rounded-md p-0.5 sm:flex ${segmentBg}`}>
                {CHART_STYLES.map((style) => {
                  const Icon = style.icon;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setChartStyle(style.id)}
                      title={style.label}
                      className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                        chartStyle === style.id ? activeTabClass : inactiveTabClass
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
                        active ? activeAccentBtn : borderBtnIdle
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
                    ? isLightTheme
                      ? 'border-emerald-600/35 bg-emerald-50 text-emerald-700'
                      : 'border-[#26A69A]/50 bg-[#26A69A]/15 text-[#26A69A]'
                    : borderBtnIdle
                }`}
                title="Toggle real-time tick-by-tick market stream"
              >
                <Activity className="h-3 w-3" />
                {liveStreaming ? 'Live Ticks' : 'Paused'}
              </button>

              <button
                type="button"
                onClick={() => setLayoutsOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  layoutsOpen ? activeAccentBtn : borderBtnIdle
                }`}
                title="Save layout and inspect previous drawings"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>
                  Save Layout{savedLayouts.length > 0 ? ` (${savedLayouts.length})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Open Chart Settings"
                title="Chart Settings (Layout Theme, Candle Colors, Time Zone)"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  settingsOpen ? activeAccentBtn : borderBtnIdle
                }`}
              >
                <Settings className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Settings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  fetchActiveChart(false);
                  fetchWatchlistQuotes();
                }}
                aria-label="Refresh chart data"
                className={`rounded border p-1.5 transition-colors ${borderBtnIdle}`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${chartLoading ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setWatchlistOpen((v) => !v)}
                aria-label={watchlistOpen ? 'Close Market Watchlist' : 'Open Market Watchlist'}
                title={watchlistOpen ? 'Close Market Watchlist' : 'Open Market Watchlist'}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  watchlistOpen ? activeAccentBtn : borderBtnIdle
                }`}
              >
                {watchlistOpen ? (
                  <PanelRightClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">Watchlist</span>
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
              isLightTheme={isLightTheme}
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
                  <p className="text-sm font-medium text-red-500">{chartError}</p>
                  <button
                    type="button"
                    onClick={() => fetchActiveChart(false)}
                    className={`mt-3 rounded-lg border px-4 py-2 text-xs font-medium ${borderBtnIdle}`}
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
                  settings={chartSettings}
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
                  focusDrawingRequest={focusDrawingRequest}
                />
              )}

              <SavedLayoutsDrawer
                isOpen={layoutsOpen}
                activeSymbol={activeDisplaySymbol}
                displaySymbol={chartData?.displaySymbol ?? activeSymbol}
                assetClass={chartData?.assetClass ?? 'commodity'}
                interval={interval}
                timezone={chartSettings.timezone}
                isLightTheme={isLightTheme}
                drawings={activeDrawings}
                priceLevels={activePriceLevels}
                selectedDrawingId={selectedDrawingId}
                layouts={savedLayouts}
                onClose={() => setLayoutsOpen(false)}
                onSaveLayout={handleSaveLayout}
                onLoadLayout={handleLoadLayout}
                onUpdateLayout={handleUpdateLayout}
                onDeleteLayout={handleDeleteLayout}
                onSelectAndFocusDrawing={handleSelectAndFocusDrawing}
                onDeleteDrawing={handleDeleteDrawingById}
              />
            </div>
          </div>
        </div>

        {/* Desktop Watchlist Sidebar */}
        {watchlistOpen && (
          <div className="hidden lg:flex">
            <WatchlistPanel
              quotes={quotes}
              activeSymbol={chartData?.symbol ?? activeSymbol}
              activeChart={chartData}
              priceLevels={priceLevels}
              isLightTheme={isLightTheme}
              upColor={chartSettings.upCandleColor}
              downColor={chartSettings.downCandleColor}
              onSelectSymbol={(sym) => setActiveSymbol(sym)}
              onRemoveFromWatchlist={handleRemoveFromWatchlist}
              onOpenSearch={() => setSearchOpen(true)}
              onRemovePriceLevel={(id) =>
                setPriceLevels((prev) => prev.filter((l) => l.id !== id))
              }
              onClose={() => setWatchlistOpen(false)}
            />
          </div>
        )}

        {/* Mobile Watchlist Slide-over */}
        {watchlistOpen && (
          <div className="fixed inset-0 z-40 flex justify-end bg-black/60 lg:hidden">
            <div className="h-full w-80 max-w-full">
              <WatchlistPanel
                quotes={quotes}
                activeSymbol={chartData?.symbol ?? activeSymbol}
                activeChart={chartData}
                priceLevels={priceLevels}
                isLightTheme={isLightTheme}
                upColor={chartSettings.upCandleColor}
                downColor={chartSettings.downCandleColor}
                onSelectSymbol={(sym) => {
                  setActiveSymbol(sym);
                  setWatchlistOpen(false);
                }}
                onRemoveFromWatchlist={handleRemoveFromWatchlist}
                onOpenSearch={() => {
                  setWatchlistOpen(false);
                  setSearchOpen(true);
                }}
                onRemovePriceLevel={(id) =>
                  setPriceLevels((prev) => prev.filter((l) => l.id !== id))
                }
                onClose={() => setWatchlistOpen(false)}
              />
            </div>
          </div>
        )}
      </div>

      {/* Symbol Search Dialog */}
      <SymbolSearchModal
        isOpen={searchOpen}
        isLightTheme={isLightTheme}
        onClose={() => setSearchOpen(false)}
        watchlistSymbols={watchlist}
        onSelectSymbol={(sym) => setActiveSymbol(sym)}
        onAddToWatchlist={handleAddToWatchlist}
      />

      {/* Chart Settings Modal */}
      <ChartSettingsModal
        isOpen={settingsOpen}
        settings={chartSettings}
        onChange={setChartSettings}
        onReset={() => setChartSettings(DEFAULT_CHART_SETTINGS)}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
