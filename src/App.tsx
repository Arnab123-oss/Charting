import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  CandlestickChart,
  Check,
  ChevronDown,
  Clock,
  Layers,
  LineChart,
  Maximize,
  Minimize,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  Redo2,
  Rewind,
  Save,
  Scissors,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  TrendingUp,
  Undo2,
  X,
} from 'lucide-react';
import { ChartSettingsModal } from './components/ChartSettingsModal';
import { DrawingToolbar } from './components/DrawingToolbar';
import { GoToDateModal } from './components/GoToDateModal';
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
  getTimezoneOption,
  LAYOUT_THEME_PRESETS,
  loadSavedChartSettings,
} from './utils/chartSettings';
import { formatMarketPrice } from './utils/indicators';
import { inferAssetClass, isMarketClosedBySchedule } from './utils/marketHours';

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

const INTERVALS: { id: ChartInterval; label: string }[] = [
  { id: '1m', label: '1 Minute' },
  { id: '5m', label: '5 Minutes' },
  { id: '15m', label: '15 Minutes' },
  { id: '1h', label: '1 Hour' },
  { id: '4h', label: '4 Hours' },
  { id: '1D', label: '1 Day' },
  { id: '1W', label: '1 Week' },
];

const CHART_STYLES: { id: ChartStyle; label: string; icon: typeof CandlestickChart }[] = [
  { id: 'candles', label: 'Candles', icon: CandlestickChart },
  { id: 'bars', label: 'Bars', icon: BarChart2 },
  { id: 'area', label: 'Area', icon: TrendingUp },
  { id: 'line', label: 'Line', icon: LineChart },
];

const INDICATORS: { id: IndicatorId; label: string; fullLabel: string }[] = [
  { id: 'volume', label: 'Vol', fullLabel: 'Volume' },
  { id: 'ema20', label: 'EMA 20', fullLabel: 'EMA 20 (Exponential)' },
  { id: 'sma50', label: 'SMA 50', fullLabel: 'SMA 50 (Simple)' },
  { id: 'bb', label: 'BB(20)', fullLabel: 'Bollinger Bands (20)' },
  { id: 'rsi', label: 'RSI(14)', fullLabel: 'RSI (14)' },
  { id: 'orderflow', label: 'Orderflow', fullLabel: 'Orderflow Footprint' },
];

function cloneDrawingsList(list: ChartDrawing[]): ChartDrawing[] {
  return list.map((d) => ({
    ...d,
    points: d.points.map((p) => ({ ...p })),
  }));
}

function parseIntervalQuery(raw: string): ChartInterval | null {
  const clean = raw.trim().toLowerCase();
  switch (clean) {
    case '1':
    case '1m':
      return '1m';
    case '5':
    case '5m':
      return '5m';
    case '15':
    case '15m':
      return '15m';
    case '60':
    case '1h':
    case 'h':
      return '1h';
    case '4':
    case '240':
    case '4h':
      return '4h';
    case '1d':
    case 'd':
    case '1440':
      return '1D';
    case '1w':
    case 'w':
      return '1W';
    default:
      return null;
  }
}

export default function App() {
  const [activeSymbol, setActiveSymbol] = useState<string>('GC=F');
  const [interval, setIntervalState] = useState<ChartInterval>('15m');
  const [chartStyle, setChartStyle] = useState<ChartStyle>('candles');
  const [activeIndicators, setActiveIndicators] = useState<IndicatorId[]>([]);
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

  const [assetTabs, setAssetTabs] = useState<{ label: string; symbol: string }[]>(() => {
    try {
      const saved = localStorage.getItem('ledgerline_asset_tabs_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          Array.isArray(parsed) &&
          parsed.every(
            (item) =>
              item &&
              typeof item.symbol === 'string' &&
              typeof item.label === 'string'
          )
        ) {
          return parsed;
        }
      }
    } catch {
      // Fallback to default tabs
    }
    return QUICK_MARKETS;
  });

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchMode, setSearchMode] = useState<'switch' | 'add-tab'>('switch');
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  const [intervalPrompt, setIntervalPrompt] = useState<{ query: string } | null>(null);
  const [goToDateOpen, setGoToDateOpen] = useState(false);
  const [isHistoricalJump, setIsHistoricalJump] = useState(false);
  const [focusTimeRequest, setFocusTimeRequest] = useState<{
    time: number;
    nonce: number;
  } | null>(null);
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
  const [activeLayoutId, setActiveLayoutId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('ledgerline_active_layout_v1') || null;
    } catch {
      return null;
    }
  });
  const [layoutSaveFeedback, setLayoutSaveFeedback] = useState(false);
  const [intervalMenuOpen, setIntervalMenuOpen] = useState(false);
  const [chartStyleMenuOpen, setChartStyleMenuOpen] = useState(false);
  const [indicatorsMenuOpen, setIndicatorsMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [replayPhase, setReplayPhase] = useState<'off' | 'selecting' | 'paused' | 'playing'>('off');
  const [replayCutoffIndex, setReplayCutoffIndex] = useState<number | null>(null);
  const [replaySpeedMs, setReplaySpeedMs] = useState<number>(800);
  const [chartSettings, setChartSettings] = useState<ChartSettings>(() =>
    loadSavedChartSettings()
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [focusDrawingRequest, setFocusDrawingRequest] = useState<{
    id: string;
    nonce: number;
  } | null>(null);

  const intervalMenuRef = useRef<HTMLDivElement>(null);
  const chartStyleMenuRef = useRef<HTMLDivElement>(null);
  const indicatorsMenuRef = useRef<HTMLDivElement>(null);
  const mobileIntervalBtnRef = useRef<HTMLButtonElement>(null);
  const mobileChartStyleBtnRef = useRef<HTMLButtonElement>(null);
  const mobileIndicatorsBtnRef = useRef<HTMLButtonElement>(null);
  const mobileBottomPopoverRef = useRef<HTMLDivElement>(null);
  const chartCacheRef = useRef<
    Map<string, { data: MarketChartPayload; cachedAt: number }>
  >(new Map());
  const activeRequestKeyRef = useRef<string>('');
  const lastSilentRefreshRef = useRef<number>(0);
  const [scheduleClockMinute, setScheduleClockMinute] = useState<number>(() =>
    Math.floor(Date.now() / 60_000)
  );
  const isReplayActiveRef = useRef(false);
  isReplayActiveRef.current = replayPhase !== 'off';
  const isHistoricalJumpRef = useRef(false);
  isHistoricalJumpRef.current = isHistoricalJump;

  const drawingsRef = useRef<ChartDrawing[]>(drawings);
  drawingsRef.current = drawings;
  const undoStackRef = useRef<ChartDrawing[][]>([]);
  const redoStackRef = useRef<ChartDrawing[][]>([]);
  const [historyCounts, setHistoryCounts] = useState<{ undo: number; redo: number }>({
    undo: 0,
    redo: 0,
  });

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  }, []);

  const commitDrawingsChange = useCallback(
    (updater: (prev: ChartDrawing[]) => ChartDrawing[]) => {
      const prev = drawingsRef.current;
      const next = updater(prev);
      if (JSON.stringify(prev) === JSON.stringify(next)) return;
      undoStackRef.current = [...undoStackRef.current.slice(-59), cloneDrawingsList(prev)];
      redoStackRef.current = [];
      drawingsRef.current = next;
      setDrawings(next);
      syncHistoryCounts();
    },
    [syncHistoryCounts]
  );

  const handleUndoDrawings = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const prevSnapshot = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current.slice(-59), cloneDrawingsList(drawingsRef.current)];
    drawingsRef.current = prevSnapshot;
    setDrawings(prevSnapshot);
    setSelectedDrawingId((curId) =>
      curId && prevSnapshot.some((d) => d.id === curId) ? curId : null
    );
    syncHistoryCounts();
  }, [syncHistoryCounts]);

  const handleRedoDrawings = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const nextSnapshot = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current.slice(-59), cloneDrawingsList(drawingsRef.current)];
    drawingsRef.current = nextSnapshot;
    setDrawings(nextSnapshot);
    setSelectedDrawingId((curId) =>
      curId && nextSnapshot.some((d) => d.id === curId) ? curId : null
    );
    syncHistoryCounts();
  }, [syncHistoryCounts]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setScheduleClockMinute(Math.floor(Date.now() / 60_000));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const resolvedAssetClass =
    chartData &&
    chartData.symbol.toUpperCase() === (chartData.symbol ?? activeSymbol).toUpperCase()
      ? chartData.assetClass
      : inferAssetClass(activeSymbol);
  const isScheduleClosed = isMarketClosedBySchedule(
    resolvedAssetClass,
    scheduleClockMinute * 60_000
  );
  const isServerClosed =
    (chartData &&
      chartData.symbol.toUpperCase() === (chartData.symbol ?? activeSymbol).toUpperCase() &&
      chartData.marketOpen === false) ||
    (latestTick &&
      latestTick.symbol.toUpperCase() === (chartData?.symbol ?? activeSymbol).toUpperCase() &&
      latestTick.marketOpen === false);
  const isAssetMarketOpen = !isScheduleClosed && !isServerClosed;
  const isAssetMarketOpenRef = useRef(isAssetMarketOpen);
  isAssetMarketOpenRef.current = isAssetMarketOpen;

  useEffect(() => {
    try {
      localStorage.setItem('ledgerline_watchlist_v1', JSON.stringify(watchlist));
    } catch {
      // ignore storage errors
    }
  }, [watchlist]);

  useEffect(() => {
    try {
      localStorage.setItem('ledgerline_asset_tabs_v1', JSON.stringify(assetTabs));
    } catch {
      // ignore storage errors
    }
  }, [assetTabs]);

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
      if (activeLayoutId) {
        localStorage.setItem('ledgerline_active_layout_v1', activeLayoutId);
      } else {
        localStorage.removeItem('ledgerline_active_layout_v1');
      }
    } catch {
      // ignore storage errors
    }
  }, [activeLayoutId]);

  useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
    };
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframe contexts
    }
  }, []);

  useEffect(() => {
    if (!intervalMenuOpen && !chartStyleMenuOpen && !indicatorsMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const inMobilePopover = Boolean(mobileBottomPopoverRef.current?.contains(target));
      if (
        intervalMenuOpen &&
        !intervalMenuRef.current?.contains(target) &&
        !mobileIntervalBtnRef.current?.contains(target) &&
        !inMobilePopover
      ) {
        setIntervalMenuOpen(false);
      }
      if (
        chartStyleMenuOpen &&
        !chartStyleMenuRef.current?.contains(target) &&
        !mobileChartStyleBtnRef.current?.contains(target) &&
        !inMobilePopover
      ) {
        setChartStyleMenuOpen(false);
      }
      if (
        indicatorsMenuOpen &&
        !indicatorsMenuRef.current?.contains(target) &&
        !mobileIndicatorsBtnRef.current?.contains(target) &&
        !inMobilePopover
      ) {
        setIndicatorsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIntervalMenuOpen(false);
        setChartStyleMenuOpen(false);
        setIndicatorsMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [intervalMenuOpen, chartStyleMenuOpen, indicatorsMenuOpen]);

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

  // Global keyboard shortcuts: Cmd/Ctrl+K Search, Ctrl+Z/Y Undo/Redo, Alt+G Go to Date, digits -> Timeframe, letters -> Symbol Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIntervalPrompt(null);
        setSearchMode('switch');
        setSearchInitialQuery('');
        setSearchOpen((prev) => !prev);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      if (isEditable) return;

      const modalBlocking = searchOpen || settingsOpen || goToDateOpen;

      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'g') {
        if (modalBlocking) return;
        e.preventDefault();
        setIntervalPrompt(null);
        setGoToDateOpen(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'z' && !e.shiftKey) {
          if (modalBlocking) return;
          e.preventDefault();
          handleUndoDrawings();
          return;
        }
        if ((lower === 'y' && !e.shiftKey) || (lower === 'z' && e.shiftKey)) {
          if (modalBlocking) return;
          e.preventDefault();
          handleRedoDrawings();
          return;
        }
        return;
      }

      if (modalBlocking || e.altKey) return;

      if (intervalPrompt) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setIntervalPrompt(null);
          return;
        }
        if (e.key === 'Backspace') {
          e.preventDefault();
          setIntervalPrompt((prev) =>
            prev && prev.query.length > 1 ? { query: prev.query.slice(0, -1) } : null
          );
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          const parsed = parseIntervalQuery(intervalPrompt.query);
          if (parsed) {
            setIntervalState(parsed);
          }
          setIntervalPrompt(null);
          return;
        }
        if (/^[0-9mhdw]$/i.test(e.key)) {
          e.preventDefault();
          setIntervalPrompt((prev) => ({
            query: ((prev?.query ?? '') + e.key).slice(0, 6),
          }));
          return;
        }
      }

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setIntervalMenuOpen(false);
        setChartStyleMenuOpen(false);
        setIndicatorsMenuOpen(false);
        setIntervalPrompt({ query: e.key });
        return;
      }

      if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        setIntervalMenuOpen(false);
        setChartStyleMenuOpen(false);
        setIndicatorsMenuOpen(false);
        setSearchMode('switch');
        setSearchInitialQuery(e.key);
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    searchOpen,
    settingsOpen,
    goToDateOpen,
    intervalPrompt,
    handleUndoDrawings,
    handleRedoDrawings,
  ]);

  // Auto-apply or dismiss quick timeframe prompt
  useEffect(() => {
    if (!intervalPrompt) return;
    const parsed = parseIntervalQuery(intervalPrompt.query);
    const delay = parsed ? 550 : 1400;
    const timer = window.setTimeout(() => {
      if (parsed) {
        setIntervalState(parsed);
      }
      setIntervalPrompt(null);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [intervalPrompt]);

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

        if (!silent) {
          setOlderCandlesBatch(null);
          setChartData(data);
        } else {
          setChartData((prev) => {
            if (
              !prev ||
              prev.symbol.toUpperCase() !== data.symbol.toUpperCase() ||
              prev.interval !== data.interval
            ) {
              return data;
            }
            const prevLast = prev.candles[prev.candles.length - 1];
            const nextLast = data.candles[data.candles.length - 1];
            if (
              prevLast &&
              nextLast &&
              prevLast.time === nextLast.time &&
              prevLast.close === nextLast.close &&
              prevLast.high === nextLast.high &&
              prevLast.low === nextLast.low &&
              prev.candles.length === data.candles.length &&
              prev.marketOpen === data.marketOpen
            ) {
              return prev;
            }
            const firstIncomingTime = data.candles[0]?.time ?? Infinity;
            const earlierKept = prev.candles.filter((c) => c.time < firstIncomingTime);
            return {
              ...data,
              candles:
                earlierKept.length > 0 ? [...earlierKept, ...data.candles] : data.candles,
            };
          });
        }
        setHasMoreHistory(Boolean(data.hasMoreHistory));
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
    if (
      !isAssetMarketOpenRef.current ||
      isReplayActiveRef.current ||
      isHistoricalJumpRef.current
    ) {
      return;
    }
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
    setHasMoreHistory(false);
    setLoadingMoreHistory(false);
    setOlderCandlesBatch(null);
    setReplayPhase('off');
    setReplayCutoffIndex(null);
    setIsHistoricalJump(false);
    setFocusTimeRequest(null);
    fetchActiveChart(false);
  }, [fetchActiveChart]);

  const handleJumpToDate = useCallback(
    async (targetSec: number): Promise<string | null> => {
      const targetSymbol = chartData?.symbol ?? activeSymbol;
      const currentCandles = chartData?.candles ?? [];

      if (
        !isHistoricalJumpRef.current &&
        currentCandles.length > 0 &&
        targetSec >= currentCandles[0].time &&
        targetSec <= currentCandles[currentCandles.length - 1].time
      ) {
        setFocusTimeRequest((prev) => ({ time: targetSec, nonce: (prev?.nonce ?? 0) + 1 }));
        return null;
      }

      try {
        const res = await fetch(
          `/api/market/jump-to-date?symbol=${encodeURIComponent(
            targetSymbol
          )}&interval=${encodeURIComponent(interval)}&target=${encodeURIComponent(
            String(targetSec)
          )}`
        );
        const data = (await res.json()) as {
          candles?: OhlcvCandle[];
          hasMore?: boolean;
          error?: string;
        };
        if (!res.ok || data.error || !Array.isArray(data.candles) || data.candles.length === 0) {
          return (
            data.error ||
            'No historical data available for this date on the selected timeframe.'
          );
        }

        setReplayPhase('off');
        setReplayCutoffIndex(null);
        setOlderCandlesBatch(null);
        setIsHistoricalJump(true);
        setHasMoreHistory(Boolean(data.hasMore));
        setChartData((prev) =>
          prev
            ? {
                ...prev,
                candles: data.candles!,
                hasMoreHistory: Boolean(data.hasMore),
              }
            : prev
        );
        setFocusTimeRequest((prev) => ({ time: targetSec, nonce: (prev?.nonce ?? 0) + 1 }));
        return null;
      } catch {
        return 'Unable to fetch historical data for that date.';
      }
    },
    [chartData, activeSymbol, interval]
  );

  const handleRestoreLiveFromJump = useCallback(() => {
    setIsHistoricalJump(false);
    setFocusTimeRequest(null);
    fetchActiveChart(false);
  }, [fetchActiveChart]);

  const totalCandles = chartData?.candles.length ?? 0;
  const isReplayActive = replayPhase !== 'off';
  const isReplayCutActive = replayPhase === 'paused' || replayPhase === 'playing';

  // Auto-advance Bar Replay playback
  useEffect(() => {
    if (replayPhase !== 'playing' || totalCandles < 2) return;
    const timer = window.setInterval(() => {
      setReplayCutoffIndex((prev) => {
        const current = prev ?? totalCandles - 1;
        if (current >= totalCandles - 1) {
          setReplayPhase('paused');
          return totalCandles - 1;
        }
        const next = current + 1;
        if (next >= totalCandles - 1) {
          setReplayPhase('paused');
        }
        return next;
      });
    }, replaySpeedMs);
    return () => window.clearInterval(timer);
  }, [replayPhase, replaySpeedMs, totalCandles]);

  // Esc key cancels Bar Replay bar selection cleanly
  useEffect(() => {
    if (replayPhase !== 'selecting') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setReplayPhase((prev) =>
          prev === 'selecting' ? (replayCutoffIndex !== null ? 'paused' : 'off') : prev
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [replayPhase, replayCutoffIndex]);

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

  // Real-time SSE tick stream for the active symbol & timeframe (skipped when market is closed)
  useEffect(() => {
    if (!liveStreaming || !isAssetMarketOpen) return;

    const streamUrl = `/api/market/stream?symbol=${encodeURIComponent(
      activeSymbol
    )}&interval=${encodeURIComponent(interval)}`;
    const es = new EventSource(streamUrl);

    es.onmessage = (event) => {
      try {
        const tick = JSON.parse(event.data) as LiveTickEvent;
        if (!tick) return;
        if (tick.marketOpen === false) {
          setLatestTick(tick);
          return;
        }
        if (typeof tick.price !== 'number') return;
        setLatestTick(tick);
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
  }, [liveStreaming, isAssetMarketOpen, activeSymbol, interval, fetchWatchlistQuotes]);

  const toggleIndicator = (id: IndicatorId) => {
    setActiveIndicators((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleAddPriceLevel = useCallback(
    (price: number) => {
      const targetSymbol = chartData?.symbol ?? activeSymbol;
      setPriceLevels((prev) => {
        const existingForSymbol = prev.filter(
          (l) => l.symbol.toUpperCase() === targetSymbol.toUpperCase()
        );
        if (existingForSymbol.some((l) => Math.abs(l.price - price) < 1e-8)) {
          return prev;
        }
        const label =
          existingForSymbol.length === 0 ? 'Level' : `Level ${existingForSymbol.length + 1}`;
        return [
          ...prev,
          {
            id: `lvl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            symbol: targetSymbol,
            price,
            label,
            color: '#F59E0B',
          },
        ];
      });
    },
    [chartData?.symbol, activeSymbol]
  );

  const handleRemovePriceLevel = useCallback((id: string) => {
    setPriceLevels((prev) => prev.filter((l) => l.id !== id));
  }, []);

  const handleClearPriceLevels = useCallback(() => {
    const targetSymbol = (chartData?.symbol ?? activeSymbol).toUpperCase();
    setPriceLevels((prev) => prev.filter((l) => l.symbol.toUpperCase() !== targetSymbol));
  }, [chartData?.symbol, activeSymbol]);

  const handleAddToWatchlist = (symbol: string) => {
    setWatchlist((prev) =>
      prev.some((s) => s.toUpperCase() === symbol.toUpperCase()) ? prev : [symbol, ...prev]
    );
  };

  const handleRemoveFromWatchlist = (symbol: string) => {
    setWatchlist((prev) => prev.filter((s) => s.toUpperCase() !== symbol.toUpperCase()));
  };

  const handleCloseAssetTab = (symbolToClose: string) => {
    const idx = assetTabs.findIndex(
      (t) => t.symbol.toUpperCase() === symbolToClose.toUpperCase()
    );
    if (idx === -1) return;
    if (assetTabs.length <= 1) {
      setSearchMode('switch');
      setSearchInitialQuery('');
      setSearchOpen(true);
      return;
    }
    const nextTabs = assetTabs.filter((_, i) => i !== idx);
    setAssetTabs(nextTabs);
    if (
      activeSymbol.toUpperCase() === symbolToClose.toUpperCase() &&
      nextTabs.length > 0
    ) {
      const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)];
      if (fallback) setActiveSymbol(fallback.symbol);
    }
  };

  const handleSwitchSymbol = useCallback(
    (sym: string, displayLabel?: string) => {
      const cleanLabel = (displayLabel && displayLabel.trim()) || sym;
      setAssetTabs((prev) => {
        const existingIdx = prev.findIndex(
          (t) => t.symbol.toUpperCase() === sym.toUpperCase()
        );
        if (existingIdx >= 0) {
          if (displayLabel && prev[existingIdx].label !== cleanLabel) {
            return prev.map((t, i) =>
              i === existingIdx ? { ...t, label: cleanLabel } : t
            );
          }
          return prev;
        }
        const activeIdx = prev.findIndex(
          (t) => t.symbol.toUpperCase() === activeSymbol.toUpperCase()
        );
        if (activeIdx >= 0) {
          return prev.map((t, i) =>
            i === activeIdx ? { symbol: sym, label: cleanLabel } : t
          );
        }
        return [...prev, { symbol: sym, label: cleanLabel }];
      });
      setActiveSymbol(sym);
    },
    [activeSymbol]
  );

  const handleAddAssetTab = (symbol: string, displayLabel?: string) => {
    const label = (displayLabel && displayLabel.trim()) || symbol;
    setAssetTabs((prev) => {
      const exists = prev.some((t) => t.symbol.toUpperCase() === symbol.toUpperCase());
      if (exists) return prev;
      return [...prev, { symbol, label }];
    });
    setActiveSymbol(symbol);
  };

  // Keep activeSymbol represented in assetTabs and sync resolved display labels
  useEffect(() => {
    const resolvedDisplay =
      chartData && chartData.symbol.toUpperCase() === activeSymbol.toUpperCase()
        ? chartData.displaySymbol
        : undefined;
    setAssetTabs((prev) => {
      if (prev.length === 0) {
        return [{ symbol: activeSymbol, label: resolvedDisplay ?? activeSymbol }];
      }
      const matchIdx = prev.findIndex(
        (t) => t.symbol.toUpperCase() === activeSymbol.toUpperCase()
      );
      if (matchIdx === -1) {
        return [...prev, { symbol: activeSymbol, label: resolvedDisplay ?? activeSymbol }];
      }
      if (
        resolvedDisplay &&
        prev[matchIdx].label.toUpperCase() === prev[matchIdx].symbol.toUpperCase() &&
        prev[matchIdx].label !== resolvedDisplay
      ) {
        return prev.map((t, i) =>
          i === matchIdx ? { ...t, label: resolvedDisplay } : t
        );
      }
      return prev;
    });
  }, [activeSymbol, chartData]);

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

  const handleAddDrawing = useCallback(
    (drawing: ChartDrawing) => {
      commitDrawingsChange((prev) => [...prev, drawing]);
      setSelectedDrawingId(drawing.id);
    },
    [commitDrawingsChange]
  );

  const handleUpdateDrawing = useCallback(
    (updated: ChartDrawing) => {
      commitDrawingsChange((prev) =>
        prev.map((d) => (d.id === updated.id ? updated : d))
      );
    },
    [commitDrawingsChange]
  );

  const handleDeleteSelectedDrawing = useCallback(() => {
    if (!selectedDrawingId) return;
    commitDrawingsChange((prev) => prev.filter((d) => d.id !== selectedDrawingId));
    setSelectedDrawingId(null);
  }, [selectedDrawingId, commitDrawingsChange]);

  const handleClearDrawings = useCallback(() => {
    commitDrawingsChange((prev) =>
      prev.filter((d) => d.symbol.toUpperCase() !== activeDisplaySymbol.toUpperCase())
    );
    setSelectedDrawingId(null);
  }, [activeDisplaySymbol, commitDrawingsChange]);

  const handleSelectColor = useCallback(
    (color: string) => {
      setDrawingColor(color);
      if (selectedDrawingId) {
        commitDrawingsChange((prev) =>
          prev.map((d) => (d.id === selectedDrawingId ? { ...d, color } : d))
        );
      }
    },
    [selectedDrawingId, commitDrawingsChange]
  );

  const activeLayout = useMemo(
    () => (activeLayoutId ? savedLayouts.find((l) => l.id === activeLayoutId) ?? null : null),
    [savedLayouts, activeLayoutId]
  );

  const hasUnsavedChanges = useMemo(() => {
    if (!activeLayout) return false;
    const currentSym = (chartData?.symbol ?? activeSymbol).toUpperCase();
    if (currentSym !== activeLayout.symbol.toUpperCase()) return true;
    if (interval !== activeLayout.interval) return true;
    if (chartStyle !== activeLayout.chartStyle) return true;
    const curInd = [...activeIndicators].sort().join(',');
    const layInd = [...activeLayout.activeIndicators].sort().join(',');
    if (curInd !== layInd) return true;
    if (JSON.stringify(activeDrawings) !== JSON.stringify(activeLayout.drawings)) return true;
    if (JSON.stringify(activePriceLevels) !== JSON.stringify(activeLayout.priceLevels)) return true;
    if (activeLayout.settings) {
      const theme = activeLayout.settings.theme ?? DEFAULT_CHART_SETTINGS.theme;
      const normalizedLaySettings: ChartSettings = {
        ...DEFAULT_CHART_SETTINGS,
        ...activeLayout.settings,
        borderUpColor:
          activeLayout.settings.borderUpColor ??
          activeLayout.settings.upCandleColor ??
          DEFAULT_CHART_SETTINGS.borderUpColor,
        borderDownColor:
          activeLayout.settings.borderDownColor ??
          activeLayout.settings.downCandleColor ??
          DEFAULT_CHART_SETTINGS.borderDownColor,
        showBorders:
          typeof activeLayout.settings.showBorders === 'boolean'
            ? activeLayout.settings.showBorders
            : DEFAULT_CHART_SETTINGS.showBorders,
        legendTextColor:
          activeLayout.settings.legendTextColor ??
          LAYOUT_THEME_PRESETS[theme]?.legendTextColor ??
          DEFAULT_CHART_SETTINGS.legendTextColor,
        legendUseCandleColors:
          typeof activeLayout.settings.legendUseCandleColors === 'boolean'
            ? activeLayout.settings.legendUseCandleColors
            : DEFAULT_CHART_SETTINGS.legendUseCandleColors,
      };
      if (JSON.stringify(chartSettings) !== JSON.stringify(normalizedLaySettings)) return true;
    }
    return false;
  }, [
    activeLayout,
    chartData?.symbol,
    activeSymbol,
    interval,
    chartStyle,
    activeIndicators,
    activeDrawings,
    activePriceLevels,
    chartSettings,
  ]);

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
      setActiveLayoutId(newLayout.id);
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
      setActiveLayoutId(layoutId);
      setLayoutSaveFeedback(true);
      window.setTimeout(() => setLayoutSaveFeedback(false), 1800);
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

  const handleLoadLayout = useCallback(
    (layout: SavedChartLayout) => {
      const restoredDrawings = layout.drawings.map((d) => ({
        ...d,
        symbol: layout.symbol,
        points: d.points.map((p) => ({ ...p })),
      }));
      const restoredLevels = layout.priceLevels.map((l) => ({
        ...l,
        symbol: layout.symbol,
      }));

      commitDrawingsChange((prev) => [
        ...prev.filter((d) => d.symbol.toUpperCase() !== layout.symbol.toUpperCase()),
        ...restoredDrawings,
      ]);
      setPriceLevels((prev) => [
        ...prev.filter((l) => l.symbol.toUpperCase() !== layout.symbol.toUpperCase()),
        ...restoredLevels,
      ]);
      handleSwitchSymbol(layout.symbol, layout.displaySymbol);
      setIntervalState(layout.interval);
      setChartStyle(layout.chartStyle);
      setActiveIndicators([...layout.activeIndicators]);
      if (layout.settings) {
        const theme = layout.settings.theme ?? DEFAULT_CHART_SETTINGS.theme;
        setChartSettings({
          ...DEFAULT_CHART_SETTINGS,
          ...layout.settings,
          borderUpColor:
            layout.settings.borderUpColor ??
            layout.settings.upCandleColor ??
            DEFAULT_CHART_SETTINGS.borderUpColor,
          borderDownColor:
            layout.settings.borderDownColor ??
            layout.settings.downCandleColor ??
            DEFAULT_CHART_SETTINGS.borderDownColor,
          showBorders:
            typeof layout.settings.showBorders === 'boolean'
              ? layout.settings.showBorders
              : DEFAULT_CHART_SETTINGS.showBorders,
          legendTextColor:
            layout.settings.legendTextColor ??
            LAYOUT_THEME_PRESETS[theme]?.legendTextColor ??
            DEFAULT_CHART_SETTINGS.legendTextColor,
          legendUseCandleColors:
            typeof layout.settings.legendUseCandleColors === 'boolean'
              ? layout.settings.legendUseCandleColors
              : DEFAULT_CHART_SETTINGS.legendUseCandleColors,
        });
      }
      setActiveLayoutId(layout.id);
      setActiveTool('cursor');
      setSelectedDrawingId(null);
    },
    [commitDrawingsChange, handleSwitchSymbol]
  );

  const handleDeleteLayout = useCallback(
    (layoutId: string) => {
      setSavedLayouts((prev) => prev.filter((l) => l.id !== layoutId));
      if (activeLayoutId === layoutId) {
        setActiveLayoutId(null);
      }
    },
    [activeLayoutId]
  );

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
      commitDrawingsChange((prev) => prev.filter((d) => d.id !== drawingId));
      if (selectedDrawingId === drawingId) {
        setSelectedDrawingId(null);
      }
    },
    [selectedDrawingId, commitDrawingsChange]
  );

  const isLightTheme = chartSettings.theme === 'light';
  const isMidnightTheme = chartSettings.theme === 'midnight';
  const uiUpColor = isLightTheme ? '#089981' : '#26A69A';
  const uiDownColor = isLightTheme ? '#F23645' : '#EF5350';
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

  const ghostBtn = isLightTheme
    ? 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
    : 'text-slate-300 hover:bg-[#1E222D] hover:text-white';
  const ghostActive = isLightTheme
    ? 'bg-teal-50 text-teal-700'
    : 'bg-teal-500/15 text-teal-300';
  const dividerCls = `h-4 w-px shrink-0 ${
    isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'
  }`;
  const activeStyleObj =
    CHART_STYLES.find((s) => s.id === chartStyle) ?? CHART_STYLES[0];
  const ActiveStyleIcon = activeStyleObj.icon;

  const activeQuote = quotes.find(
    (q) =>
      q.symbol.toUpperCase() === activeSymbol.toUpperCase() ||
      q.querySymbol.toUpperCase() === activeSymbol.toUpperCase()
  );
  const lastLoadedCandle = chartData?.candles[chartData.candles.length - 1];
  const liveTickMatchesActive = Boolean(
    latestTick &&
      chartData &&
      latestTick.symbol.toUpperCase() === chartData.symbol.toUpperCase() &&
      typeof latestTick.price === 'number'
  );
  const mobilePriceValue = liveTickMatchesActive
    ? latestTick!.price!
    : chartData?.price ?? lastLoadedCandle?.close ?? activeQuote?.price ?? null;
  const mobilePrevBase =
    chartData?.previousClose && chartData.previousClose > 0
      ? chartData.previousClose
      : lastLoadedCandle?.open ?? null;
  const mobileChangePercent =
    mobilePriceValue !== null && mobilePrevBase && mobilePrevBase > 0
      ? ((mobilePriceValue - mobilePrevBase) / mobilePrevBase) * 100
      : chartData?.changePercent ?? activeQuote?.changePercent ?? null;
  const mobilePriceAssetClass =
    chartData?.assetClass ?? activeQuote?.assetClass ?? inferAssetClass(activeSymbol);

  return (
    <div
      className={`flex h-screen flex-col overflow-hidden ${shellBg} ${
        isLightTheme ? 'theme-light' : ''
      }`}
    >
      {/* Main Chart Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left / Center Chart Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Single-Row Workspace Toolbar (Desktop full bar; Mobile/Tablet tabs + live price only) */}
          <header
            className={`relative z-30 flex h-11 shrink-0 items-center justify-between gap-2 border-b px-2.5 lg:px-3 ${chromeBg}`}
          >
            {/* Left Group: Brand + Tabs + Desktop Controls */}
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <div className="hidden shrink-0 items-center gap-1.5 pr-1 lg:flex" title="Ledgerline">
                <svg
                  viewBox="0 0 24 24"
                  className={`h-4 w-4 ${isLightTheme ? 'text-teal-600' : 'text-teal-400'}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  aria-hidden="true"
                >
                  <path d="M5 17V9M10 17V5M15 17v-6M20 17V7" strokeLinecap="round" />
                </svg>
                <span
                  className={`hidden font-display text-xs font-bold tracking-tight md:inline ${
                    isLightTheme ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  Ledgerline
                </span>
              </div>

              {/* Unified Asset Tabs + Add Tab (+) */}
              <div className="flex min-w-0 flex-1 items-center gap-1 lg:flex-initial">
                <nav
                  aria-label="Asset Tabs"
                  className="toolbar-scroll flex min-w-0 max-w-full items-center gap-1 overflow-x-auto lg:max-w-[320px] xl:max-w-[420px]"
                >
                  {assetTabs.map((item) => {
                    const isActive = activeSymbol.toUpperCase() === item.symbol.toUpperCase();
                    const tabLabel =
                      isActive &&
                      chartData &&
                      chartData.symbol.toUpperCase() === item.symbol.toUpperCase()
                        ? chartData.displaySymbol ?? item.label
                        : item.label;
                    return (
                      <div
                        key={item.symbol}
                        className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md pl-2 pr-1 text-xs transition-colors ${
                          isActive
                            ? isLightTheme
                              ? 'bg-slate-100 font-bold text-slate-900 hover:bg-slate-200/80'
                              : 'bg-[#1E222D] font-bold text-white hover:bg-[#2A2E39]'
                            : isLightTheme
                            ? 'font-semibold text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                            : 'font-semibold text-slate-400 hover:bg-[#1E222D]/75 hover:text-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isActive) {
                              setSearchMode('switch');
                              setSearchInitialQuery('');
                              setSearchOpen(true);
                            } else {
                              setActiveSymbol(item.symbol);
                            }
                          }}
                          title={
                            isActive
                              ? 'Search or change symbol (Ctrl/Cmd+K or type any asset)'
                              : `Switch to ${tabLabel}`
                          }
                          className="inline-flex h-full items-center whitespace-nowrap"
                        >
                          <span>{tabLabel}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCloseAssetTab(item.symbol);
                          }}
                          title={
                            assetTabs.length > 1
                              ? `Close ${tabLabel} tab`
                              : `Change ${tabLabel} symbol`
                          }
                          aria-label={
                            assetTabs.length > 1
                              ? `Close ${tabLabel} tab`
                              : `Change ${tabLabel} symbol`
                          }
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors ${
                            isActive
                              ? isLightTheme
                                ? 'text-slate-500 hover:bg-slate-300/70 hover:text-slate-900'
                                : 'text-slate-400 hover:bg-[#363C4E] hover:text-white'
                              : isLightTheme
                              ? 'text-slate-400 hover:bg-slate-200 hover:text-slate-900'
                              : 'text-slate-500 hover:bg-[#2A2E39] hover:text-white'
                          }`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </nav>

                {/* Add Tab (+) */}
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('add-tab');
                    setSearchInitialQuery('');
                    setSearchOpen(true);
                  }}
                  title="Open asset in new tab"
                  aria-label="Open asset in new tab"
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${ghostBtn}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Desktop-only Toolbar Controls */}
              <div className="hidden items-center gap-1.5 lg:flex">
                <div className={dividerCls} />

                  {/* Timeframe Dropdown */}
                  <div ref={intervalMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIntervalMenuOpen((v) => !v);
                        setChartStyleMenuOpen(false);
                        setIndicatorsMenuOpen(false);
                      }}
                      aria-haspopup="menu"
                      aria-expanded={intervalMenuOpen}
                      title="Change Timeframe (or type number on keyboard)"
                      className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 font-mono text-xs font-semibold transition-colors ${
                        intervalMenuOpen ? ghostActive : ghostBtn
                      }`}
                    >
                      <span>{interval}</span>
                      <ChevronDown className="h-3 w-3 opacity-60" />
                    </button>

                    {intervalMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Chart Timeframe"
                        className={`absolute top-full left-0 z-40 mt-1.5 w-40 rounded-lg border p-1 shadow-xl backdrop-blur-sm ${
                          isLightTheme
                            ? 'border-slate-200 bg-white text-slate-800'
                            : 'border-[#2A2E39] bg-[#131722] text-slate-100'
                        }`}
                      >
                        {INTERVALS.map((tf) => {
                          const selected = interval === tf.id;
                          return (
                            <button
                              key={tf.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              onClick={() => {
                                setIntervalState(tf.id);
                                setIntervalMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                                selected
                                  ? isLightTheme
                                    ? 'bg-teal-50 text-teal-700'
                                    : 'bg-teal-500/15 text-teal-300'
                                  : isLightTheme
                                  ? 'text-slate-700 hover:bg-slate-100'
                                  : 'text-slate-300 hover:bg-[#1E222D] hover:text-white'
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                <span className="w-7 font-mono text-[11px] font-semibold">{tf.id}</span>
                                <span className="text-[11px] opacity-80">{tf.label}</span>
                              </span>
                              {selected && <Check className="h-3.5 w-3.5 text-teal-500" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className={dividerCls} />

                  {/* Chart Style Dropdown */}
                  <div ref={chartStyleMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setChartStyleMenuOpen((v) => !v);
                        setIntervalMenuOpen(false);
                        setIndicatorsMenuOpen(false);
                      }}
                      aria-haspopup="menu"
                      aria-expanded={chartStyleMenuOpen}
                      title={`Chart Type: ${activeStyleObj.label}`}
                      className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors ${
                        chartStyleMenuOpen ? ghostActive : ghostBtn
                      }`}
                    >
                      <ActiveStyleIcon className="h-4 w-4" />
                      <ChevronDown className="h-3 w-3 opacity-60" />
                    </button>

                    {chartStyleMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Chart Type"
                        className={`absolute top-full left-0 z-40 mt-1.5 w-40 rounded-lg border p-1 shadow-xl backdrop-blur-sm ${
                          isLightTheme
                            ? 'border-slate-200 bg-white text-slate-800'
                            : 'border-[#2A2E39] bg-[#131722] text-slate-100'
                        }`}
                      >
                        {CHART_STYLES.map((style) => {
                          const Icon = style.icon;
                          const selected = chartStyle === style.id;
                          return (
                            <button
                              key={style.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              onClick={() => {
                                setChartStyle(style.id);
                                setChartStyleMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                                selected
                                  ? isLightTheme
                                    ? 'bg-teal-50 text-teal-700'
                                    : 'bg-teal-500/15 text-teal-300'
                                  : isLightTheme
                                  ? 'text-slate-700 hover:bg-slate-100'
                                  : 'text-slate-300 hover:bg-[#1E222D] hover:text-white'
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                <Icon className="h-3.5 w-3.5" />
                                <span>{style.label}</span>
                              </span>
                              {selected && <Check className="h-3.5 w-3.5 text-teal-500" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className={dividerCls} />

                  {/* Indicators Dropdown */}
                  <div ref={indicatorsMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIndicatorsMenuOpen((v) => !v);
                        setIntervalMenuOpen(false);
                        setChartStyleMenuOpen(false);
                      }}
                      aria-haspopup="menu"
                      aria-expanded={indicatorsMenuOpen}
                      title="Select Chart Indicators"
                      className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors ${
                        activeIndicators.length > 0 || indicatorsMenuOpen ? ghostActive : ghostBtn
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">
                        Indicators
                        {activeIndicators.length > 0 ? ` (${activeIndicators.length})` : ''}
                      </span>
                      <ChevronDown className="h-3 w-3 opacity-60" />
                    </button>

                    {indicatorsMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Chart Indicators"
                        className={`absolute top-full left-0 z-40 mt-1.5 w-56 rounded-lg border p-1.5 shadow-xl backdrop-blur-sm ${
                          isLightTheme
                            ? 'border-slate-200 bg-white text-slate-800'
                            : 'border-[#2A2E39] bg-[#131722] text-slate-100'
                        }`}
                      >
                        <div
                          className={`mb-1 flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                            isLightTheme ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          <span>Indicators</span>
                          {activeIndicators.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setActiveIndicators([])}
                              className="text-[10px] font-medium normal-case text-teal-500 hover:text-teal-400"
                            >
                              Clear all
                            </button>
                          )}
                        </div>
                        {INDICATORS.map((ind) => {
                          const active = activeIndicators.includes(ind.id);
                          return (
                            <button
                              key={ind.id}
                              type="button"
                              role="menuitemcheckbox"
                              aria-checked={active}
                              onClick={() => toggleIndicator(ind.id)}
                              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                                active
                                  ? isLightTheme
                                    ? 'bg-teal-50 text-teal-700'
                                    : 'bg-teal-500/15 text-teal-300'
                                  : isLightTheme
                                  ? 'text-slate-700 hover:bg-slate-100'
                                  : 'text-slate-300 hover:bg-[#1E222D] hover:text-white'
                              }`}
                            >
                              <span>{ind.fullLabel}</span>
                              <span
                                className={`flex h-4 w-4 items-center justify-center rounded border ${
                                  active
                                    ? 'border-teal-500 bg-teal-600 text-white'
                                    : isLightTheme
                                    ? 'border-slate-300 bg-white'
                                    : 'border-[#333947] bg-[#0F131A]'
                                }`}
                              >
                                {active && <Check className="h-3 w-3" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Bar Replay */}
                  <button
                    type="button"
                    disabled={totalCandles < 3}
                    onClick={() => {
                      setIntervalMenuOpen(false);
                      setChartStyleMenuOpen(false);
                      setIndicatorsMenuOpen(false);
                      if (replayPhase === 'off') {
                        setActiveTool('cursor');
                        setSelectedDrawingId(null);
                        setReplayPhase('selecting');
                      } else {
                        setReplayPhase('off');
                        setReplayCutoffIndex(null);
                      }
                    }}
                    className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      isReplayActive ? ghostActive : ghostBtn
                    }`}
                    title={
                      isReplayActive
                        ? 'Exit Bar Replay and return to live market'
                        : 'Bar Replay: Rewind chart to any historical candle and play bar-by-bar'
                    }
                  >
                    <Rewind className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Replay</span>
                  </button>

                  <div className={dividerCls} />

                  {/* Drawing Undo / Redo */}
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={handleUndoDrawings}
                      disabled={historyCounts.undo === 0}
                      title="Undo drawing change (Ctrl+Z)"
                      aria-label="Undo drawing change"
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${ghostBtn}`}
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleRedoDrawings}
                      disabled={historyCounts.redo === 0}
                      title="Redo drawing change (Ctrl+Y)"
                      aria-label="Redo drawing change"
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${ghostBtn}`}
                    >
                      <Redo2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                </div>

                {/* Mobile/Tablet Right Group: Live Price + Change % */}
                {mobilePriceValue !== null && (
                  <div className="flex shrink-0 items-baseline gap-1.5 pl-1 font-mono tabular-nums lg:hidden">
                    <span
                      className="text-xs font-bold"
                      style={{ color: isLightTheme ? '#0F172A' : '#F8FAFC' }}
                    >
                      {formatMarketPrice(
                        mobilePriceValue,
                        mobilePriceAssetClass,
                        chartData?.symbol ?? activeSymbol
                      )}
                    </span>
                    {mobileChangePercent !== null && (
                      <span
                        className="text-[11px] font-semibold"
                        style={{ color: mobileChangePercent >= 0 ? uiUpColor : uiDownColor }}
                      >
                        {mobileChangePercent >= 0 ? '+' : ''}
                        {mobileChangePercent.toFixed(2)}%
                      </span>
                    )}
                  </div>
                )}

                {/* Desktop Right Group: Live Status + Save Layout + Icon-only Fullscreen + Watchlist */}
                <div className="hidden shrink-0 items-center gap-1.5 lg:flex">
                  {!isAssetMarketOpen ? (
                    <div
                      className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium ${
                        isLightTheme ? 'text-amber-700 bg-amber-50' : 'text-amber-300 bg-amber-500/10'
                      }`}
                      title="Market is closed (weekend or off-hours) — live API fetching paused"
                    >
                      <Clock className="h-3 w-3" />
                      <span className="hidden sm:inline">Closed</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLiveStreaming((v) => !v)}
                      className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition-colors ${
                        liveStreaming
                          ? isLightTheme
                            ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100/80'
                            : 'text-[#26A69A] bg-[#26A69A]/12 hover:bg-[#26A69A]/20'
                          : ghostBtn
                      }`}
                      title="Toggle real-time tick-by-tick market stream"
                    >
                      <Activity className="h-3 w-3" />
                      <span className="hidden sm:inline">{liveStreaming ? 'Live' : 'Paused'}</span>
                    </button>
                  )}

                  <div className={dividerCls} />

                  {/* Save Layout + Direct Save Changes */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setLayoutsOpen((v) => !v)}
                      className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors ${
                        layoutsOpen || activeLayout ? ghostActive : ghostBtn
                      }`}
                      title={
                        activeLayout
                          ? `Active layout: ${activeLayout.name} (click to manage layouts & drawings)`
                          : 'Save layout and inspect previous drawings'
                      }
                    >
                      <Layers className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden max-w-[115px] truncate sm:inline">
                        {activeLayout
                          ? activeLayout.name
                          : `Save${savedLayouts.length > 0 ? ` (${savedLayouts.length})` : ''}`}
                      </span>
                      {activeLayout && hasUnsavedChanges && (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                          title="Unsaved changes"
                        />
                      )}
                    </button>

                    {activeLayout && (
                      <button
                        type="button"
                        onClick={() => handleUpdateLayout(activeLayout.id)}
                        title={`Save changes to "${activeLayout.name}"`}
                        className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition-colors ${
                          layoutSaveFeedback
                            ? 'bg-emerald-600 text-white'
                            : hasUnsavedChanges
                            ? 'bg-teal-600 text-white hover:bg-teal-500'
                            : ghostBtn
                        }`}
                      >
                        {layoutSaveFeedback ? (
                          <>
                            <Check className="h-3 w-3" />
                            <span className="hidden md:inline">Saved</span>
                          </>
                        ) : (
                          <>
                            <Save className="h-3 w-3" />
                            <span className="hidden md:inline">Save</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className={dividerCls} />

                  {/* Icon-only Fullscreen */}
                  <button
                    type="button"
                    onClick={handleToggleFullscreen}
                    aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                    title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                      isFullscreen ? ghostActive : ghostBtn
                    }`}
                  >
                    {isFullscreen ? (
                      <Minimize className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {/* Watchlist Toggle */}
                  <button
                    type="button"
                    onClick={() => setWatchlistOpen((v) => !v)}
                    aria-label={watchlistOpen ? 'Close Market Watchlist' : 'Open Market Watchlist'}
                    title={watchlistOpen ? 'Close Market Watchlist' : 'Open Market Watchlist'}
                    className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors ${
                      watchlistOpen ? ghostActive : ghostBtn
                    }`}
                  >
                    {watchlistOpen ? (
                      <PanelRightClose className="h-3.5 w-3.5" />
                    ) : (
                      <PanelRightOpen className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden lg:inline">Watchlist</span>
                  </button>
                </div>
              </header>

          {/* Bar Replay Control Strip */}
          {isReplayActive && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-1.5 text-xs ${chromeBg}`}
            >
              {replayPhase === 'selecting' ? (
                <>
                  <div className="flex items-center gap-2">
                    <Scissors className="h-3.5 w-3.5 text-teal-500" />
                    <span className="font-medium">Bar Replay</span>
                    <span className="text-slate-500">·</span>
                    <span className={isLightTheme ? 'text-slate-600' : 'text-slate-300'}>
                      Click any candle on the chart to cut history and start playback
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={totalCandles < 3}
                      onClick={() => {
                        const idx = Math.max(1, totalCandles - 50);
                        setReplayCutoffIndex(idx);
                        setReplayPhase('paused');
                      }}
                      className={`whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${borderBtnIdle}`}
                    >
                      Last 50 Bars
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (replayCutoffIndex !== null) {
                          setReplayPhase('paused');
                        } else {
                          setReplayPhase('off');
                        }
                      }}
                      className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${borderBtnIdle}`}
                    >
                      <X className="h-3 w-3" />
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReplayPhase('selecting');
                        setActiveTool('cursor');
                      }}
                      title="Pick a different candle on the chart"
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${borderBtnIdle}`}
                    >
                      <Scissors className="h-3.5 w-3.5 text-teal-500" />
                      <span>Select Bar</span>
                    </button>

                    <div className={`flex items-center rounded-md p-0.5 ${segmentBg}`}>
                      <button
                        type="button"
                        disabled={(replayCutoffIndex ?? 1) <= 1}
                        onClick={() => {
                          setReplayPhase('paused');
                          setReplayCutoffIndex((prev) => Math.max(1, (prev ?? totalCandles - 1) - 1));
                        }}
                        title="Step back 1 bar"
                        aria-label="Step back 1 bar"
                        className={`rounded p-1 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${inactiveTabClass}`}
                      >
                        <SkipBack className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (replayPhase === 'playing') {
                            setReplayPhase('paused');
                          } else {
                            if ((replayCutoffIndex ?? totalCandles - 1) >= totalCandles - 1) {
                              setReplayCutoffIndex(Math.max(1, totalCandles - 50));
                            }
                            setReplayPhase('playing');
                          }
                        }}
                        title={replayPhase === 'playing' ? 'Pause replay' : 'Play bar replay'}
                        aria-label={replayPhase === 'playing' ? 'Pause replay' : 'Play bar replay'}
                        className="mx-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-teal-500"
                      >
                        {replayPhase === 'playing' ? (
                          <>
                            <Pause className="h-3 w-3" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" />
                            <span>Play</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={(replayCutoffIndex ?? totalCandles - 1) >= totalCandles - 1}
                        onClick={() => {
                          setReplayPhase('paused');
                          setReplayCutoffIndex((prev) =>
                            Math.min(totalCandles - 1, (prev ?? totalCandles - 1) + 1)
                          );
                        }}
                        title="Step forward 1 bar"
                        aria-label="Step forward 1 bar"
                        className={`rounded p-1 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${inactiveTabClass}`}
                      >
                        <SkipForward className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Playback Speed */}
                    <div className={`flex items-center rounded-md p-0.5 ${segmentBg}`}>
                      {[
                        { label: '0.5x', ms: 1600 },
                        { label: '1x', ms: 800 },
                        { label: '2x', ms: 400 },
                        { label: '5x', ms: 180 },
                      ].map((spd) => (
                        <button
                          key={spd.label}
                          type="button"
                          onClick={() => setReplaySpeedMs(spd.ms)}
                          className={`whitespace-nowrap rounded px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                            replaySpeedMs === spd.ms ? activeTabClass : inactiveTabClass
                          }`}
                        >
                          {spd.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
                    <input
                      type="range"
                      min={1}
                      max={Math.max(1, totalCandles - 1)}
                      value={replayCutoffIndex ?? Math.max(1, totalCandles - 1)}
                      onChange={(e) => {
                        setReplayPhase('paused');
                        setReplayCutoffIndex(Number(e.target.value));
                      }}
                      aria-label="Replay bar position"
                      className="h-1.5 w-36 cursor-pointer accent-teal-500 sm:w-52"
                    />
                    {(() => {
                      const idx = replayCutoffIndex ?? Math.max(0, totalCandles - 1);
                      const curBar = chartData?.candles[idx];
                      const tzOpt = getTimezoneOption(chartSettings.timezone);
                      const timeStr = curBar
                        ? new Intl.DateTimeFormat('en-GB', {
                            timeZone: tzOpt.id,
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                            hourCycle: 'h23',
                          }).format(new Date(curBar.time * 1000))
                        : '';
                      return (
                        <span
                          className={`whitespace-nowrap font-mono text-[11px] tabular-nums ${
                            isLightTheme ? 'text-slate-600' : 'text-slate-300'
                          }`}
                        >
                          Bar {idx + 1} / {totalCandles}
                          {timeStr ? ` · ${timeStr} ${tzOpt.shortLabel}` : ''}
                        </span>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => {
                        setReplayPhase('off');
                        setReplayCutoffIndex(null);
                      }}
                      title="Exit Bar Replay and restore live chart"
                      className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${borderBtnIdle}`}
                    >
                      <X className="h-3 w-3" />
                      <span>Exit</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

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
              canUndo={historyCounts.undo > 0}
              canRedo={historyCounts.redo > 0}
              isLightTheme={isLightTheme}
              onSelectTool={(tool) => {
                setActiveTool(tool);
                if (tool !== 'cursor') setSelectedDrawingId(null);
              }}
              onSelectColor={handleSelectColor}
              onDeleteSelected={handleDeleteSelectedDrawing}
              onUndoLast={handleUndoDrawings}
              onRedo={handleRedoDrawings}
              onClearAll={handleClearDrawings}
            />
            <div className="relative min-w-0 flex-1">
              {chartError && !chartData ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                  <p className={`text-sm font-semibold ${isLightTheme ? 'text-slate-800' : 'text-slate-100'}`}>
                    No data available in free chart
                  </p>
                  <p className="max-w-md text-xs text-red-500">{chartError}</p>
                  <button
                    type="button"
                    onClick={() => fetchActiveChart(false)}
                    className={`mt-2 rounded-lg border px-4 py-2 text-xs font-medium ${borderBtnIdle}`}
                  >
                    Retry Live Feed
                  </button>
                </div>
              ) : (
                <TradingChart
                  symbol={chartData?.symbol ?? activeSymbol}
                  displaySymbol={chartData?.displaySymbol ?? activeSymbol}
                  assetName={chartData?.name}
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
                  latestTick={isReplayActive || isHistoricalJump ? null : latestTick}
                  liveStreaming={isReplayActive || isHistoricalJump ? false : liveStreaming}
                  marketOpen={isAssetMarketOpen}
                  loading={chartLoading}
                  onAddPriceLevel={handleAddPriceLevel}
                  onRemovePriceLevel={handleRemovePriceLevel}
                  onClearPriceLevels={handleClearPriceLevels}
                  onDeleteDrawingById={handleDeleteDrawingById}
                  onClearDrawings={handleClearDrawings}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onRefresh={() => {
                    fetchActiveChart(false);
                    fetchWatchlistQuotes();
                  }}
                  onRequestSilentRefresh={handleRequestSilentRefresh}
                  focusDrawingRequest={focusDrawingRequest}
                  focusTimeRequest={focusTimeRequest}
                  isHistoricalJump={isHistoricalJump}
                  onOpenGoToDate={() => setGoToDateOpen(true)}
                  onJumpToLatest={handleRestoreLiveFromJump}
                  isReplayMode={isReplayCutActive}
                  replaySelecting={replayPhase === 'selecting'}
                  replayCutoffIndex={isReplayCutActive ? replayCutoffIndex : null}
                  onSelectReplayCutoff={(idx) => {
                    setReplayCutoffIndex(idx);
                    setReplayPhase('paused');
                  }}
                  onCancelReplaySelect={() => {
                    setReplayPhase(replayCutoffIndex !== null ? 'paused' : 'off');
                  }}
                />
              )}

              <SavedLayoutsDrawer
                isOpen={layoutsOpen}
                activeLayoutId={activeLayout?.id ?? null}
                hasUnsavedChanges={hasUnsavedChanges}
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
                onDetachActiveLayout={() => setActiveLayoutId(null)}
                onSelectAndFocusDrawing={handleSelectAndFocusDrawing}
                onDeleteDrawing={handleDeleteDrawingById}
                onRemovePriceLevel={handleRemovePriceLevel}
                onClearPriceLevels={handleClearPriceLevels}
              />

              {/* Quick Keyboard Timeframe Switcher HUD */}
              {intervalPrompt &&
                (() => {
                  const matchedInterval = parseIntervalQuery(intervalPrompt.query);
                  return (
                    <div
                      role="status"
                      aria-live="polite"
                      className={`fixed bottom-8 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border px-4 py-2.5 shadow-2xl backdrop-blur-md ${
                        isLightTheme
                          ? 'border-slate-200 bg-white/95 text-slate-900'
                          : 'border-[#2A2E39] bg-[#131722]/95 text-white'
                      }`}
                    >
                      <div className="flex flex-col">
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wider ${
                            isLightTheme ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          Change Timeframe
                        </span>
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-lg font-bold tracking-tight tabular-nums">
                            {intervalPrompt.query}
                          </span>
                          <span
                            className={`font-mono text-xs ${
                              matchedInterval ? 'font-semibold text-teal-500' : 'text-slate-400'
                            }`}
                          >
                            {matchedInterval ? `→ ${matchedInterval}` : '1, 5, 15, 60 (1h), 4h, 1d, 1w'}
                          </span>
                        </div>
                      </div>
                      {matchedInterval && (
                        <button
                          type="button"
                          onClick={() => {
                            setIntervalState(matchedInterval);
                            setIntervalPrompt(null);
                          }}
                          className="rounded-md bg-teal-600 px-2.5 py-1 font-mono text-[11px] font-semibold text-white hover:bg-teal-500"
                        >
                          Enter ↵
                        </button>
                      )}
                    </div>
                  );
                })()}
            </div>
          </div>

          {/* Mobile & Tablet Bottom Control Bar (<1024px only; desktop unchanged) */}
          <nav
            aria-label="Mobile Chart Controls"
            className={`relative z-30 flex h-11 shrink-0 items-center border-t px-1.5 lg:hidden ${chromeBg}`}
          >
            {/* Upward Popovers (rendered outside scroll container so never clipped) */}
            {(intervalMenuOpen || chartStyleMenuOpen || indicatorsMenuOpen) && (
              <div
                ref={mobileBottomPopoverRef}
                className="pointer-events-none absolute right-2 bottom-full left-2 z-50 mb-1.5 flex items-end justify-start"
              >
                {intervalMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Chart Timeframe"
                    className={`pointer-events-auto w-44 rounded-lg border p-1 shadow-2xl backdrop-blur-sm ${
                      isLightTheme
                        ? 'border-slate-200 bg-white text-slate-800'
                        : 'border-[#2A2E39] bg-[#131722] text-slate-100'
                    }`}
                  >
                    {INTERVALS.map((tf) => {
                      const selected = interval === tf.id;
                      return (
                        <button
                          key={tf.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          onClick={() => {
                            setIntervalState(tf.id);
                            setIntervalMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                            selected
                              ? isLightTheme
                                ? 'bg-teal-50 text-teal-700'
                                : 'bg-teal-500/15 text-teal-300'
                              : isLightTheme
                              ? 'text-slate-700 hover:bg-slate-100'
                              : 'text-slate-300 hover:bg-[#1E222D] hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span className="w-7 font-mono text-[11px] font-semibold">{tf.id}</span>
                            <span className="text-[11px] opacity-80">{tf.label}</span>
                          </span>
                          {selected && <Check className="h-3.5 w-3.5 text-teal-500" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {chartStyleMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Chart Type"
                    className={`pointer-events-auto ml-10 w-44 rounded-lg border p-1 shadow-2xl backdrop-blur-sm ${
                      isLightTheme
                        ? 'border-slate-200 bg-white text-slate-800'
                        : 'border-[#2A2E39] bg-[#131722] text-slate-100'
                    }`}
                  >
                    {CHART_STYLES.map((style) => {
                      const Icon = style.icon;
                      const selected = chartStyle === style.id;
                      return (
                        <button
                          key={style.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          onClick={() => {
                            setChartStyle(style.id);
                            setChartStyleMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                            selected
                              ? isLightTheme
                                ? 'bg-teal-50 text-teal-700'
                                : 'bg-teal-500/15 text-teal-300'
                              : isLightTheme
                              ? 'text-slate-700 hover:bg-slate-100'
                              : 'text-slate-300 hover:bg-[#1E222D] hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Icon className="h-3.5 w-3.5" />
                            <span>{style.label}</span>
                          </span>
                          {selected && <Check className="h-3.5 w-3.5 text-teal-500" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {indicatorsMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Chart Indicators"
                    className={`pointer-events-auto ml-16 w-56 rounded-lg border p-1.5 shadow-2xl backdrop-blur-sm ${
                      isLightTheme
                        ? 'border-slate-200 bg-white text-slate-800'
                        : 'border-[#2A2E39] bg-[#131722] text-slate-100'
                    }`}
                  >
                    <div
                      className={`mb-1 flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                        isLightTheme ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      <span>Indicators</span>
                      {activeIndicators.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveIndicators([])}
                          className="text-[10px] font-medium normal-case text-teal-500 hover:text-teal-400"
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                    {INDICATORS.map((ind) => {
                      const active = activeIndicators.includes(ind.id);
                      return (
                        <button
                          key={ind.id}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={active}
                          onClick={() => toggleIndicator(ind.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                            active
                              ? isLightTheme
                                ? 'bg-teal-50 text-teal-700'
                                : 'bg-teal-500/15 text-teal-300'
                              : isLightTheme
                              ? 'text-slate-700 hover:bg-slate-100'
                              : 'text-slate-300 hover:bg-[#1E222D] hover:text-white'
                          }`}
                        >
                          <span>{ind.fullLabel}</span>
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded border ${
                              active
                                ? 'border-teal-500 bg-teal-600 text-white'
                                : isLightTheme
                                ? 'border-slate-300 bg-white'
                                : 'border-[#333947] bg-[#0F131A]'
                            }`}
                          >
                            {active && <Check className="h-3 w-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="toolbar-scroll flex min-w-0 flex-1 items-center justify-between gap-0.5 overflow-x-auto">
              <div className="flex shrink-0 items-center gap-0.5">
                {/* Timeframe */}
                <button
                  ref={mobileIntervalBtnRef}
                  type="button"
                  onClick={() => {
                    setIntervalMenuOpen((v) => !v);
                    setChartStyleMenuOpen(false);
                    setIndicatorsMenuOpen(false);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={intervalMenuOpen}
                  title="Change Timeframe"
                  className={`inline-flex h-8 items-center gap-0.5 whitespace-nowrap rounded-md px-1.5 font-mono text-xs font-semibold transition-colors ${
                    intervalMenuOpen ? ghostActive : ghostBtn
                  }`}
                >
                  <span>{interval}</span>
                  <ChevronDown className="h-3 w-3 opacity-60" />
                </button>

                {/* Chart Style */}
                <button
                  ref={mobileChartStyleBtnRef}
                  type="button"
                  onClick={() => {
                    setChartStyleMenuOpen((v) => !v);
                    setIntervalMenuOpen(false);
                    setIndicatorsMenuOpen(false);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={chartStyleMenuOpen}
                  title={`Chart Type: ${activeStyleObj.label}`}
                  className={`inline-flex h-8 items-center gap-0.5 whitespace-nowrap rounded-md px-1.5 text-xs font-medium transition-colors ${
                    chartStyleMenuOpen ? ghostActive : ghostBtn
                  }`}
                >
                  <ActiveStyleIcon className="h-4 w-4" />
                  <ChevronDown className="h-3 w-3 opacity-60" />
                </button>

                {/* Indicators */}
                <button
                  ref={mobileIndicatorsBtnRef}
                  type="button"
                  onClick={() => {
                    setIndicatorsMenuOpen((v) => !v);
                    setIntervalMenuOpen(false);
                    setChartStyleMenuOpen(false);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={indicatorsMenuOpen}
                  title="Select Chart Indicators"
                  className={`inline-flex h-8 items-center gap-0.5 whitespace-nowrap rounded-md px-1.5 text-xs font-medium transition-colors ${
                    activeIndicators.length > 0 || indicatorsMenuOpen ? ghostActive : ghostBtn
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {activeIndicators.length > 0 && (
                    <span className="font-mono text-[10px] font-bold">
                      {activeIndicators.length}
                    </span>
                  )}
                  <ChevronDown className="h-3 w-3 opacity-60" />
                </button>

                {/* Replay */}
                <button
                  type="button"
                  disabled={totalCandles < 3}
                  onClick={() => {
                    setIntervalMenuOpen(false);
                    setChartStyleMenuOpen(false);
                    setIndicatorsMenuOpen(false);
                    if (replayPhase === 'off') {
                      setActiveTool('cursor');
                      setSelectedDrawingId(null);
                      setReplayPhase('selecting');
                    } else {
                      setReplayPhase('off');
                      setReplayCutoffIndex(null);
                    }
                  }}
                  title={isReplayActive ? 'Exit Bar Replay' : 'Bar Replay'}
                  aria-label={isReplayActive ? 'Exit Bar Replay' : 'Bar Replay'}
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    isReplayActive ? ghostActive : ghostBtn
                  }`}
                >
                  <Rewind className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className={dividerCls} />

              <div className="flex shrink-0 items-center gap-0.5">
                {/* Undo / Redo */}
                <button
                  type="button"
                  onClick={handleUndoDrawings}
                  disabled={historyCounts.undo === 0}
                  title="Undo drawing change"
                  aria-label="Undo drawing change"
                  className={`inline-flex h-8 w-7 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${ghostBtn}`}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedoDrawings}
                  disabled={historyCounts.redo === 0}
                  title="Redo drawing change"
                  aria-label="Redo drawing change"
                  className={`inline-flex h-8 w-7 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${ghostBtn}`}
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>

                {/* Live / Closed */}
                {!isAssetMarketOpen ? (
                  <div
                    className={`inline-flex h-8 w-7 items-center justify-center rounded-md ${
                      isLightTheme ? 'bg-amber-50 text-amber-700' : 'bg-amber-500/10 text-amber-300'
                    }`}
                    title="Market Closed"
                  >
                    <Clock className="h-3.5 w-3.5" />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLiveStreaming((v) => !v)}
                    aria-label={liveStreaming ? 'Pause Live Stream' : 'Resume Live Stream'}
                    title={liveStreaming ? 'Live streaming (tap to pause)' : 'Paused (tap to resume)'}
                    className={`inline-flex h-8 w-7 items-center justify-center rounded-md transition-colors ${
                      liveStreaming
                        ? isLightTheme
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-[#26A69A]/12 text-[#26A69A]'
                        : ghostBtn
                    }`}
                  >
                    <Activity className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Layouts */}
                <button
                  type="button"
                  onClick={() => setLayoutsOpen((v) => !v)}
                  aria-label="Saved Layouts"
                  title="Save layout and inspect drawings"
                  className={`relative inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                    layoutsOpen || activeLayout ? ghostActive : ghostBtn
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  {activeLayout && hasUnsavedChanges && (
                    <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-amber-400" />
                  )}
                </button>

                {activeLayout && (
                  <button
                    type="button"
                    onClick={() => handleUpdateLayout(activeLayout.id)}
                    aria-label={`Save changes to ${activeLayout.name}`}
                    title={`Save changes to "${activeLayout.name}"`}
                    className={`inline-flex h-8 w-7 items-center justify-center rounded-md transition-colors ${
                      layoutSaveFeedback
                        ? 'bg-emerald-600 text-white'
                        : hasUnsavedChanges
                        ? 'bg-teal-600 text-white'
                        : ghostBtn
                    }`}
                  >
                    {layoutSaveFeedback ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}

                {/* Fullscreen */}
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                  title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  className={`inline-flex h-8 w-7 items-center justify-center rounded-md transition-colors ${
                    isFullscreen ? ghostActive : ghostBtn
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize className="h-3.5 w-3.5" />
                  )}
                </button>

                {/* Watchlist */}
                <button
                  type="button"
                  onClick={() => setWatchlistOpen((v) => !v)}
                  aria-label={watchlistOpen ? 'Close Market Watchlist' : 'Open Market Watchlist'}
                  title={watchlistOpen ? 'Close Market Watchlist' : 'Open Market Watchlist'}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                    watchlistOpen ? ghostActive : ghostBtn
                  }`}
                >
                  {watchlistOpen ? (
                    <PanelRightClose className="h-3.5 w-3.5" />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </nav>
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
              upColor={uiUpColor}
              downColor={uiDownColor}
              onSelectSymbol={(sym) => {
                const matched = quotes.find(
                  (q) =>
                    q.symbol.toUpperCase() === sym.toUpperCase() ||
                    q.querySymbol.toUpperCase() === sym.toUpperCase()
                );
                handleSwitchSymbol(sym, matched?.displaySymbol);
              }}
              onRemoveFromWatchlist={handleRemoveFromWatchlist}
              onOpenSearch={() => {
                setSearchMode('switch');
                setSearchInitialQuery('');
                setSearchOpen(true);
              }}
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
                upColor={uiUpColor}
                downColor={uiDownColor}
                onSelectSymbol={(sym) => {
                  const matched = quotes.find(
                    (q) =>
                      q.symbol.toUpperCase() === sym.toUpperCase() ||
                      q.querySymbol.toUpperCase() === sym.toUpperCase()
                  );
                  handleSwitchSymbol(sym, matched?.displaySymbol);
                  setWatchlistOpen(false);
                }}
                onRemoveFromWatchlist={handleRemoveFromWatchlist}
                onOpenSearch={() => {
                  setWatchlistOpen(false);
                  setSearchMode('switch');
                  setSearchInitialQuery('');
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
        mode={searchMode}
        initialQuery={searchInitialQuery}
        onClose={() => {
          setSearchOpen(false);
          setSearchMode('switch');
          setSearchInitialQuery('');
        }}
        watchlistSymbols={watchlist}
        onSelectSymbol={(sym, displayLabel) => {
          if (searchMode === 'add-tab') {
            handleAddAssetTab(sym, displayLabel);
          } else {
            handleSwitchSymbol(sym, displayLabel);
          }
        }}
        onAddToWatchlist={handleAddToWatchlist}
      />

      {/* Go to Historical Date Dialog */}
      <GoToDateModal
        isOpen={goToDateOpen}
        onClose={() => setGoToDateOpen(false)}
        timezone={chartSettings.timezone}
        interval={interval}
        displaySymbol={chartData?.displaySymbol ?? activeSymbol}
        isLightTheme={isLightTheme}
        defaultTimeSec={focusTimeRequest?.time ?? null}
        onSubmitDate={handleJumpToDate}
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
