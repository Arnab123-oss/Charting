import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineSeries,
  LineStyle,
  Logical,
  LogicalRange,
  SeriesType,
  TickMarkType,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import {
  AlertCircle,
  Calendar,
  Check,
  ChevronsRight,
  Copy,
  Edit3,
  Eraser,
  Info,
  Loader2,
  Maximize2,
  Palette,
  Pin,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  AssetClass,
  ChartDrawing,
  ChartInterval,
  ChartSettings,
  ChartStyle,
  DrawingPoint,
  DrawingToolId,
  HorizontalPriceLevel,
  IndicatorId,
  LiveTickEvent,
  OhlcvCandle,
} from '../types/market';
import {
  applyDrawingDrag,
  CoordConverter,
  DragSession,
  getDrawingTypeLabel,
  hexToRgba,
  hitTestDrawings,
  renderChartDrawing,
} from '../utils/drawingGeometry';
import { createChartTimeFormatters } from '../utils/chartSettings';
import {
  computeBollingerBands,
  computeEMA,
  computeRSI,
  computeSMA,
  formatCountdown,
  formatMarketPrice,
  formatVolumeCompact,
  getCandleBucketBounds,
  getPricePrecision,
  INTERVAL_SECONDS,
} from '../utils/indicators';
import {
  buildCandleOrderflowProfile,
  formatOrderflowCompact,
  renderOrderflowOverlay,
} from '../utils/orderflow';
import { isMarketClosedBySchedule } from '../utils/marketHours';

interface TradingChartProps {
  symbol: string;
  displaySymbol: string;
  assetName?: string;
  assetClass: AssetClass;
  interval: ChartInterval;
  candles: OhlcvCandle[];
  chartStyle: ChartStyle;
  activeIndicators: IndicatorId[];
  priceLevels: HorizontalPriceLevel[];
  drawings: ChartDrawing[];
  activeTool: DrawingToolId;
  drawingColor: string;
  selectedDrawingId: string | null;
  hasMoreHistory: boolean;
  loadingMoreHistory: boolean;
  olderCandlesBatch: {
    symbol: string;
    interval: ChartInterval;
    nonce: number;
    candles: OhlcvCandle[];
  } | null;
  onLoadMoreHistory: (oldestTimeSec: number) => void;
  onSelectTool: (tool: DrawingToolId) => void;
  onSelectDrawing: (id: string | null) => void;
  onAddDrawing: (drawing: ChartDrawing) => void;
  onUpdateDrawing: (drawing: ChartDrawing) => void;
  onDeleteSelectedDrawing: () => void;
  latestTick: LiveTickEvent | null;
  liveStreaming: boolean;
  marketOpen?: boolean;
  loading: boolean;
  settings: ChartSettings;
  onAddPriceLevel: (price: number) => void;
  onRemovePriceLevel?: (id: string) => void;
  onClearPriceLevels?: () => void;
  onDeleteDrawingById?: (drawingId: string) => void;
  onClearDrawings?: () => void;
  onOpenSettings?: () => void;
  onRefresh?: () => void;
  onRequestSilentRefresh?: () => void;
  focusDrawingRequest?: { id: string; nonce: number } | null;
  focusTimeRequest?: { time: number; nonce: number } | null;
  isHistoricalJump?: boolean;
  onOpenGoToDate?: () => void;
  onJumpToLatest?: () => void;
  isReplayMode?: boolean;
  replaySelecting?: boolean;
  replayCutoffIndex?: number | null;
  onSelectReplayCutoff?: (index: number) => void;
  onCancelReplaySelect?: () => void;
}

interface CrosshairReadout {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  change: number;
  changePercent: number;
  buyVol: number;
  sellVol: number;
  delta: number;
  pocPrice: number;
}

const EDIT_PALETTE_COLORS: { hex: string; name: string }[] = [
  { hex: '#26A69A', name: 'Teal' },
  { hex: '#10B981', name: 'Emerald' },
  { hex: '#38BDF8', name: 'Sky Blue' },
  { hex: '#2563EB', name: 'Royal Blue' },
  { hex: '#8B5CF6', name: 'Violet' },
  { hex: '#F59E0B', name: 'Amber' },
  { hex: '#F97316', name: 'Orange' },
  { hex: '#EF5350', name: 'Coral Red' },
  { hex: '#EC4899', name: 'Pink' },
  { hex: '#EAB308', name: 'Gold' },
  { hex: '#FFFFFF', name: 'White' },
  { hex: '#E2E8F0', name: 'Light Slate' },
  { hex: '#94A3B8', name: 'Steel Gray' },
  { hex: '#334155', name: 'Charcoal' },
  { hex: '#000000', name: 'Black' },
];

function toDateFromChartTime(time: Time): Date | null {
  if (typeof time === 'number') return new Date(time * 1000);
  if (typeof time === 'string') return new Date(time);
  if (time && typeof time === 'object' && 'year' in time) {
    return new Date(Date.UTC(time.year, time.month - 1, time.day));
  }
  return null;
}

function cloneDrawing(d: ChartDrawing): ChartDrawing {
  return {
    ...d,
    points: d.points.map((p) => ({ ...p })),
  };
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  if (full.length !== 6) return null;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return { r, g, b };
}

function getColorLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  return (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
}

function getContrastingPriceLineColor(
  candleColor: string,
  borderColor: string,
  chartBgColor: string
): string {
  const bgLum = getColorLuminance(chartBgColor);
  const cLum = getColorLuminance(candleColor);
  if (Math.abs(cLum - bgLum) >= 0.25) return candleColor;
  const bLum = getColorLuminance(borderColor);
  if (Math.abs(bLum - bgLum) >= 0.25) return borderColor;
  return bgLum > 0.55 ? '#0F172A' : '#E2E8F0';
}

function buildReadout(c: OhlcvCandle): CrosshairReadout {
  const change = c.close - c.open;
  const changePercent = c.open > 0 ? (change / c.open) * 100 : 0;
  const profile = buildCandleOrderflowProfile(c, 8);
  return {
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
    change,
    changePercent,
    buyVol: profile.buyVol,
    sellVol: profile.sellVol,
    delta: profile.delta,
    pocPrice: profile.pocPrice,
  };
}

function sanitizeCandlesForInterval(
  list: OhlcvCandle[],
  interval: ChartInterval,
  assetClass: AssetClass
): OhlcvCandle[] {
  if (list.length === 0) return [];
  const isSessionEquity = assetClass === 'stock' || assetClass === 'index';

  if (
    interval === '1m' ||
    interval === '5m' ||
    interval === '15m' ||
    interval === '4h' ||
    (interval === '1h' && !isSessionEquity)
  ) {
    const map = new Map<number, OhlcvCandle>();
    for (const c of list) {
      const bucketTime = getCandleBucketBounds(c.time, interval).bucketTime;
      const prev = map.get(bucketTime);
      if (!prev) {
        map.set(bucketTime, { ...c, time: bucketTime });
      } else {
        prev.high = Math.max(prev.high, c.high);
        prev.low = Math.min(prev.low, c.low);
        prev.close = c.close;
        if (c.time === bucketTime) {
          prev.volume += c.volume;
        } else if (c.volume > prev.volume) {
          prev.volume = c.volume;
        }
        if (typeof c.buyVol === 'number') prev.buyVol = (prev.buyVol ?? 0) + c.buyVol;
        if (typeof c.sellVol === 'number') prev.sellVol = (prev.sellVol ?? 0) + c.sellVol;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.time - b.time);
  }

  if (interval === '1D' || interval === '1W') {
    const map = new Map<number, OhlcvCandle>();
    for (const c of list) {
      const key =
        interval === '1D'
          ? Math.floor(c.time / 86400) * 86400
          : getCandleBucketBounds(c.time, '1W').bucketTime;
      const prev = map.get(key);
      if (!prev) {
        map.set(key, {
          ...c,
          time: !isSessionEquity && c.time % 86400 !== 0 ? key : c.time,
        });
      } else {
        prev.high = Math.max(prev.high, c.high);
        prev.low = Math.min(prev.low, c.low);
        prev.close = c.close;
        if (c.volume > prev.volume) prev.volume = c.volume;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.time - b.time);
  }

  // Session equity/index 1h: merge off-grid live ticks into active trading hour
  const out: OhlcvCandle[] = [];
  for (const c of list) {
    const prev = out[out.length - 1];
    if (prev && c.time - prev.time < 3600 && (c.time % 300 !== 0 || c.volume === 0)) {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
      if (c.volume > prev.volume) prev.volume = c.volume;
    } else if (!prev || c.time > prev.time) {
      out.push({ ...c });
    }
  }
  return out;
}

export const TradingChart: React.FC<TradingChartProps> = ({
  symbol,
  displaySymbol,
  assetName,
  assetClass,
  interval,
  candles,
  chartStyle,
  activeIndicators,
  priceLevels,
  drawings,
  activeTool,
  drawingColor,
  selectedDrawingId,
  hasMoreHistory,
  loadingMoreHistory,
  olderCandlesBatch,
  onLoadMoreHistory,
  onSelectTool,
  onSelectDrawing,
  onAddDrawing,
  onUpdateDrawing,
  onDeleteSelectedDrawing,
  latestTick,
  liveStreaming,
  marketOpen = true,
  loading,
  settings,
  onAddPriceLevel,
  onRemovePriceLevel,
  onClearPriceLevels,
  onDeleteDrawingById,
  onClearDrawings,
  onOpenSettings,
  onRefresh,
  onRequestSilentRefresh,
  focusDrawingRequest,
  focusTimeRequest,
  isHistoricalJump = false,
  onOpenGoToDate,
  onJumpToLatest,
  isReplayMode = false,
  replaySelecting = false,
  replayCutoffIndex = null,
  onSelectReplayCutoff,
  onCancelReplaySelect,
}) => {
  const isLightTheme = settings.theme === 'light';
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const isCompactViewportRef = useRef(isCompactViewport);
  isCompactViewportRef.current = isCompactViewport;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsCompactViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const timeFmts = useMemo(() => createChartTimeFormatters(settings.timezone), [settings.timezone]);
  const settingsRef = useRef(settings);
  const timeFmtsRef = useRef(timeFmts);
  settingsRef.current = settings;
  timeFmtsRef.current = timeFmts;

  const containerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const emaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const smaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  const workingCandlesRef = useRef<OhlcvCandle[]>([]);
  const candleByTimeRef = useRef<Map<number, OhlcvCandle>>(new Map());
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const prevMarketKeyRef = useRef<string>('');
  const prevOrderflowActiveRef = useRef<boolean>(activeIndicators.includes('orderflow'));
  const savedRangeRef = useRef<LogicalRange | null>(null);
  const livePriceRef = useRef<number | null>(null);
  const pointerDownPosRef = useRef<{
    x: number;
    y: number;
    candidateDrawingId?: string;
  } | null>(null);
  const drawStartPxRef = useRef<{ x: number; y: number } | null>(null);
  const brushPointsRef = useRef<DrawingPoint[]>([]);
  const isBrushingRef = useRef(false);
  const dragSessionRef = useRef<DragSession | null>(null);
  const activeEditDrawingRef = useRef<ChartDrawing | null>(null);
  const hoveredDrawingIdRef = useRef<string | null>(null);
  const hoverPxRef = useRef<{ x: number; y: number } | null>(null);
  const touchTapCandidateRef = useRef<{ downTime: number; x: number; y: number } | null>(null);
  const lastTouchTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastTouchTimeRef = useRef<number>(0);
  const hasMoreHistoryRef = useRef(hasMoreHistory);
  const loadingMoreHistoryRef = useRef(loadingMoreHistory);
  const onLoadMoreHistoryRef = useRef(onLoadMoreHistory);
  const onUpdateDrawingRef = useRef(onUpdateDrawing);
  const onSelectDrawingRef = useRef(onSelectDrawing);
  const drawingsRef = useRef(drawings);
  const selectedDrawingIdRef = useRef(selectedDrawingId);
  const onRequestSilentRefreshRef = useRef(onRequestSilentRefresh);
  const lastAppliedBatchNonceRef = useRef(0);
  const isReplayModeRef = useRef(isReplayMode);
  const replayCutoffIndexRef = useRef<number | null>(replayCutoffIndex);
  const prevReplayCutoffRef = useRef<number | null>(replayCutoffIndex);
  const isHistoricalJumpRef = useRef(isHistoricalJump);
  const prevIsHistoricalJumpRef = useRef(isHistoricalJump);
  const focusTimeRequestRef = useRef(focusTimeRequest);
  const lastHandledFocusTimeNonceRef = useRef<number>(0);

  hasMoreHistoryRef.current = hasMoreHistory;
  loadingMoreHistoryRef.current = loadingMoreHistory;
  onLoadMoreHistoryRef.current = onLoadMoreHistory;
  onUpdateDrawingRef.current = onUpdateDrawing;
  onSelectDrawingRef.current = onSelectDrawing;
  onRequestSilentRefreshRef.current = onRequestSilentRefresh;
  drawingsRef.current = drawings;
  selectedDrawingIdRef.current = selectedDrawingId;
  isReplayModeRef.current = isReplayMode;
  replayCutoffIndexRef.current = replayCutoffIndex;
  isHistoricalJumpRef.current = isHistoricalJump;
  focusTimeRequestRef.current = focusTimeRequest;

  const [oldestLoadedTime, setOldestLoadedTime] = useState<number | null>(null);
  const [replayHoverIndex, setReplayHoverIndex] = useState<number | null>(null);

  const [hoveredCandle, setHoveredCandle] = useState<CrosshairReadout | null>(null);
  const [liveReadout, setLiveReadout] = useState<CrosshairReadout | null>(null);
  const [nextCloseTime, setNextCloseTime] = useState<number>(() =>
    getCandleBucketBounds(Math.floor(Date.now() / 1000), interval).nextCloseTime
  );
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  const [priceTagY, setPriceTagY] = useState<number | null>(null);
  const [tickPulse, setTickPulse] = useState<'up' | 'down' | null>(null);
  const [isScrolledLeft, setIsScrolledLeft] = useState(false);
  const isScrolledLeftRef = useRef(false);
  const [isAtEarliestEdge, setIsAtEarliestEdge] = useState(false);

  // Drawing draft states
  const [draftPoints, setDraftPoints] = useState<DrawingPoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<DrawingPoint | null>(null);
  const [brushPreview, setBrushPreview] = useState<DrawingPoint[]>([]);
  const [pendingText, setPendingText] = useState<{
    x: number;
    y: number;
    point: DrawingPoint;
    value: string;
    editingDrawingId?: string;
  } | null>(null);
  const [editPaletteOpen, setEditPaletteOpen] = useState(false);
  const editPaletteRef = useRef<HTMLDivElement>(null);
  const chartWrapperRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    cursorPrice: number | null;
    hitDrawingId: string | null;
  } | null>(null);

  const precision = useMemo(() => {
    const lastPrice = liveReadout?.close ?? candles[candles.length - 1]?.close ?? 100;
    return getPricePrecision(assetClass, symbol, lastPrice);
  }, [candles, assetClass, symbol, liveReadout?.close]);

  const timeToLogical = useCallback(
    (timeSec: number): number | null => {
      const list = workingCandlesRef.current;
      if (list.length === 0) return null;
      const step = INTERVAL_SECONDS[interval];

      if (timeSec <= list[0].time) {
        return -((list[0].time - timeSec) / step);
      }
      const lastIdx = list.length - 1;
      if (timeSec >= list[lastIdx].time) {
        return lastIdx + (timeSec - list[lastIdx].time) / step;
      }

      let lo = 0;
      let hi = lastIdx;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].time <= timeSec) lo = mid;
        else hi = mid;
      }
      const span = list[hi].time - list[lo].time;
      const frac = span > 0 ? (timeSec - list[lo].time) / span : 0;
      return lo + frac;
    },
    [interval]
  );

  const logicalToTime = useCallback(
    (logical: number): number | null => {
      const list = workingCandlesRef.current;
      if (list.length === 0) return null;
      const step = INTERVAL_SECONDS[interval];

      if (logical <= 0) {
        return Math.round(list[0].time + logical * step);
      }
      const lastIdx = list.length - 1;
      if (logical >= lastIdx) {
        return Math.round(list[lastIdx].time + (logical - lastIdx) * step);
      }
      const idx = Math.floor(logical);
      const frac = logical - idx;
      const t0 = list[idx].time;
      const t1 = list[idx + 1].time;
      return Math.round(t0 + frac * (t1 - t0));
    },
    [interval]
  );

  // Coordinate conversions supporting both exact bars and historical/future whitespace
  const timeToX = useCallback(
    (timeSec: number): number | null => {
      const chart = chartRef.current;
      if (!chart) return null;
      const direct = chart.timeScale().timeToCoordinate(timeSec as UTCTimestamp);
      if (direct !== null) return direct;

      const logical = timeToLogical(timeSec);
      if (logical === null) return null;
      return chart.timeScale().logicalToCoordinate(logical as Logical);
    },
    [timeToLogical]
  );

  const xToTime = useCallback(
    (px: number): number | null => {
      const chart = chartRef.current;
      if (!chart) return null;
      const logical = chart.timeScale().coordinateToLogical(px);
      if (logical === null) return null;
      return logicalToTime(logical);
    },
    [logicalToTime]
  );

  const clientToChartPoint = useCallback(
    (
      clientX: number,
      clientY: number
    ): { x: number; y: number; point: DrawingPoint; logical: number | null } | null => {
      const el = containerRef.current;
      const chart = chartRef.current;
      const series = mainSeriesRef.current;
      if (!el || !chart || !series) return null;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const logical = chart.timeScale().coordinateToLogical(x);
      const time = logical !== null ? logicalToTime(logical) : xToTime(x);
      const price = series.coordinateToPrice(y);
      if (time === null || price === null || !Number.isFinite(price)) return null;
      return { x, y, point: { time, price: Number(price) }, logical };
    },
    [logicalToTime, xToTime]
  );

  const getCoordConverter = useCallback((): CoordConverter | null => {
    const el = containerRef.current;
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    if (!el || !chart || !series) return null;
    const priceAxisWidth =
      chart.priceScale('right').width() || (isCompactViewportRef.current ? 54 : 82);
    const timeAxisHeight = chart.timeScale().height() || 28;
    return {
      timeToX: (t) => {
        const x = timeToX(t);
        return x === null ? null : Number(x);
      },
      priceToY: (p) => {
        const y = series.priceToCoordinate(p);
        return y === null ? null : Number(y);
      },
      timeToLogical,
      logicalToTime,
      xToTime,
      yToPrice: (py) => {
        const p = series.coordinateToPrice(py);
        return p === null || !Number.isFinite(p) ? null : Number(p);
      },
      plotW: Math.max(0, el.clientWidth - priceAxisWidth),
      plotH: Math.max(0, el.clientHeight - timeAxisHeight),
    };
  }, [timeToX, xToTime, timeToLogical, logicalToTime]);

  const buildPositionPoints = useCallback(
    (entryPoint: DrawingPoint, logical: number | null, side: 'long' | 'short'): DrawingPoint[] => {
      const series = mainSeriesRef.current;
      const el = containerRef.current;
      let visibleSpan = Math.max(entryPoint.price * 0.015, 1e-5);
      if (series && el) {
        const topP = series.coordinateToPrice(Math.max(12, el.clientHeight * 0.14));
        const botP = series.coordinateToPrice(Math.max(40, el.clientHeight * 0.78));
        if (topP !== null && botP !== null && Number.isFinite(topP) && Number.isFinite(botP)) {
          const diff = Math.abs(Number(topP) - Number(botP));
          if (diff > 0) visibleSpan = diff;
        }
      }
      const tpDelta = visibleSpan * 0.16;
      const slDelta = visibleSpan * 0.08;
      const baseLogical = logical ?? timeToLogical(entryPoint.time) ?? 0;
      const endTime =
        logicalToTime(baseLogical + 22) ?? entryPoint.time + INTERVAL_SECONDS[interval] * 22;

      if (side === 'long') {
        return [
          entryPoint,
          { time: endTime, price: entryPoint.price + tpDelta },
          { time: endTime, price: Math.max(1e-6, entryPoint.price - slDelta) },
        ];
      }
      return [
        entryPoint,
        { time: endTime, price: Math.max(1e-6, entryPoint.price - tpDelta) },
        { time: endTime, price: entryPoint.price + slDelta },
      ];
    },
    [interval, logicalToTime, timeToLogical]
  );

  // Sync TradingView-style right price-axis countdown tag position
  const syncPriceTagCoordinate = useCallback(() => {
    const series = mainSeriesRef.current;
    const price = livePriceRef.current;
    const el = containerRef.current;
    if (!series || price === null || !el) {
      setPriceTagY(null);
      return;
    }
    const coord = series.priceToCoordinate(price);
    if (coord === null || !Number.isFinite(coord)) {
      setPriceTagY(null);
      return;
    }
    const maxH = el.clientHeight - 44;
    if (coord < 12 || coord > maxH) {
      setPriceTagY(null);
      return;
    }
    setPriceTagY(coord);
  }, []);

  // Render all persisted drawings + active edit preview + active draft onto the synchronized canvas overlay
  const renderOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    const el = containerRef.current;
    const conv = getCoordConverter();
    if (!canvas || !el || !conv) return;

    const totalW = el.clientWidth;
    const totalH = el.clientHeight;
    if (totalW <= 0 || totalH <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(totalW * dpr) || canvas.height !== Math.round(totalH * dpr)) {
      canvas.width = Math.round(totalW * dpr);
      canvas.height = Math.round(totalH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, totalW, totalH);

    ctx.beginPath();
    ctx.rect(0, 0, conv.plotW, conv.plotH);
    ctx.clip();

    if (activeIndicators.includes('orderflow') && chartRef.current) {
      const vr = chartRef.current.timeScale().getVisibleLogicalRange();
      if (vr) {
        renderOrderflowOverlay(
          ctx,
          workingCandlesRef.current,
          vr.from,
          vr.to,
          conv,
          assetClass,
          symbol,
          settings.chartBgColor
        );
      }
    }

    const activeEdit = activeEditDrawingRef.current;
    const hoveredId = hoveredDrawingIdRef.current;
    const animNowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    for (const d of drawings) {
      const effective = activeEdit && activeEdit.id === d.id ? activeEdit : d;
      renderChartDrawing(ctx, effective, conv, assetClass, symbol, {
        isSelected: effective.id === selectedDrawingId,
        isHovered: effective.id === hoveredId || (activeEdit !== null && activeEdit.id === effective.id),
        isPreview: false,
        isLightTheme,
        candles: workingCandlesRef.current,
        animTimeMs: animNowMs,
      });
    }

    // Full-chart dashed crosshair guide lines whenever a drawing tool is active
    if (!replaySelecting && activeTool !== 'cursor' && hoverPxRef.current) {
      const { x: hx, y: hy } = hoverPxRef.current;
      if (hx >= 0 && hx <= conv.plotW && hy >= 0 && hy <= conv.plotH) {
        ctx.save();
        ctx.strokeStyle = isLightTheme
          ? 'rgba(71, 85, 105, 0.58)'
          : 'rgba(148, 163, 184, 0.52)';
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(0, hy);
        ctx.lineTo(conv.plotW, hy);
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, conv.plotH);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Active preview while placing a new drawing
    if (activeTool === 'brush' && brushPreview.length >= 2) {
      renderChartDrawing(
        ctx,
        { type: 'brush', points: brushPreview, color: drawingColor },
        conv,
        assetClass,
        symbol,
        { isSelected: false, isHovered: false, isPreview: true, isLightTheme }
      );
    } else if ((activeTool === 'elliott' || activeTool === 'polyline') && draftPoints.length >= 1) {
      const pts = hoverPoint ? [...draftPoints, hoverPoint] : draftPoints;
      renderChartDrawing(
        ctx,
        { type: activeTool, points: pts, color: drawingColor },
        conv,
        assetClass,
        symbol,
        { isSelected: false, isHovered: false, isPreview: true, isLightTheme }
      );
    } else if (activeTool !== 'cursor' && hoverPoint) {
      if (activeTool === 'hline' || activeTool === 'vline') {
        renderChartDrawing(
          ctx,
          { type: activeTool, points: [hoverPoint], color: drawingColor },
          conv,
          assetClass,
          symbol,
          { isSelected: false, isHovered: false, isPreview: true, isLightTheme }
        );
      } else if (activeTool === 'long' || activeTool === 'short') {
        renderChartDrawing(
          ctx,
          {
            type: activeTool,
            points: buildPositionPoints(hoverPoint, null, activeTool),
            color: activeTool === 'long' ? '#26A69A' : '#EF5350',
          },
          conv,
          assetClass,
          symbol,
          { isSelected: false, isHovered: false, isPreview: true, isLightTheme }
        );
      } else if (activeTool === 'rotated_rect' && draftPoints.length === 2) {
        renderChartDrawing(
          ctx,
          {
            type: 'rotated_rect',
            points: [draftPoints[0], draftPoints[1], hoverPoint],
            color: drawingColor,
          },
          conv,
          assetClass,
          symbol,
          { isSelected: false, isHovered: false, isPreview: true, isLightTheme }
        );
      } else if (draftPoints.length === 1) {
        const ptB =
          activeTool === 'hsegment'
            ? { time: hoverPoint.time, price: draftPoints[0].price }
            : hoverPoint;
        renderChartDrawing(
          ctx,
          {
            type: activeTool as Exclude<DrawingToolId, 'cursor'>,
            points: [draftPoints[0], ptB],
            color: drawingColor,
          },
          conv,
          assetClass,
          symbol,
          { isSelected: false, isHovered: false, isPreview: true, isLightTheme }
        );
      }
    }

    if (replaySelecting && replayHoverIndex !== null && candles[replayHoverIndex]) {
      const cutX = conv.timeToX(candles[replayHoverIndex].time);
      if (cutX !== null) {
        ctx.save();
        ctx.fillStyle = isLightTheme
          ? 'rgba(100, 116, 139, 0.16)'
          : 'rgba(11, 14, 20, 0.56)';
        ctx.fillRect(Math.max(0, cutX), 0, Math.max(0, conv.plotW - cutX), conv.plotH);

        ctx.strokeStyle = '#14B8A6';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(cutX, 0);
        ctx.lineTo(cutX, conv.plotH);
        ctx.stroke();

        ctx.setLineDash([]);
        const label = 'Replay Cut';
        ctx.font = '600 10px Plus Jakarta Sans, DM Sans, sans-serif';
        const tw = ctx.measureText(label).width + 12;
        const bx = Math.max(6, Math.min(cutX - tw / 2, conv.plotW - tw - 6));
        ctx.fillStyle = '#0D9488';
        ctx.fillRect(bx, 10, tw, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(label, bx + 6, 22);
        ctx.restore();
      }
    }

    if (isHistoricalJumpRef.current && focusTimeRequestRef.current && workingCandlesRef.current.length > 0) {
      const targetSec = focusTimeRequestRef.current.time;
      const list = workingCandlesRef.current;
      let nearestIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < list.length; i++) {
        const diff = Math.abs(list[i].time - targetSec);
        if (diff < bestDiff) {
          bestDiff = diff;
          nearestIdx = i;
        }
      }
      const markerX = conv.timeToX(list[nearestIdx].time);
      if (markerX !== null && markerX >= 0 && markerX <= conv.plotW) {
        ctx.save();
        ctx.strokeStyle = isLightTheme ? 'rgba(13, 148, 136, 0.7)' : 'rgba(45, 212, 191, 0.75)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(markerX, 0);
        ctx.lineTo(markerX, conv.plotH);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }, [
    drawings,
    selectedDrawingId,
    activeTool,
    drawingColor,
    draftPoints,
    hoverPoint,
    brushPreview,
    activeIndicators,
    getCoordConverter,
    assetClass,
    symbol,
    isLightTheme,
    settings.chartBgColor,
    replaySelecting,
    replayHoverIndex,
    candles,
    isHistoricalJump,
    focusTimeRequest,
    buildPositionPoints,
  ]);

  const renderOverlayRef = useRef(renderOverlay);
  renderOverlayRef.current = renderOverlay;

  useEffect(() => {
    activeEditDrawingRef.current = null;
  }, [drawings]);

  useEffect(() => {
    requestAnimationFrame(() => renderOverlayRef.current());
  }, [renderOverlay, liveReadout]);

  const hasPositionDrawings = useMemo(
    () => drawings.some((d) => d.type === 'long' || d.type === 'short'),
    [drawings]
  );

  useEffect(() => {
    if (!hasPositionDrawings) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const id = window.setInterval(() => {
      renderOverlayRef.current();
    }, 65);
    return () => window.clearInterval(id);
  }, [hasPositionDrawings]);

  // Center chart on a drawing when picked from Saved Layouts & Drawings
  useEffect(() => {
    if (!focusDrawingRequest) return;
    const chart = chartRef.current;
    const target = drawingsRef.current.find((d) => d.id === focusDrawingRequest.id);
    const candlesCount = workingCandlesRef.current.length;
    if (!chart || !target || target.points.length === 0 || candlesCount === 0) return;

    const logicals = target.points
      .map((p) => timeToLogical(p.time))
      .filter((l): l is number => l !== null);
    if (logicals.length === 0) return;

    const minL = Math.min(...logicals);
    const maxL = Math.max(...logicals);
    const centerL = (minL + maxL) / 2;

    const curRange = chart.timeScale().getVisibleLogicalRange();
    const curSpan = curRange ? Math.max(40, curRange.to - curRange.from) : 180;
    const targetSpan = Math.max(curSpan, (maxL - minL) * 1.8);
    const nextRange: LogicalRange = {
      from: (centerL - targetSpan / 2) as Logical,
      to: (centerL + targetSpan / 2) as Logical,
    };
    savedRangeRef.current = nextRange;
    chart.timeScale().setVisibleLogicalRange(nextRange);
    requestAnimationFrame(() => {
      syncPriceTagCoordinate();
      renderOverlayRef.current();
    });
  }, [focusDrawingRequest, timeToLogical, syncPriceTagCoordinate]);

  // Center chart viewport cleanly on requested historical timestamp
  useEffect(() => {
    if (!focusTimeRequest) return;
    if (focusTimeRequest.nonce === lastHandledFocusTimeNonceRef.current) return;
    const chart = chartRef.current;
    const list = workingCandlesRef.current;
    if (!chart || list.length === 0) return;

    lastHandledFocusTimeNonceRef.current = focusTimeRequest.nonce;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < list.length; i++) {
      const diff = Math.abs(list[i].time - focusTimeRequest.time);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }

    const span = activeIndicators.includes('orderflow') ? 24 : 160;
    const half = Math.round(span / 2);
    const nextRange: LogicalRange = {
      from: Math.max(-4, bestIdx - half) as Logical,
      to: Math.min(list.length + 6, bestIdx + half) as Logical,
    };
    savedRangeRef.current = nextRange;
    chart.timeScale().setVisibleLogicalRange(nextRange);
    requestAnimationFrame(() => {
      syncPriceTagCoordinate();
      renderOverlayRef.current();
    });
  }, [focusTimeRequest, candles, activeIndicators, syncPriceTagCoordinate]);

  // Clear drafts when tool or symbol changes
  useEffect(() => {
    setDraftPoints([]);
    setHoverPoint(null);
    setBrushPreview([]);
    setPendingText(null);
    isBrushingRef.current = false;
    brushPointsRef.current = [];
    drawStartPxRef.current = null;
    dragSessionRef.current = null;
    activeEditDrawingRef.current = null;
    hoveredDrawingIdRef.current = null;
    hoverPxRef.current = null;
    setEditPaletteOpen(false);
    setContextMenu(null);
  }, [activeTool, symbol, interval, replaySelecting]);

  useEffect(() => {
    if (!selectedDrawingId) setEditPaletteOpen(false);
  }, [selectedDrawingId]);

  useEffect(() => {
    if (!editPaletteOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (editPaletteRef.current && !editPaletteRef.current.contains(e.target as Node)) {
        setEditPaletteOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditPaletteOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [editPaletteOpen]);

  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  const finishMultiPointDraft = useCallback(() => {
    if (
      (activeTool === 'elliott' || activeTool === 'polyline') &&
      draftPoints.length >= 2
    ) {
      onAddDrawing({
        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        symbol,
        type: activeTool,
        points: draftPoints,
        color: drawingColor,
        createdAt: Date.now(),
      });
      setDraftPoints([]);
      setHoverPoint(null);
      drawStartPxRef.current = null;
      onSelectTool('cursor');
    }
  }, [activeTool, draftPoints, symbol, drawingColor, onAddDrawing, onSelectTool]);

  // Capture-phase Ctrl/Cmd+Z while actively placing multi-point Elliott/Polyline vertices
  useEffect(() => {
    if ((activeTool !== 'elliott' && activeTool !== 'polyline') || draftPoints.length === 0) {
      return;
    }
    const onCaptureUndo = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setDraftPoints((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onCaptureUndo, { capture: true });
    return () => window.removeEventListener('keydown', onCaptureUndo, { capture: true });
  }, [activeTool, draftPoints.length]);

  // Keyboard shortcuts: Esc to cancel, Enter to finish multi-point wave/path, Del to remove
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'Enter' && (activeTool === 'elliott' || activeTool === 'polyline')) {
        if (draftPoints.length >= 2) {
          e.preventDefault();
          finishMultiPointDraft();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (dragSessionRef.current) {
          dragSessionRef.current = null;
          activeEditDrawingRef.current = null;
          document.body.style.cursor = '';
          chartRef.current?.applyOptions({
            handleScroll: {
              mouseWheel: true,
              pressedMouseMove: true,
              horzTouchDrag: true,
              vertTouchDrag: true,
            },
          });
          requestAnimationFrame(() => renderOverlayRef.current());
          return;
        }
        if (pendingText) {
          setPendingText(null);
          return;
        }
        if (draftPoints.length > 0) {
          setDraftPoints([]);
          setHoverPoint(null);
          drawStartPxRef.current = null;
          return;
        }
        if (activeTool !== 'cursor') {
          onSelectTool('cursor');
          return;
        }
        onSelectDrawing(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingId) {
        e.preventDefault();
        onDeleteSelectedDrawing();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTool,
    draftPoints.length,
    pendingText,
    selectedDrawingId,
    finishMultiPointDraft,
    onSelectTool,
    onSelectDrawing,
    onDeleteSelectedDrawing,
  ]);

  // High-precision 250ms clock ticker so candle-close countdown stays locked to exact timeframe boundaries
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Math.floor(Date.now() / 1000);
      setNowSec(current);
      const exactNext = getCandleBucketBounds(current, interval).nextCloseTime;
      setNextCloseTime((prev) => (prev !== exactNext ? exactNext : prev));
    }, 250);
    return () => window.clearInterval(timer);
  }, [interval]);

  useEffect(() => {
    if (!replaySelecting && replayHoverIndex !== null) {
      setReplayHoverIndex(null);
    }
  }, [replaySelecting, replayHoverIndex]);

  // Build / rebuild chart ONLY when base candles, style, indicators, interval, or symbol change
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const marketKey = `${symbol}:${interval}`;
    const cutoff = replayCutoffIndexRef.current;
    const isJumpActive = isHistoricalJumpRef.current;
    const jumpTransitioned = prevIsHistoricalJumpRef.current !== isJumpActive;
    if (jumpTransitioned) {
      savedRangeRef.current = null;
    }
    prevIsHistoricalJumpRef.current = isJumpActive;

    const rawSource =
      cutoff !== null && cutoff >= 0 && cutoff < candles.length
        ? candles.slice(0, cutoff + 1)
        : candles;
    const sourceCandles = sanitizeCandlesForInterval(rawSource, interval, assetClass);
    const prevWorking =
      prevMarketKeyRef.current === marketKey && !jumpTransitioned && !isJumpActive
        ? workingCandlesRef.current
        : [];
    const firstSourceTime = sourceCandles[0]?.time ?? Infinity;
    const earlierPreserved =
      cutoff === null && !jumpTransitioned && !isJumpActive
        ? prevWorking.filter((c) => c.time < firstSourceTime)
        : [];
    const cloned = [...earlierPreserved, ...sourceCandles].map((c) => ({ ...c }));
    workingCandlesRef.current = cloned;
    prevReplayCutoffRef.current = cutoff;
    lastAppliedBatchNonceRef.current = 0;
    setOldestLoadedTime(cloned[0]?.time ?? null);

    const map = new Map<number, OhlcvCandle>();
    for (const c of cloned) {
      map.set(c.time, c);
    }
    candleByTimeRef.current = map;

    const last = cloned[cloned.length - 1];
    const nowInit = Math.floor(Date.now() / 1000);
    setNextCloseTime(getCandleBucketBounds(nowInit, interval).nextCloseTime);
    if (last) {
      livePriceRef.current = last.close;
      setLiveReadout(buildReadout(last));
    } else {
      livePriceRef.current = null;
      setLiveReadout(null);
    }

    const curSettings = settingsRef.current;
    const curLight = curSettings.theme === 'light';
    const borderCol = curLight ? 'rgba(148, 163, 184, 0.25)' : 'rgba(148, 163, 184, 0.14)';

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: curSettings.chartBgColor },
        textColor: curSettings.axisTextColor,
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: isCompactViewportRef.current ? 10 : 11,
      },
      grid: {
        vertLines: { visible: curSettings.gridVisible, color: curSettings.gridColor },
        horzLines: { visible: curSettings.gridVisible, color: curSettings.gridColor },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: curSettings.crosshairColor,
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: curLight ? '#334155' : '#1E293B',
        },
        horzLine: {
          color: curSettings.crosshairColor,
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: curLight ? '#334155' : '#1E293B',
        },
      },
      localization: {
        locale: 'en-IN',
        timeFormatter: (time: Time) => {
          const d = toDateFromChartTime(time);
          if (!d) return '';
          const fmts = timeFmtsRef.current;
          if (interval === '1D' || interval === '1W') {
            return fmts.crosshairDate.format(d);
          }
          return `${fmts.crosshairDateTime.format(d)} ${fmts.shortTag}`;
        },
      },
      rightPriceScale: {
        borderColor: borderCol,
        minimumWidth: isCompactViewportRef.current ? 54 : 82,
        scaleMargins: {
          top: 0.08,
          bottom: activeIndicators.includes('volume')
            ? 0.22
            : activeIndicators.includes('orderflow')
            ? 0.13
            : 0.08,
        },
      },
      timeScale: {
        borderColor: borderCol,
        timeVisible: interval !== '1D' && interval !== '1W',
        secondsVisible: interval === '1m',
        rightOffset: 6,
        shiftVisibleRangeOnNewBar: false,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) => {
          const d = toDateFromChartTime(time);
          if (!d) return null;
          const fmts = timeFmtsRef.current;
          switch (tickMarkType) {
            case TickMarkType.Year:
              return fmts.year.format(d);
            case TickMarkType.Month:
              return fmts.month.format(d);
            case TickMarkType.DayOfMonth:
              return fmts.day.format(d);
            case TickMarkType.Time:
              return fmts.time.format(d);
            case TickMarkType.TimeWithSeconds:
              return fmts.timeSec.format(d);
            default:
              return fmts.time.format(d);
          }
        },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });

    chartRef.current = chart;

    const basePrecision = getPricePrecision(assetClass, symbol, last?.close ?? 100);
    const priceFormat = {
      type: 'price' as const,
      precision: basePrecision,
      minMove: Math.pow(10, -basePrecision),
    };

    const isOrderflowEnabled = activeIndicators.includes('orderflow');

    const initialLastUp = !last || last.close >= last.open;
    const initialPriceLineColor = getContrastingPriceLineColor(
      initialLastUp ? curSettings.upCandleColor : curSettings.downCandleColor,
      initialLastUp ? curSettings.borderUpColor : curSettings.borderDownColor,
      curSettings.chartBgColor
    );

    let mainSeries: ISeriesApi<SeriesType>;
    if (chartStyle === 'candles') {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: isOrderflowEnabled
          ? hexToRgba(curSettings.upCandleColor, 0.3)
          : curSettings.upCandleColor,
        downColor: isOrderflowEnabled
          ? hexToRgba(curSettings.downCandleColor, 0.3)
          : curSettings.downCandleColor,
        borderVisible: curSettings.showBorders,
        borderUpColor: curSettings.borderUpColor,
        borderDownColor: curSettings.borderDownColor,
        wickVisible: curSettings.showWicks,
        wickUpColor: curSettings.wickUpColor,
        wickDownColor: curSettings.wickDownColor,
        lastValueVisible: false,
        priceLineVisible: curSettings.showPriceLine,
        priceLineColor: initialPriceLineColor,
        priceLineStyle: LineStyle.Dotted,
        priceFormat,
      });
      mainSeries.setData(
        cloned.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    } else if (chartStyle === 'bars') {
      mainSeries = chart.addSeries(BarSeries, {
        upColor: curSettings.upCandleColor,
        downColor: curSettings.downCandleColor,
        lastValueVisible: false,
        priceLineVisible: curSettings.showPriceLine,
        priceLineColor: initialPriceLineColor,
        priceLineStyle: LineStyle.Dotted,
        priceFormat,
      });
      mainSeries.setData(
        cloned.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    } else if (chartStyle === 'area') {
      mainSeries = chart.addSeries(AreaSeries, {
        lineColor: '#14B8A6',
        topColor: 'rgba(20, 184, 166, 0.28)',
        bottomColor: 'rgba(20, 184, 166, 0.02)',
        lineWidth: 2,
        lastValueVisible: false,
        priceLineVisible: true,
        priceLineColor: '#14B8A6',
        priceLineStyle: LineStyle.Dotted,
        priceFormat,
      });
      mainSeries.setData(
        cloned.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        }))
      );
    } else {
      mainSeries = chart.addSeries(LineSeries, {
        color: '#38BDF8',
        lineWidth: 2,
        lastValueVisible: false,
        priceLineVisible: true,
        priceLineColor: '#38BDF8',
        priceLineStyle: LineStyle.Dotted,
        priceFormat,
      });
      mainSeries.setData(
        cloned.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        }))
      );
    }

    mainSeriesRef.current = mainSeries;

    // Volume
    volSeriesRef.current = null;
    if (activeIndicators.includes('volume') && cloned.some((c) => c.volume > 0)) {
      const volSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
        lastValueVisible: false,
        priceLineVisible: false,
      });
      chart.priceScale('volume').applyOptions({
        scaleMargins: {
          top: 0.8,
          bottom: 0,
        },
      });
      volSeries.setData(
        cloned.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color:
            c.close >= c.open
              ? hexToRgba(curSettings.upCandleColor, 0.35)
              : hexToRgba(curSettings.downCandleColor, 0.35),
        }))
      );
      volSeriesRef.current = volSeries;
    }

    // EMA 20
    emaSeriesRef.current = null;
    if (activeIndicators.includes('ema20')) {
      const emaData = computeEMA(cloned, 20);
      if (emaData.length > 0) {
        const emaSeries = chart.addSeries(LineSeries, {
          color: '#F59E0B',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          title: 'EMA 20',
          priceFormat,
        });
        emaSeries.setData(
          emaData.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
        );
        emaSeriesRef.current = emaSeries;
      }
    }

    // SMA 50
    smaSeriesRef.current = null;
    if (activeIndicators.includes('sma50')) {
      const smaData = computeSMA(cloned, 50);
      if (smaData.length > 0) {
        const smaSeries = chart.addSeries(LineSeries, {
          color: '#38BDF8',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          title: 'SMA 50',
          priceFormat,
        });
        smaSeries.setData(
          smaData.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
        );
        smaSeriesRef.current = smaSeries;
      }
    }

    // Bollinger Bands
    bbUpperSeriesRef.current = null;
    bbLowerSeriesRef.current = null;
    if (activeIndicators.includes('bb')) {
      const bb = computeBollingerBands(cloned, 20, 2);
      if (bb.upper.length > 0) {
        const upperSeries = chart.addSeries(LineSeries, {
          color: 'rgba(167, 139, 250, 0.8)',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat,
        });
        const lowerSeries = chart.addSeries(LineSeries, {
          color: 'rgba(167, 139, 250, 0.8)',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat,
        });
        upperSeries.setData(
          bb.upper.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
        );
        lowerSeries.setData(
          bb.lower.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
        );
        bbUpperSeriesRef.current = upperSeries;
        bbLowerSeriesRef.current = lowerSeries;
      }
    }

    // RSI (14)
    rsiSeriesRef.current = null;
    if (activeIndicators.includes('rsi')) {
      const rsiData = computeRSI(cloned, 14);
      if (rsiData.length > 0) {
        const rsiSeries = chart.addSeries(
          LineSeries,
          {
            color: '#C084FC',
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            title: 'RSI 14',
          },
          1
        );
        rsiSeries.setData(
          rsiData.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
        );
        rsiSeries.createPriceLine({
          price: 70,
          color: 'rgba(239, 83, 80, 0.5)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
        });
        rsiSeries.createPriceLine({
          price: 30,
          color: 'rgba(38, 166, 154, 0.5)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
        });
        const panes = chart.panes();
        if (panes[1]) {
          panes[1].setHeight(110);
        }
        rsiSeriesRef.current = rsiSeries;
      }
    }

    // Show comfortable latest ~180 candles on initial open (or 24 when orderflow enabled), or preserve user's panned range
    const justEnabledOrderflow = isOrderflowEnabled && !prevOrderflowActiveRef.current;
    prevOrderflowActiveRef.current = isOrderflowEnabled;

    if (prevMarketKeyRef.current !== marketKey || !savedRangeRef.current) {
      if (cloned.length > (isOrderflowEnabled ? 30 : 200)) {
        const span = isOrderflowEnabled ? 24 : 180;
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, cloned.length - span),
          to: cloned.length + (isOrderflowEnabled ? 2 : 6),
        });
      } else {
        chart.timeScale().fitContent();
      }
      prevMarketKeyRef.current = marketKey;
      const initRange = chart.timeScale().getVisibleLogicalRange();
      savedRangeRef.current = initRange;
      isScrolledLeftRef.current = false;
      setIsScrolledLeft(false);
      setIsAtEarliestEdge(Boolean(initRange && initRange.from <= 15));
    } else if (cloned.length > 0) {
      if (justEnabledOrderflow) {
        const cur = savedRangeRef.current;
        if (cur && cur.to - cur.from > 36) {
          const endTo = Math.min(cloned.length + 2, cur.to);
          savedRangeRef.current = {
            from: Math.max(0, endTo - 24) as Logical,
            to: endTo as Logical,
          };
        }
      }
      const curRange = savedRangeRef.current;
      if (curRange && curRange.to > 1 && curRange.from < cloned.length - 1) {
        chart.timeScale().setVisibleLogicalRange(curRange);
        setIsAtEarliestEdge(curRange.from <= 15);
      } else {
        const span = isOrderflowEnabled ? 24 : 180;
        const fallbackRange: LogicalRange = {
          from: Math.max(0, cloned.length - span) as Logical,
          to: (cloned.length + (isOrderflowEnabled ? 2 : 6)) as Logical,
        };
        savedRangeRef.current = fallbackRange;
        chart.timeScale().setVisibleLogicalRange(fallbackRange);
        setIsAtEarliestEdge(fallbackRange.from <= 15);
      }
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        setHoveredCandle(null);
        return;
      }
      const match = candleByTimeRef.current.get(param.time);
      if (!match) {
        setHoveredCandle(null);
        return;
      }
      setHoveredCandle(buildReadout(match));
    });

    const handleVisibleChange = (range: LogicalRange | null) => {
      if (range) {
        savedRangeRef.current = range;
        setIsAtEarliestEdge(range.from <= 15);
        if (
          range.from < 60 &&
          hasMoreHistoryRef.current &&
          !loadingMoreHistoryRef.current &&
          !isReplayModeRef.current
        ) {
          const oldest = workingCandlesRef.current[0];
          if (oldest) {
            onLoadMoreHistoryRef.current(oldest.time);
          }
        }
      } else {
        setIsAtEarliestEdge(false);
      }
      const scrolledLeft = chart.timeScale().scrollPosition() < -2;
      isScrolledLeftRef.current = scrolledLeft;
      setIsScrolledLeft(scrolledLeft);
      requestAnimationFrame(() => {
        syncPriceTagCoordinate();
        renderOverlayRef.current();
      });
    };
    const handleSizeChange = () => {
      requestAnimationFrame(() => {
        syncPriceTagCoordinate();
        renderOverlayRef.current();
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleChange);
    chart.timeScale().subscribeSizeChange(handleSizeChange);

    // Also sync drawings/price-tag during vertical price-scale drag or mouse wheel zoom
    const onPointerDragSync = (ev: PointerEvent) => {
      if (ev.buttons > 0) {
        requestAnimationFrame(() => {
          syncPriceTagCoordinate();
          renderOverlayRef.current();
        });
      }
    };
    const onWheelSync = () => {
      requestAnimationFrame(() => {
        syncPriceTagCoordinate();
        renderOverlayRef.current();
      });
    };
    el.addEventListener('pointermove', onPointerDragSync);
    el.addEventListener('wheel', onWheelSync, { passive: true });

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });
          requestAnimationFrame(() => {
            syncPriceTagCoordinate();
            renderOverlayRef.current();
          });
        }
      }
    });
    resizeObserver.observe(el);

    requestAnimationFrame(() => {
      syncPriceTagCoordinate();
      renderOverlayRef.current();
    });

    return () => {
      resizeObserver.disconnect();
      el.removeEventListener('pointermove', onPointerDragSync);
      el.removeEventListener('wheel', onWheelSync);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleChange);
      chart.timeScale().unsubscribeSizeChange(handleSizeChange);
      priceLinesRef.current = [];
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volSeriesRef.current = null;
      emaSeriesRef.current = null;
      smaSeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      rsiSeriesRef.current = null;
    };
  }, [candles, chartStyle, activeIndicators, interval, symbol, assetClass, syncPriceTagCoordinate]);

  // Apply ChartSettings changes live without destroying or resetting scroll position
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries) return;

    const borderCol = isLightTheme ? 'rgba(148, 163, 184, 0.25)' : 'rgba(148, 163, 184, 0.14)';
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: settings.chartBgColor },
        textColor: settings.axisTextColor,
        fontSize: isCompactViewport ? 10 : 11,
      },
      grid: {
        vertLines: { visible: settings.gridVisible, color: settings.gridColor },
        horzLines: { visible: settings.gridVisible, color: settings.gridColor },
      },
      crosshair: {
        vertLine: {
          color: settings.crosshairColor,
          labelBackgroundColor: isLightTheme ? '#334155' : '#1E293B',
        },
        horzLine: {
          color: settings.crosshairColor,
          labelBackgroundColor: isLightTheme ? '#334155' : '#1E293B',
        },
      },
      rightPriceScale: {
        borderColor: borderCol,
        minimumWidth: isCompactViewport ? 54 : 82,
      },
      timeScale: {
        borderColor: borderCol,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) => {
          const d = toDateFromChartTime(time);
          if (!d) return null;
          switch (tickMarkType) {
            case TickMarkType.Year:
              return timeFmts.year.format(d);
            case TickMarkType.Month:
              return timeFmts.month.format(d);
            case TickMarkType.DayOfMonth:
              return timeFmts.day.format(d);
            case TickMarkType.Time:
              return timeFmts.time.format(d);
            case TickMarkType.TimeWithSeconds:
              return timeFmts.timeSec.format(d);
            default:
              return timeFmts.time.format(d);
          }
        },
      },
      localization: {
        timeFormatter: (time: Time) => {
          const d = toDateFromChartTime(time);
          if (!d) return '';
          if (interval === '1D' || interval === '1W') {
            return timeFmts.crosshairDate.format(d);
          }
          return `${timeFmts.crosshairDateTime.format(d)} ${timeFmts.shortTag}`;
        },
      },
    });

    const isOrderflowEnabled = activeIndicators.includes('orderflow');
    const liveList = workingCandlesRef.current;
    const liveTail = liveList[liveList.length - 1];
    const liveTailUp = !liveTail || liveTail.close >= liveTail.open;
    const contrastingLineCol = getContrastingPriceLineColor(
      liveTailUp ? settings.upCandleColor : settings.downCandleColor,
      liveTailUp ? settings.borderUpColor : settings.borderDownColor,
      settings.chartBgColor
    );

    if (chartStyle === 'candles') {
      mainSeries.applyOptions({
        upColor: isOrderflowEnabled
          ? hexToRgba(settings.upCandleColor, 0.3)
          : settings.upCandleColor,
        downColor: isOrderflowEnabled
          ? hexToRgba(settings.downCandleColor, 0.3)
          : settings.downCandleColor,
        borderVisible: settings.showBorders,
        borderUpColor: settings.borderUpColor,
        borderDownColor: settings.borderDownColor,
        wickVisible: settings.showWicks,
        wickUpColor: settings.wickUpColor,
        wickDownColor: settings.wickDownColor,
        priceLineVisible: settings.showPriceLine,
        priceLineColor: contrastingLineCol,
      });
    } else if (chartStyle === 'bars') {
      mainSeries.applyOptions({
        upColor: settings.upCandleColor,
        downColor: settings.downCandleColor,
        priceLineVisible: settings.showPriceLine,
        priceLineColor: contrastingLineCol,
      });
    } else {
      mainSeries.applyOptions({
        priceLineVisible: settings.showPriceLine,
      });
    }

    if (volSeriesRef.current && workingCandlesRef.current.length > 0) {
      volSeriesRef.current.setData(
        workingCandlesRef.current.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color:
            c.close >= c.open
              ? hexToRgba(settings.upCandleColor, 0.35)
              : hexToRgba(settings.downCandleColor, 0.35),
        }))
      );
    }

    requestAnimationFrame(() => renderOverlayRef.current());
  }, [settings, isLightTheme, timeFmts, chartStyle, activeIndicators, interval, isCompactViewport]);

  // Sync horizontal price lines independently without recreating the chart or moving scroll position
  useEffect(() => {
    const mainSeries = mainSeriesRef.current;
    if (!mainSeries) return;

    for (const line of priceLinesRef.current) {
      try {
        mainSeries.removePriceLine(line);
      } catch {
        // Ignore if series was disposed
      }
    }
    priceLinesRef.current = priceLevels.map((lvl) =>
      mainSeries.createPriceLine({
        price: lvl.price,
        color: lvl.color,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: lvl.label,
      })
    );
  }, [priceLevels, candles, chartStyle, activeIndicators, interval, symbol]);

  // Prepend older historical candles in-place when user scrolls left (preserving exact viewport)
  useEffect(() => {
    if (!olderCandlesBatch || olderCandlesBatch.nonce === lastAppliedBatchNonceRef.current) return;
    if (
      olderCandlesBatch.symbol.toUpperCase() !== symbol.toUpperCase() ||
      olderCandlesBatch.interval !== interval
    ) {
      return;
    }
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    const current = workingCandlesRef.current;
    if (!chart || !mainSeries || current.length === 0) return;

    const sanitizedBatch = sanitizeCandlesForInterval(
      olderCandlesBatch.candles,
      interval,
      assetClass
    );
    const earliestExisting = current[0].time;
    const seen = new Set<number>();
    const olderClean: OhlcvCandle[] = [];
    for (const c of sanitizedBatch) {
      if (c.time < earliestExisting && !seen.has(c.time)) {
        seen.add(c.time);
        olderClean.push({ ...c });
      }
    }
    olderClean.sort((a, b) => a.time - b.time);
    lastAppliedBatchNonceRef.current = olderCandlesBatch.nonce;
    if (olderClean.length === 0) return;

    const prevRange = chart.timeScale().getVisibleLogicalRange();
    const prepended = olderClean.length;
    const merged = [...olderClean, ...current];
    workingCandlesRef.current = merged;

    for (const c of olderClean) {
      candleByTimeRef.current.set(c.time, c);
    }

    if (chartStyle === 'candles' || chartStyle === 'bars') {
      mainSeries.setData(
        merged.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    } else {
      mainSeries.setData(
        merged.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        }))
      );
    }

    if (volSeriesRef.current) {
      volSeriesRef.current.setData(
        merged.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color:
            c.close >= c.open
              ? hexToRgba(settingsRef.current.upCandleColor, 0.35)
              : hexToRgba(settingsRef.current.downCandleColor, 0.35),
        }))
      );
    }

    if (emaSeriesRef.current) {
      emaSeriesRef.current.setData(
        computeEMA(merged, 20).map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
    }

    if (smaSeriesRef.current) {
      smaSeriesRef.current.setData(
        computeSMA(merged, 50).map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
    }

    if (bbUpperSeriesRef.current && bbLowerSeriesRef.current) {
      const bb = computeBollingerBands(merged, 20, 2);
      bbUpperSeriesRef.current.setData(
        bb.upper.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
      bbLowerSeriesRef.current.setData(
        bb.lower.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
    }

    if (rsiSeriesRef.current) {
      rsiSeriesRef.current.setData(
        computeRSI(merged, 14).map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
    }

    if (prevRange) {
      const shifted: LogicalRange = {
        from: (prevRange.from + prepended) as Logical,
        to: (prevRange.to + prepended) as Logical,
      };
      savedRangeRef.current = shifted;
      chart.timeScale().setVisibleLogicalRange(shifted);
    }

    setOldestLoadedTime(merged[0]?.time ?? null);
    requestAnimationFrame(() => {
      syncPriceTagCoordinate();
      renderOverlayRef.current();
    });
  }, [olderCandlesBatch, symbol, interval, chartStyle, syncPriceTagCoordinate]);

  // Keep earliest-edge banner state synced whenever history pagination or chart data updates
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) {
      setIsAtEarliestEdge(false);
      return;
    }
    const vr = chart.timeScale().getVisibleLogicalRange();
    setIsAtEarliestEdge(Boolean(vr && vr.from <= 15));
  }, [candles, olderCandlesBatch, hasMoreHistory, loadingMoreHistory, loading, symbol, interval]);

  // Smoothly update chart series in-place during Bar Replay (no flicker or chart recreation)
  useEffect(() => {
    const nextCutoff = replayCutoffIndex ?? null;
    if (prevReplayCutoffRef.current === nextCutoff) return;
    const prevCutoff = prevReplayCutoffRef.current;
    prevReplayCutoffRef.current = nextCutoff;

    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries || candles.length === 0) return;

    const sliced = (
      nextCutoff !== null && nextCutoff >= 0 && nextCutoff < candles.length
        ? candles.slice(0, nextCutoff + 1)
        : candles
    ).map((c) => ({ ...c }));

    workingCandlesRef.current = sliced;
    const map = new Map<number, OhlcvCandle>();
    for (const c of sliced) {
      map.set(c.time, c);
    }
    candleByTimeRef.current = map;
    setOldestLoadedTime(sliced[0]?.time ?? null);

    if (chartStyle === 'candles' || chartStyle === 'bars') {
      mainSeries.setData(
        sliced.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    } else {
      mainSeries.setData(
        sliced.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        }))
      );
    }

    if (volSeriesRef.current) {
      volSeriesRef.current.setData(
        sliced.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color:
            c.close >= c.open
              ? hexToRgba(settingsRef.current.upCandleColor, 0.35)
              : hexToRgba(settingsRef.current.downCandleColor, 0.35),
        }))
      );
    }

    if (emaSeriesRef.current) {
      emaSeriesRef.current.setData(
        computeEMA(sliced, 20).map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
    }

    if (smaSeriesRef.current) {
      smaSeriesRef.current.setData(
        computeSMA(sliced, 50).map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
    }

    if (bbUpperSeriesRef.current && bbLowerSeriesRef.current) {
      const bb = computeBollingerBands(sliced, 20, 2);
      bbUpperSeriesRef.current.setData(
        bb.upper.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
      bbLowerSeriesRef.current.setData(
        bb.lower.map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
    }

    if (rsiSeriesRef.current) {
      rsiSeriesRef.current.setData(
        computeRSI(sliced, 14).map((d) => ({ time: d.time as UTCTimestamp, value: d.value }))
      );
    }

    const last = sliced[sliced.length - 1];
    if (last) {
      livePriceRef.current = last.close;
      setLiveReadout(buildReadout(last));
      const isUpBar = last.close >= last.open;
      const activeColor = getContrastingPriceLineColor(
        isUpBar ? settingsRef.current.upCandleColor : settingsRef.current.downCandleColor,
        isUpBar ? settingsRef.current.borderUpColor : settingsRef.current.borderDownColor,
        settingsRef.current.chartBgColor
      );
      if (chartStyle === 'candles' || chartStyle === 'bars') {
        mainSeries.applyOptions({ priceLineColor: activeColor });
      }
    } else {
      livePriceRef.current = null;
      setLiveReadout(null);
    }

    const cur = chart.timeScale().getVisibleLogicalRange();
    if (nextCutoff !== null) {
      const span = cur ? Math.max(24, cur.to - cur.from) : 140;
      if (prevCutoff !== null && nextCutoff === prevCutoff + 1 && cur) {
        if (sliced.length - 1 > cur.to - 4) {
          const shifted: LogicalRange = {
            from: (cur.from + 1) as Logical,
            to: (cur.to + 1) as Logical,
          };
          savedRangeRef.current = shifted;
          chart.timeScale().setVisibleLogicalRange(shifted);
        }
      } else if (!cur || sliced.length - 1 < cur.from || sliced.length - 1 > cur.to - 2 || prevCutoff === null) {
        const nextRange: LogicalRange = {
          from: Math.max(0, sliced.length - Math.round(span * 0.78)) as Logical,
          to: (sliced.length + Math.max(6, Math.round(span * 0.22))) as Logical,
        };
        savedRangeRef.current = nextRange;
        chart.timeScale().setVisibleLogicalRange(nextRange);
      }
    } else if (prevCutoff !== null) {
      const span = cur ? Math.max(24, cur.to - cur.from) : 180;
      const nextRange: LogicalRange = {
        from: Math.max(0, sliced.length - span) as Logical,
        to: (sliced.length + (activeIndicators.includes('orderflow') ? 2 : 6)) as Logical,
      };
      savedRangeRef.current = nextRange;
      chart.timeScale().setVisibleLogicalRange(nextRange);
    }

    requestAnimationFrame(() => {
      syncPriceTagCoordinate();
      renderOverlayRef.current();
    });
  }, [replayCutoffIndex, candles, chartStyle, activeIndicators, assetClass, symbol, syncPriceTagCoordinate]);

  // Apply every real-time tick in-place across the active timeframe without resetting zoom/pan
  useEffect(() => {
    if (
      !latestTick ||
      latestTick.marketOpen === false ||
      !marketOpen ||
      typeof latestTick.price !== 'number' ||
      isReplayModeRef.current
    ) {
      return;
    }
    if (latestTick.symbol.toUpperCase() !== symbol.toUpperCase()) return;

    const mainSeries = mainSeriesRef.current;
    const list = workingCandlesRef.current;
    if (!mainSeries || list.length === 0) return;

    const last = list[list.length - 1];
    const step = INTERVAL_SECONDS[interval];
    const now = latestTick.serverTime;
    const isSessionEquity = assetClass === 'stock' || assetClass === 'index';

    const { bucketTime: rawBucketTime, nextCloseTime: bucketNextClose } =
      getCandleBucketBounds(now, interval);

    let candidateTime = rawBucketTime;
    let lastBucketTime = getCandleBucketBounds(last.time, interval).bucketTime;
    let effectiveNextClose = bucketNextClose;

    if (interval === '1D') {
      const sameUtcDay = Math.floor(now / 86400) === Math.floor(last.time / 86400);
      candidateTime = sameUtcDay ? last.time : rawBucketTime;
      lastBucketTime = last.time;
    } else if (interval === '1W') {
      const lastWeek = getCandleBucketBounds(last.time, '1W').bucketTime;
      candidateTime = lastWeek === rawBucketTime ? last.time : rawBucketTime;
      lastBucketTime = lastWeek;
    } else if (interval === '1h' && isSessionEquity) {
      const sessionOffset = last.time % 3600;
      const shifted = Math.floor((now - sessionOffset) / 3600) * 3600 + sessionOffset;
      candidateTime = shifted;
      lastBucketTime = last.time;
      effectiveNextClose = shifted + 3600;
    }

    const elapsedSteps =
      candidateTime > last.time
        ? Math.max(1, Math.round((candidateTime - lastBucketTime) / step))
        : 0;

    const marketLag = latestTick.marketTime ? now - latestTick.marketTime : 0;
    const isMarketActive =
      assetClass === 'crypto' ||
      (!isMarketClosedBySchedule(assetClass, now * 1000) &&
        marketLag <= Math.max(step, 900));

    // Only trigger silent backfill when market is actively trading and user is near the latest bars
    if (
      elapsedSteps > 1 &&
      isMarketActive &&
      candidateTime > last.time &&
      !isScrolledLeftRef.current
    ) {
      onRequestSilentRefreshRef.current?.();
      if (elapsedSteps > 30) {
        return;
      }
    }

    const pushSeriesPoint = (bar: OhlcvCandle) => {
      candleByTimeRef.current.set(bar.time, bar);
      if (chartStyle === 'candles' || chartStyle === 'bars') {
        mainSeries.update({
          time: bar.time as UTCTimestamp,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        });
      } else {
        mainSeries.update({
          time: bar.time as UTCTimestamp,
          value: bar.close,
        });
      }
      if (volSeriesRef.current && bar.volume > 0) {
        const up = bar.close >= bar.open;
        volSeriesRef.current.update({
          time: bar.time as UTCTimestamp,
          value: bar.volume,
          color: up
            ? hexToRgba(settingsRef.current.upCandleColor, 0.35)
            : hexToRgba(settingsRef.current.downCandleColor, 0.35),
        });
      }
      const tailSlice = list.length > 260 ? list.slice(-260) : list;
      if (emaSeriesRef.current) {
        const emaData = computeEMA(tailSlice, 20);
        const tail = emaData[emaData.length - 1];
        if (tail) emaSeriesRef.current.update({ time: tail.time as UTCTimestamp, value: tail.value });
      }
      if (smaSeriesRef.current) {
        const smaData = computeSMA(tailSlice, 50);
        const tail = smaData[smaData.length - 1];
        if (tail) smaSeriesRef.current.update({ time: tail.time as UTCTimestamp, value: tail.value });
      }
      if (bbUpperSeriesRef.current && bbLowerSeriesRef.current) {
        const bb = computeBollingerBands(tailSlice, 20, 2);
        const upperTail = bb.upper[bb.upper.length - 1];
        const lowerTail = bb.lower[bb.lower.length - 1];
        if (upperTail && lowerTail) {
          bbUpperSeriesRef.current.update({ time: upperTail.time as UTCTimestamp, value: upperTail.value });
          bbLowerSeriesRef.current.update({ time: lowerTail.time as UTCTimestamp, value: lowerTail.value });
        }
      }
      if (rsiSeriesRef.current) {
        const rsiData = computeRSI(tailSlice, 14);
        const tail = rsiData[rsiData.length - 1];
        if (tail) rsiSeriesRef.current.update({ time: tail.time as UTCTimestamp, value: tail.value });
      }
    };

    let activeCandle: OhlcvCandle;
    let openedNewBar = false;
    const hasDirectionalTick =
      latestTick.tickDirection === 'up' || latestTick.tickDirection === 'down';
    const isBuyTick =
      latestTick.tickDirection === 'up' ||
      (latestTick.tickDirection === 'flat' && latestTick.price >= last.close);

    if (elapsedSteps > 0 && isMarketActive && candidateTime > last.time) {
      // Fill any intermediate skipped aligned bar timestamps sequentially before opening candidateTime
      for (let k = 1; k < elapsedSteps; k++) {
        const fillTime = lastBucketTime + k * step;
        if (fillTime <= last.time || fillTime >= candidateTime) continue;
        const fillBar: OhlcvCandle = {
          time: fillTime,
          open: last.close,
          high: last.close,
          low: last.close,
          close: last.close,
          volume: 0,
          buyVol: 0,
          sellVol: 0,
        };
        list.push(fillBar);
        pushSeriesPoint(fillBar);
      }

      activeCandle = {
        time: candidateTime,
        open: last.close,
        high: Math.max(last.close, latestTick.price),
        low: Math.min(last.close, latestTick.price),
        close: latestTick.price,
        volume: 1,
        buyVol: isBuyTick ? 1 : 0,
        sellVol: isBuyTick ? 0 : 1,
      };
      list.push(activeCandle);
      setNextCloseTime(effectiveNextClose);
      openedNewBar = true;
    } else {
      const prevTotals =
        typeof last.buyVol === 'number' && typeof last.sellVol === 'number'
          ? { buyVol: last.buyVol, sellVol: last.sellVol }
          : {
              buyVol: Math.round((last.volume || 0) * (last.close >= last.open ? 0.55 : 0.45)),
              sellVol: Math.round((last.volume || 0) * (last.close >= last.open ? 0.45 : 0.55)),
            };

      const buyAdd = hasDirectionalTick && latestTick.tickDirection === 'up' ? 1 : 0;
      const sellAdd = hasDirectionalTick && latestTick.tickDirection === 'down' ? 1 : 0;
      const volAdd = buyAdd + sellAdd;

      activeCandle = {
        ...last,
        high: Math.max(last.high, latestTick.price),
        low: Math.min(last.low, latestTick.price),
        close: latestTick.price,
        volume: (last.volume || 0) + volAdd,
        buyVol: prevTotals.buyVol + buyAdd,
        sellVol: prevTotals.sellVol + sellAdd,
      };
      list[list.length - 1] = activeCandle;
      setNextCloseTime(effectiveNextClose);
    }

    livePriceRef.current = activeCandle.close;

    const isCandleUp = activeCandle.close >= activeCandle.open;
    const activeColor = getContrastingPriceLineColor(
      isCandleUp ? settingsRef.current.upCandleColor : settingsRef.current.downCandleColor,
      isCandleUp ? settingsRef.current.borderUpColor : settingsRef.current.borderDownColor,
      settingsRef.current.chartBgColor
    );
    pushSeriesPoint(activeCandle);
    if (chartStyle === 'candles' || chartStyle === 'bars') {
      mainSeries.applyOptions({ priceLineColor: activeColor });
    }

    if (openedNewBar && chartRef.current && chartRef.current.timeScale().scrollPosition() >= -1) {
      chartRef.current.timeScale().scrollToRealTime();
    }

    setLiveReadout(buildReadout(activeCandle));

    if (latestTick.tickDirection === 'up' || latestTick.tickDirection === 'down') {
      setTickPulse(latestTick.tickDirection);
    }

    requestAnimationFrame(() => {
      syncPriceTagCoordinate();
      renderOverlayRef.current();
    });
  }, [latestTick, marketOpen, symbol, interval, chartStyle, assetClass, syncPriceTagCoordinate]);

  useEffect(() => {
    if (!tickPulse) return;
    const t = window.setTimeout(() => setTickPulse(null), 450);
    return () => window.clearTimeout(t);
  }, [tickPulse]);

  const setChartCursor = useCallback((cursor: string) => {
    const el = containerRef.current;
    if (!el) return;
    el.style.cursor = cursor;
    const table = el.querySelector('table') as HTMLElement | null;
    if (table) table.style.cursor = cursor;
    el.querySelectorAll('canvas').forEach((canvasEl) => {
      canvasEl.style.cursor = cursor;
    });
  }, []);

  // Cursor-mode drag-to-extend, resize, and move via window listeners
  const beginDragSession = useCallback(
    (session: DragSession, cursor: string) => {
      dragSessionRef.current = session;
      activeEditDrawingRef.current = session.originalDrawing;
      document.body.style.cursor = cursor;
      setChartCursor(cursor);

      chartRef.current?.applyOptions({
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: false,
          horzTouchDrag: false,
          vertTouchDrag: false,
        },
      });

      const onWindowMove = (ev: PointerEvent) => {
        const active = dragSessionRef.current;
        if (!active) return;

        const el = containerRef.current;
        const conv = getCoordConverter();
        const hit = clientToChartPoint(ev.clientX, ev.clientY);
        if (!el || !conv || !hit) return;

        const dist = Math.hypot(hit.x - active.startPx.x, hit.y - active.startPx.y);
        if (!active.hasMoved && dist >= 3) {
          active.hasMoved = true;
        }
        if (!active.hasMoved) return;

        const updated = applyDrawingDrag(
          active,
          hit.point,
          hit.logical,
          conv,
          ev.shiftKey
        );
        activeEditDrawingRef.current = updated;
        requestAnimationFrame(() => renderOverlayRef.current());
      };

      const finishDrag = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onWindowMove);
        window.removeEventListener('pointerup', finishDrag);
        window.removeEventListener('pointercancel', finishDrag);

        document.body.style.cursor = '';

        chartRef.current?.applyOptions({
          handleScroll: {
            mouseWheel: true,
            pressedMouseMove: true,
            horzTouchDrag: true,
            vertTouchDrag: true,
          },
        });

        const active = dragSessionRef.current;
        const finalDrawing = activeEditDrawingRef.current;
        dragSessionRef.current = null;

        if (active?.hasMoved && finalDrawing) {
          onUpdateDrawingRef.current(finalDrawing);
        } else {
          activeEditDrawingRef.current = null;
        }

        const el = containerRef.current;
        const conv = getCoordConverter();
        if (el && conv) {
          const rect = el.getBoundingClientRect();
          const px = ev.clientX - rect.left;
          const py = ev.clientY - rect.top;
          const effectiveDrawings =
            active?.hasMoved && finalDrawing
              ? drawingsRef.current.map((d) => (d.id === finalDrawing.id ? finalDrawing : d))
              : drawingsRef.current;
          const ctx = overlayCanvasRef.current?.getContext('2d') ?? null;
          const nextHit = hitTestDrawings(
            px,
            py,
            effectiveDrawings,
            selectedDrawingIdRef.current,
            conv,
            ctx
          );
          hoveredDrawingIdRef.current = nextHit ? nextHit.drawing.id : null;
          setChartCursor(nextHit ? nextHit.cursor : '');
        } else {
          setChartCursor('');
        }

        requestAnimationFrame(() => renderOverlayRef.current());
      };

      window.addEventListener('pointermove', onWindowMove);
      window.addEventListener('pointerup', finishDrag);
      window.addEventListener('pointercancel', finishDrag);
    },
    [clientToChartPoint, getCoordConverter, setChartCursor]
  );

  const openContextMenuAtClientPos = useCallback(
    (clientX: number, clientY: number) => {
      if (replaySelecting || activeTool !== 'cursor') return;

      const el = containerRef.current;
      const wrapper = chartWrapperRef.current;
      const series = mainSeriesRef.current;
      const conv = getCoordConverter();
      if (!el || !wrapper) return;

      const elRect = el.getBoundingClientRect();
      const wrapRect = wrapper.getBoundingClientRect();
      const canvasX = clientX - elRect.left;
      const canvasY = clientY - elRect.top;

      const rawPrice = series ? series.coordinateToPrice(canvasY) : null;
      const cursorPrice =
        rawPrice !== null && Number.isFinite(rawPrice) ? Number(rawPrice) : null;

      let hitDrawingId: string | null = null;
      if (conv && canvasX >= 0 && canvasY >= 0 && canvasX <= conv.plotW && canvasY <= conv.plotH) {
        const ctx = overlayCanvasRef.current?.getContext('2d') ?? null;
        const hit = hitTestDrawings(
          canvasX,
          canvasY,
          drawingsRef.current,
          selectedDrawingIdRef.current,
          conv,
          ctx
        );
        if (hit) {
          hitDrawingId = hit.drawing.id;
          if (hit.drawing.id !== selectedDrawingIdRef.current) {
            onSelectDrawing(hit.drawing.id);
          }
        }
      }

      const menuW = Math.min(244, Math.max(180, wrapRect.width - 16));
      const menuH = Math.min(350, Math.max(200, wrapRect.height - 16));
      const relX = clientX - wrapRect.left;
      const relY = clientY - wrapRect.top;
      const x = Math.max(8, Math.min(relX, Math.max(8, wrapRect.width - menuW - 8)));
      const y = Math.max(8, Math.min(relY, Math.max(8, wrapRect.height - menuH - 8)));

      setEditPaletteOpen(false);
      setContextMenu({ x, y, cursorPrice, hitDrawingId });
    },
    [replaySelecting, activeTool, getCoordConverter, onSelectDrawing]
  );

  // Cursor-mode capture handlers on chart viewport (never blocks buttons outside viewport)
  const handleViewportPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      lastTouchTimeRef.current = Date.now();
      const el = containerRef.current;
      if (!e.isPrimary || replaySelecting || activeTool !== 'cursor' || contextMenu || !el) {
        touchTapCandidateRef.current = null;
        if (!e.isPrimary) lastTouchTapRef.current = null;
      } else {
        const rect = el.getBoundingClientRect();
        touchTapCandidateRef.current = {
          downTime: Date.now(),
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        };
      }
    }

    if (activeTool !== 'cursor' || e.button !== 0) return;

    const el = containerRef.current;
    const conv = getCoordConverter();
    if (!el || !conv) return;

    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (x < 0 || y < 0 || x > conv.plotW || y > conv.plotH) return;

    const ctx = overlayCanvasRef.current?.getContext('2d') ?? null;
    const hit = hitTestDrawings(
      x,
      y,
      drawingsRef.current,
      selectedDrawingIdRef.current,
      conv,
      ctx
    );

    if (!hit) {
      pointerDownPosRef.current = { x, y };
      return;
    }

    // Edge/endpoint hits resize immediately; body hits over the drawing move it
    const chartPt = clientToChartPoint(e.clientX, e.clientY);
    if (!chartPt) return;

    e.stopPropagation();
    e.preventDefault();
    pointerDownPosRef.current = null;

    if (hit.drawing.id !== selectedDrawingIdRef.current) {
      onSelectDrawingRef.current(hit.drawing.id);
    }

    beginDragSession(
      {
        drawingId: hit.drawing.id,
        mode: hit.kind === 'handle' ? 'handle' : 'move',
        handleId: hit.handleId,
        originalDrawing: cloneDrawing(hit.drawing),
        startPoint: chartPt.point,
        startLogical: chartPt.logical,
        startPx: { x, y },
        hasMoved: false,
      },
      hit.kind === 'handle' ? hit.cursor : 'grabbing'
    );
  };

  const handleViewportPointerMoveCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool !== 'cursor' || dragSessionRef.current) return;
    const el = containerRef.current;
    const conv = getCoordConverter();
    if (!el || !conv) return;

    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (x < 0 || y < 0 || x > conv.plotW || y > conv.plotH) {
      if (hoveredDrawingIdRef.current !== null) {
        hoveredDrawingIdRef.current = null;
        requestAnimationFrame(() => renderOverlayRef.current());
      }
      setChartCursor('');
      return;
    }

    const ctx = overlayCanvasRef.current?.getContext('2d') ?? null;
    const hit = hitTestDrawings(
      x,
      y,
      drawingsRef.current,
      selectedDrawingIdRef.current,
      conv,
      ctx
    );

    const nextHoverId = hit ? hit.drawing.id : null;
    if (nextHoverId !== hoveredDrawingIdRef.current) {
      hoveredDrawingIdRef.current = nextHoverId;
      requestAnimationFrame(() => renderOverlayRef.current());
    }

    if (hit) {
      setChartCursor(hit.cursor);
    } else {
      setChartCursor('');
    }
  };

  const handleViewportPointerUpCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      e.pointerType !== 'touch' ||
      !e.isPrimary ||
      !touchTapCandidateRef.current ||
      activeTool !== 'cursor' ||
      replaySelecting
    ) {
      return;
    }

    const tapCand = touchTapCandidateRef.current;
    touchTapCandidateRef.current = null;
    lastTouchTimeRef.current = Date.now();

    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const upX = e.clientX - rect.left;
    const upY = e.clientY - rect.top;
    const now = Date.now();
    const moved = Math.hypot(upX - tapCand.x, upY - tapCand.y);
    const duration = now - tapCand.downTime;

    if (moved <= 14 && duration <= 320 && (!dragSessionRef.current || !dragSessionRef.current.hasMoved)) {
      const prev = lastTouchTapRef.current;
      if (prev && now - prev.time <= 360 && Math.hypot(upX - prev.x, upY - prev.y) <= 38) {
        lastTouchTapRef.current = null;
        e.preventDefault();
        e.stopPropagation();
        pointerDownPosRef.current = null;
        openContextMenuAtClientPos(e.clientX, e.clientY);
        return;
      }
      lastTouchTapRef.current = { time: now, x: upX, y: upY };
    } else {
      lastTouchTapRef.current = null;
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool !== 'cursor' || !pointerDownPosRef.current) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const upX = e.clientX - rect.left;
    const upY = e.clientY - rect.top;
    const down = pointerDownPosRef.current;
    pointerDownPosRef.current = null;

    if (Math.hypot(upX - down.x, upY - down.y) <= 4) {
      if (down.candidateDrawingId) {
        onSelectDrawing(down.candidateDrawingId);
      } else {
        onSelectDrawing(null);
      }
    }
  };

  const handleViewportDoubleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTool !== 'cursor') return;
    if (Date.now() - lastTouchTimeRef.current < 600) return;

    const el = containerRef.current;
    const conv = getCoordConverter();
    if (!el || !conv) return;

    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const ctx = overlayCanvasRef.current?.getContext('2d') ?? null;
    const hit = hitTestDrawings(
      x,
      y,
      drawingsRef.current,
      selectedDrawingIdRef.current,
      conv,
      ctx
    );

    if (hit && hit.drawing.type === 'text' && hit.drawing.points[0]) {
      e.stopPropagation();
      e.preventDefault();
      const tx = conv.timeToX(hit.drawing.points[0].time) ?? x;
      const ty = conv.priceToY(hit.drawing.points[0].price) ?? y;
      setPendingText({
        x: tx,
        y: ty,
        point: hit.drawing.points[0],
        value: hit.drawing.text ?? '',
        editingDrawingId: hit.drawing.id,
      });
    }
  };

  const handleViewportContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (replaySelecting || activeTool !== 'cursor') return;
    e.preventDefault();
    openContextMenuAtClientPos(e.clientX, e.clientY);
  };

  // Interactive drawing surface events when a drawing tool is active
  const handleDrawPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      setDraftPoints([]);
      setHoverPoint(null);
      drawStartPxRef.current = null;
      onSelectTool('cursor');
      return;
    }
    if (e.button !== 0 || activeTool === 'cursor') return;

    const hit = clientToChartPoint(e.clientX, e.clientY);
    if (!hit) return;

    if (activeTool === 'hline' || activeTool === 'vline') {
      onAddDrawing({
        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        symbol,
        type: activeTool,
        points: [hit.point],
        color: drawingColor,
        createdAt: Date.now(),
      });
      onSelectTool('cursor');
      return;
    }

    if (activeTool === 'long' || activeTool === 'short') {
      onAddDrawing({
        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        symbol,
        type: activeTool,
        points: buildPositionPoints(hit.point, hit.logical, activeTool),
        color: activeTool === 'long' ? '#26A69A' : '#EF5350',
        createdAt: Date.now(),
      });
      onSelectTool('cursor');
      return;
    }

    if (activeTool === 'text') {
      setPendingText({ x: hit.x, y: hit.y, point: hit.point, value: '' });
      return;
    }

    if (activeTool === 'brush') {
      isBrushingRef.current = true;
      brushPointsRef.current = [hit.point];
      setBrushPreview([hit.point]);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (activeTool === 'elliott' || activeTool === 'polyline') {
      const next = [...draftPoints, hit.point];
      if (activeTool === 'elliott' && next.length >= 6) {
        onAddDrawing({
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          type: 'elliott',
          points: next.slice(0, 6),
          color: drawingColor,
          createdAt: Date.now(),
        });
        setDraftPoints([]);
        setHoverPoint(null);
        drawStartPxRef.current = null;
        onSelectTool('cursor');
      } else {
        setDraftPoints(next);
        setHoverPoint(hit.point);
      }
      return;
    }

    if (activeTool === 'rotated_rect') {
      if (draftPoints.length === 0) {
        drawStartPxRef.current = { x: hit.x, y: hit.y };
        setDraftPoints([hit.point]);
        setHoverPoint(hit.point);
        e.currentTarget.setPointerCapture(e.pointerId);
      } else if (draftPoints.length === 1) {
        drawStartPxRef.current = null;
        setDraftPoints([draftPoints[0], hit.point]);
        setHoverPoint(hit.point);
      } else {
        onAddDrawing({
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          type: 'rotated_rect',
          points: [draftPoints[0], draftPoints[1], hit.point],
          color: drawingColor,
          createdAt: Date.now(),
        });
        setDraftPoints([]);
        setHoverPoint(null);
        drawStartPxRef.current = null;
        onSelectTool('cursor');
      }
      return;
    }

    // 2-point tools: trendline, hsegment, ray, measure, fib, rect, circle
    if (draftPoints.length === 0) {
      drawStartPxRef.current = { x: hit.x, y: hit.y };
      setDraftPoints([hit.point]);
      setHoverPoint(hit.point);
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      const pointB =
        activeTool === 'hsegment'
          ? { time: hit.point.time, price: draftPoints[0].price }
          : hit.point;
      onAddDrawing({
        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        symbol,
        type: activeTool,
        points: [draftPoints[0], pointB],
        color: drawingColor,
        createdAt: Date.now(),
      });
      setDraftPoints([]);
      setHoverPoint(null);
      drawStartPxRef.current = null;
      onSelectTool('cursor');
    }
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'cursor') return;
    const hit = clientToChartPoint(e.clientX, e.clientY);
    if (!hit) return;

    hoverPxRef.current = { x: hit.x, y: hit.y };

    if (activeTool === 'brush' && isBrushingRef.current) {
      const prev = brushPointsRef.current[brushPointsRef.current.length - 1];
      if (!prev || prev.time !== hit.point.time || Math.abs(prev.price - hit.point.price) > 0) {
        brushPointsRef.current = [...brushPointsRef.current, hit.point];
        setBrushPreview([...brushPointsRef.current]);
      }
      requestAnimationFrame(() => renderOverlayRef.current());
      return;
    }
    setHoverPoint(hit.point);
    requestAnimationFrame(() => renderOverlayRef.current());
  };

  const handleDrawPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if not captured
    }

    if (activeTool === 'brush' && isBrushingRef.current) {
      isBrushingRef.current = false;
      const pts = brushPointsRef.current;
      brushPointsRef.current = [];
      setBrushPreview([]);
      if (pts.length >= 2) {
        onAddDrawing({
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          type: 'brush',
          points: pts,
          color: drawingColor,
          createdAt: Date.now(),
        });
        onSelectTool('cursor');
      }
      return;
    }

    // Complete 2-point drawing (or advance rotated_rect baseline) on release if dragged >= 8px
    if (
      activeTool !== 'cursor' &&
      activeTool !== 'hline' &&
      activeTool !== 'vline' &&
      activeTool !== 'long' &&
      activeTool !== 'short' &&
      activeTool !== 'text' &&
      activeTool !== 'elliott' &&
      activeTool !== 'polyline' &&
      draftPoints.length === 1 &&
      drawStartPxRef.current
    ) {
      const hit = clientToChartPoint(e.clientX, e.clientY);
      const start = drawStartPxRef.current;
      drawStartPxRef.current = null;
      if (hit && Math.hypot(hit.x - start.x, hit.y - start.y) >= 8) {
        if (activeTool === 'rotated_rect') {
          setDraftPoints([draftPoints[0], hit.point]);
          setHoverPoint(hit.point);
          return;
        }
        const pointB =
          activeTool === 'hsegment'
            ? { time: hit.point.time, price: draftPoints[0].price }
            : hit.point;
        onAddDrawing({
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          type: activeTool,
          points: [draftPoints[0], pointB],
          color: drawingColor,
          createdAt: Date.now(),
        });
        setDraftPoints([]);
        setHoverPoint(null);
        onSelectTool('cursor');
      }
    }
  };

  const commitPendingText = () => {
    if (!pendingText) return;
    const trimmed = pendingText.value.trim();
    if (trimmed) {
      if (pendingText.editingDrawingId) {
        const existing = drawings.find((d) => d.id === pendingText.editingDrawingId);
        if (existing) {
          onUpdateDrawing({ ...existing, text: trimmed });
        }
      } else {
        onAddDrawing({
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          type: 'text',
          points: [pendingText.point],
          color: drawingColor,
          text: trimmed,
          createdAt: Date.now(),
        });
      }
    }
    setPendingText(null);
    onSelectTool('cursor');
  };

  const handleDuplicateSelected = () => {
    if (!selectedDrawing) return;
    const step = INTERVAL_SECONDS[interval];
    const priceList = workingCandlesRef.current;
    const lastPrice = priceList[priceList.length - 1]?.close ?? selectedDrawing.points[0]?.price ?? 1;
    const priceOffset = selectedDrawing.type === 'hline' ? lastPrice * 0.002 : 0;
    const timeOffset = selectedDrawing.type === 'hline' ? 0 : step * 4;

    onAddDrawing({
      ...cloneDrawing(selectedDrawing),
      id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      points: selectedDrawing.points.map((p) => ({
        time: p.time + timeOffset,
        price: p.price + priceOffset,
      })),
    });
  };

  const handleEditSelectedText = () => {
    if (!selectedDrawing || selectedDrawing.type !== 'text' || !selectedDrawing.points[0]) return;
    const conv = getCoordConverter();
    const tx = conv?.timeToX(selectedDrawing.points[0].time) ?? 120;
    const ty = conv?.priceToY(selectedDrawing.points[0].price) ?? 120;
    setPendingText({
      x: tx,
      y: ty,
      point: selectedDrawing.points[0],
      value: selectedDrawing.text ?? '',
      editingDrawingId: selectedDrawing.id,
    });
  };

  const jumpToLatestWindow = () => {
    const chart = chartRef.current;
    const len = workingCandlesRef.current.length;
    if (!chart || len === 0) return;
    if (len > 200) {
      chart.timeScale().setVisibleLogicalRange({
        from: len - (activeIndicators.includes('orderflow') ? 24 : 180),
        to: len + (activeIndicators.includes('orderflow') ? 2 : 6),
      });
    } else {
      chart.timeScale().scrollToRealTime();
    }
  };

  const zoomToFootprintWindow = () => {
    const chart = chartRef.current;
    const len = workingCandlesRef.current.length;
    if (!chart || len === 0) return;
    const cur = chart.timeScale().getVisibleLogicalRange();
    const endTo = cur && cur.to < len - 1 ? Math.min(len + 2, cur.to) : len + 2;
    const nextRange: LogicalRange = {
      from: Math.max(0, endTo - 24) as Logical,
      to: endTo as Logical,
    };
    savedRangeRef.current = nextRange;
    chart.timeScale().setVisibleLogicalRange(nextRange);
  };

  const selectedDrawing = useMemo(
    () => (selectedDrawingId ? drawings.find((d) => d.id === selectedDrawingId) ?? null : null),
    [drawings, selectedDrawingId]
  );

  const readout = hoveredCandle ?? liveReadout;
  const isUp = readout ? readout.close >= readout.open : true;
  const isLiveCandleUp = liveReadout ? liveReadout.close >= liveReadout.open : true;
  const remainingSeconds = Math.max(0, nextCloseTime - nowSec);
  const countdownText = formatCountdown(remainingSeconds);

  const mutedText = isLightTheme ? 'text-slate-500' : 'text-slate-400';
  const upCol = settings.upCandleColor;
  const downCol = settings.downCandleColor;
  const legendPrimaryColor = settings.legendTextColor;
  const legendLabelColor = hexToRgba(settings.legendTextColor, 0.68);
  const ohlcValueColor = settings.legendUseCandleColors
    ? isUp
      ? upCol
      : downCol
    : legendPrimaryColor;

  return (
    <div
      ref={chartWrapperRef}
      className="relative flex h-full w-full flex-col"
      style={{ backgroundColor: settings.chartBgColor }}
    >
      {/* Borderless Transparent OHLCV + Candle Countdown Legend */}
      <div className="pointer-events-none absolute top-2.5 left-3 z-20 flex max-w-[calc(100%-68px)] flex-col gap-0.5 select-none lg:max-w-[calc(100%-96px)]">
        {/* Line 1: Symbol · Timeframe · Live Status · OHLC + Change */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span
            className="font-display text-xs font-semibold leading-tight lg:text-[13px]"
            style={{ color: legendPrimaryColor }}
          >
            {assetName ? (
              <>
                {assetName} ·{' '}
                <span className="hidden lg:inline">{displaySymbol} · </span>
              </>
            ) : (
              `${displaySymbol} · `
            )}
            {interval}
          </span>

          {isReplayMode ? (
            <span className="font-mono text-[10px] font-semibold tracking-wider text-amber-400">
              REPLAY
            </span>
          ) : isHistoricalJump ? (
            <span className="font-mono text-[10px] font-semibold tracking-wider text-teal-400">
              HISTORY
            </span>
          ) : !marketOpen ? (
            <span className="font-mono text-[10px] font-semibold tracking-wider text-amber-500">
              CLOSED
            </span>
          ) : (
            liveStreaming && (
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full ${
                  isLightTheme ? 'bg-emerald-500/15' : 'bg-emerald-400/15'
                }`}
                title="Live streaming"
              >
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full transition-transform"
                  style={{
                    backgroundColor:
                      tickPulse === 'up'
                        ? upCol
                        : tickPulse === 'down'
                        ? downCol
                        : '#10B981',
                    transform: tickPulse ? 'scale(1.25)' : 'scale(1)',
                  }}
                />
              </span>
            )
          )}

          {readout && (
            <div className="hidden flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11.5px] tabular-nums lg:flex">
              <span style={{ color: legendLabelColor }}>
                O
                <span className="ml-0.5" style={{ color: ohlcValueColor }}>
                  {formatMarketPrice(readout.open, assetClass, symbol)}
                </span>
              </span>
              <span style={{ color: legendLabelColor }}>
                H
                <span className="ml-0.5" style={{ color: ohlcValueColor }}>
                  {formatMarketPrice(readout.high, assetClass, symbol)}
                </span>
              </span>
              <span style={{ color: legendLabelColor }}>
                L
                <span className="ml-0.5" style={{ color: ohlcValueColor }}>
                  {formatMarketPrice(readout.low, assetClass, symbol)}
                </span>
              </span>
              <span style={{ color: legendLabelColor }}>
                C
                <span className="ml-0.5" style={{ color: ohlcValueColor }}>
                  {formatMarketPrice(readout.close, assetClass, symbol)}
                </span>
              </span>
              <span style={{ color: ohlcValueColor }}>
                {readout.change >= 0 ? '+' : ''}
                {formatMarketPrice(readout.change, assetClass, symbol)} (
                {readout.change >= 0 ? '+' : ''}
                {readout.changePercent.toFixed(2)}%)
              </span>
              {settings.showCountdown && !isReplayMode && marketOpen && (
                <span className="text-[11px]" style={{ color: legendLabelColor }}>
                  Close{' '}
                  <span
                    className={`font-semibold ${
                      isLightTheme ? 'text-amber-600' : 'text-amber-300'
                    }`}
                  >
                    {countdownText}
                  </span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Line 2: Volume + Orderflow / B/A / Loading metadata */}
        {readout &&
          (readout.volume > 0 ||
            activeIndicators.includes('orderflow') ||
            loadingMoreHistory ||
            (latestTick?.bid !== undefined && latestTick?.ask !== undefined)) && (
            <div className="hidden flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums lg:flex">
              {readout.volume > 0 && (
                <span style={{ color: legendLabelColor }}>
                  Vol{' '}
                  <span style={{ color: ohlcValueColor }}>
                    {formatVolumeCompact(readout.volume)}
                  </span>
                </span>
              )}
              {activeIndicators.includes('orderflow') && (
                <>
                  <span style={{ color: legendLabelColor }}>
                    Buy{' '}
                    <span
                      style={{
                        color: settings.legendUseCandleColors ? upCol : legendPrimaryColor,
                      }}
                    >
                      {formatOrderflowCompact(readout.buyVol)}
                    </span>
                  </span>
                  <span style={{ color: legendLabelColor }}>
                    Sell{' '}
                    <span
                      style={{
                        color: settings.legendUseCandleColors ? downCol : legendPrimaryColor,
                      }}
                    >
                      {formatOrderflowCompact(readout.sellVol)}
                    </span>
                  </span>
                  <span style={{ color: legendLabelColor }}>
                    Δ{' '}
                    <span
                      style={{
                        color: settings.legendUseCandleColors
                          ? readout.delta >= 0
                            ? upCol
                            : downCol
                          : legendPrimaryColor,
                      }}
                    >
                      {readout.delta >= 0 ? '+' : ''}
                      {formatOrderflowCompact(readout.delta)}
                    </span>
                  </span>
                  <span style={{ color: legendLabelColor }}>
                    POC{' '}
                    <span className={isLightTheme ? 'text-amber-600' : 'text-amber-300'}>
                      {formatMarketPrice(readout.pocPrice, assetClass, symbol)}
                    </span>
                  </span>
                </>
              )}
              {latestTick?.bid !== undefined && latestTick?.ask !== undefined && (
                <span className="hidden md:inline" style={{ color: legendLabelColor }}>
                  B/A{' '}
                  <span style={{ color: legendPrimaryColor }}>
                    {latestTick.bid.toFixed(precision)} / {latestTick.ask.toFixed(precision)}
                  </span>
                </span>
              )}
              {oldestLoadedTime && (
                <span className="hidden xl:inline" style={{ color: legendLabelColor }}>
                  Since{' '}
                  <span style={{ color: legendPrimaryColor }}>
                    {timeFmts.sinceDate.format(new Date(oldestLoadedTime * 1000))}
                  </span>
                </span>
              )}
              {loadingMoreHistory && (
                <span className="inline-flex items-center gap-1 text-teal-500">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Loading data...
                </span>
              )}
            </div>
          )}
      </div>

      {/* Active Drawing Tool Hint */}
      {activeTool !== 'cursor' && (
        <div
          className={`absolute top-3 right-16 z-20 flex max-w-[calc(100%-80px)] items-center gap-2 rounded border px-2.5 py-1 text-[11px] font-medium lg:right-24 lg:max-w-none ${
            isLightTheme
              ? 'border-teal-500/50 bg-white/95 text-teal-700 shadow-xs'
              : 'border-teal-500/40 bg-[#131722]/90 text-teal-300'
          }`}
        >
          <span className="pointer-events-none">
            {activeTool === 'elliott'
              ? draftPoints.length === 0
                ? 'Click wave points (0) → (5) · Esc to cancel'
                : `Point (${draftPoints.length}) of (5) · Double-click or Enter to finish`
              : activeTool === 'polyline'
              ? draftPoints.length === 0
                ? 'Click points along path · Esc to cancel'
                : `${draftPoints.length} points · Double-click or Enter to finish`
              : activeTool === 'brush'
              ? 'Drag to draw · Esc for Cursor'
              : activeTool === 'rotated_rect'
              ? draftPoints.length === 2
                ? 'Click width C to finish rotated rectangle · Esc to cancel'
                : draftPoints.length === 1
                ? 'Release or click point B for baseline · Esc to cancel'
                : 'Drag or click baseline A → B · Esc for Cursor'
              : draftPoints.length === 1
              ? 'Release or click point B to finish · Esc to cancel'
              : activeTool === 'hline' || activeTool === 'vline' || activeTool === 'text'
              ? 'Click chart to place · Esc for Cursor'
              : activeTool === 'long' || activeTool === 'short'
              ? 'Click chart to place position · Esc for Cursor'
              : activeTool === 'circle'
              ? 'Click center & drag radius · Esc for Cursor'
              : activeTool === 'hsegment'
              ? 'Drag or click A → B for horizontal segment · Esc for Cursor'
              : activeTool === 'measure'
              ? 'Drag or click A → B to measure pips · Esc for Cursor'
              : activeTool === 'trendline'
              ? 'Drag or click A → B to draw line · Esc for Cursor'
              : 'Click & drag or click 2 points · Esc for Cursor'}
          </span>
          {(activeTool === 'elliott' || activeTool === 'polyline') && draftPoints.length >= 2 && (
            <button
              type="button"
              onClick={finishMultiPointDraft}
              className="rounded bg-teal-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-teal-500"
            >
              Finish
            </button>
          )}
        </div>
      )}

      {/* Selected Drawing Interactive Edit Bar */}
      {activeTool === 'cursor' && selectedDrawing && (
        <div
          className={`absolute top-3 right-16 z-20 flex max-w-[calc(100%-80px)] flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px] shadow-lg backdrop-blur-xs lg:right-24 lg:max-w-none lg:flex-nowrap ${
            isLightTheme
              ? 'border-slate-200 bg-white/95 text-slate-800'
              : 'border-[#2A2E39] bg-[#131722]/95 text-slate-200'
          }`}
        >
          <span
            className={`whitespace-nowrap font-medium ${
              isLightTheme ? 'text-slate-700' : 'text-slate-300'
            }`}
          >
            {getDrawingTypeLabel(selectedDrawing.type)}
          </span>

          {selectedDrawing.type !== 'long' && selectedDrawing.type !== 'short' && (
            <>
              <div className={`h-3.5 w-px ${isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'}`} />

              {/* Color Palette Trigger + Popover */}
              <div ref={editPaletteRef} className="relative">
                <button
                  type="button"
                  onClick={() => setEditPaletteOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={editPaletteOpen}
                  title="Drawing Color Palette"
                  aria-label="Drawing Color Palette"
                  className={`inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors ${
                    editPaletteOpen
                      ? isLightTheme
                        ? 'bg-teal-50 text-teal-700'
                        : 'bg-[#1E222D] text-teal-300'
                      : isLightTheme
                      ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      : 'text-slate-300 hover:bg-[#1E222D] hover:text-white'
                  }`}
                >
                  <Palette className="h-3.5 w-3.5" />
                  <span
                    className={`h-3 w-3 rounded-sm border ${
                      isLightTheme ? 'border-slate-300' : 'border-white/25'
                    }`}
                    style={{ backgroundColor: selectedDrawing.color }}
                  />
                </button>

                {editPaletteOpen && (
                  <div
                    role="menu"
                    aria-label="Drawing Color Palette"
                    className={`absolute top-full left-0 z-40 mt-1.5 w-52 rounded-lg border p-2 shadow-2xl backdrop-blur-sm ${
                      isLightTheme
                        ? 'border-slate-200 bg-white text-slate-800'
                        : 'border-[#2A2E39] bg-[#131722] text-slate-100'
                    }`}
                  >
                    <div
                      className={`mb-2 flex items-center justify-between px-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                        isLightTheme ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      <span>Color Palette</span>
                      <span className="font-mono">{selectedDrawing.color.toUpperCase()}</span>
                    </div>
                    <div className="grid grid-cols-5 gap-2">
                      {EDIT_PALETTE_COLORS.map((c) => {
                        const selected =
                          selectedDrawing.color.toUpperCase() === c.hex.toUpperCase();
                        const lightSwatch = getColorLuminance(c.hex) > 0.68;
                        return (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => {
                              onUpdateDrawing({ ...selectedDrawing, color: c.hex });
                              setEditPaletteOpen(false);
                            }}
                            title={c.name}
                            aria-label={`Select ${c.name} color`}
                            className={`flex h-7 w-7 items-center justify-center rounded-md border transition-transform hover:scale-105 ${
                              selected
                                ? 'ring-2 ring-teal-500 ring-offset-1 ' +
                                  (isLightTheme ? 'ring-offset-white' : 'ring-offset-[#131722]')
                                : isLightTheme
                                ? 'border-slate-300'
                                : 'border-white/20'
                            }`}
                            style={{ backgroundColor: c.hex }}
                          >
                            {selected && (
                              <Check
                                className={`h-3.5 w-3.5 ${
                                  lightSwatch ? 'text-slate-900' : 'text-white'
                                }`}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div
                      className={`mt-2.5 flex items-center justify-between border-t pt-2 text-[11px] ${
                        isLightTheme
                          ? 'border-slate-200 text-slate-600'
                          : 'border-[#2A2E39] text-slate-300'
                      }`}
                    >
                      <span>Custom color</span>
                      <label
                        className={`flex cursor-pointer items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                          isLightTheme
                            ? 'border-slate-200 bg-slate-50 hover:border-slate-300'
                            : 'border-[#2A2E39] bg-[#0B0E14] hover:border-slate-500'
                        }`}
                      >
                        <input
                          type="color"
                          value={
                            /^#[0-9A-Fa-f]{6}$/.test(selectedDrawing.color)
                              ? selectedDrawing.color
                              : '#26A69A'
                          }
                          onChange={(e) =>
                            onUpdateDrawing({
                              ...selectedDrawing,
                              color: e.target.value.toUpperCase(),
                            })
                          }
                          aria-label="Custom drawing color"
                          className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span>Pick</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {selectedDrawing.type !== 'text' && selectedDrawing.type !== 'measure' && (
                <>
                  <div className={`h-3.5 w-px ${isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'}`} />

                  {/* Stroke Width */}
                  <div className="flex items-center gap-0.5">
                    {[1.25, 2, 3].map((w, idx) => {
                      const widthVal = selectedDrawing.lineWidth ?? 1.75;
                      const isMatch =
                        idx === 0
                          ? widthVal <= 1.5
                          : idx === 1
                          ? widthVal > 1.5 && widthVal <= 2.4
                          : widthVal > 2.4;
                      return (
                        <button
                          key={w}
                          type="button"
                          onClick={() => onUpdateDrawing({ ...selectedDrawing, lineWidth: w })}
                          title={`Thickness ${idx + 1}px`}
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                            isMatch
                              ? isLightTheme
                                ? 'bg-slate-200 text-slate-900'
                                : 'bg-[#2A2E39] text-white'
                              : isLightTheme
                              ? 'text-slate-500 hover:text-slate-900'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {idx + 1}px
                        </button>
                      );
                    })}
                  </div>

                  {/* Line Style Toggle */}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDrawing({
                        ...selectedDrawing,
                        lineStyle: selectedDrawing.lineStyle === 'dashed' ? 'solid' : 'dashed',
                      })
                    }
                    className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                      selectedDrawing.lineStyle === 'dashed'
                        ? isLightTheme
                          ? 'bg-teal-50 text-teal-700'
                          : 'bg-[#2A2E39] text-teal-300'
                        : isLightTheme
                        ? 'text-slate-500 hover:text-slate-900'
                        : 'text-slate-400 hover:text-white'
                    }`}
                    title="Toggle Solid / Dashed line"
                  >
                    {selectedDrawing.lineStyle === 'dashed' ? 'Dashed' : 'Solid'}
                  </button>
                </>
              )}
            </>
          )}

          {selectedDrawing.type === 'trendline' && (
            <button
              type="button"
              onClick={() =>
                onUpdateDrawing({
                  ...selectedDrawing,
                  extendRight: !selectedDrawing.extendRight,
                })
              }
              className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                selectedDrawing.extendRight
                  ? isLightTheme
                    ? 'bg-teal-50 text-teal-700'
                    : 'bg-teal-500/20 text-teal-300'
                  : isLightTheme
                  ? 'text-slate-500 hover:text-slate-900'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Extend trend line endlessly right"
            >
              Extend
            </button>
          )}

          {selectedDrawing.type === 'text' && (
            <button
              type="button"
              onClick={handleEditSelectedText}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium text-teal-500 hover:bg-teal-500/10"
              title="Edit text note (or double-click text on chart)"
            >
              <Edit3 className="h-3 w-3" />
              Edit
            </button>
          )}

          <div className={`h-3.5 w-px ${isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'}`} />

          <button
            type="button"
            onClick={handleDuplicateSelected}
            className={`rounded p-1 transition-colors ${
              isLightTheme
                ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                : 'text-slate-400 hover:bg-[#1E222D] hover:text-white'
            }`}
            title="Duplicate drawing"
            aria-label="Duplicate drawing"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onDeleteSelectedDrawing}
            className="rounded p-1 text-red-500 transition-colors hover:bg-red-500/15"
            title="Delete drawing (Del)"
            aria-label="Delete drawing"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* TradingView-Style Right Price-Axis Live Price + Candle Close Countdown Tag */}
      {liveReadout &&
        priceTagY !== null &&
        (() => {
          const tagBg = isLiveCandleUp ? upCol : downCol;
          const tagIsLight = getColorLuminance(tagBg) > 0.62;
          const bgIsLight = getColorLuminance(settings.chartBgColor) > 0.55;
          const tagTextColor = tagIsLight ? '#0F172A' : '#FFFFFF';
          const tagCountdownColor = tagIsLight
            ? 'rgba(15, 23, 42, 0.78)'
            : 'rgba(255, 255, 255, 0.92)';
          const tagBorder =
            bgIsLight && tagIsLight
              ? '0.5px solid rgba(15, 23, 42, 0.14)'
              : !bgIsLight && !tagIsLight
              ? '0.5px solid rgba(255, 255, 255, 0.12)'
              : undefined;
          const tagShadow =
            bgIsLight && tagIsLight
              ? '0 1px 4px rgba(15, 23, 42, 0.12)'
              : '0 1px 3px rgba(0, 0, 0, 0.25)';

          return (
            <div
              className="pointer-events-none absolute right-0.5 z-[22] flex min-w-[52px] flex-col items-end rounded-l px-1 py-0.5 font-mono leading-tight tabular-nums lg:min-w-[78px] lg:px-1.5"
              style={{
                top: `${Math.round(
                  priceTagY - (settings.showCountdown && !isReplayMode && marketOpen ? 12 : 8)
                )}px`,
                backgroundColor: tagBg,
                color: tagTextColor,
                border: tagBorder,
                boxShadow: tagShadow,
              }}
            >
              <span className="text-[10px] font-semibold lg:text-[11px]">
                {formatMarketPrice(liveReadout.close, assetClass, symbol)}
              </span>
              {settings.showCountdown && !isReplayMode && marketOpen && (
                <span
                  className="text-[9px] font-medium lg:text-[10px]"
                  style={{ color: tagCountdownColor }}
                >
                  {countdownText}
                </span>
              )}
            </div>
          );
        })()}

      {/* Pinned Price Levels Quick-Manage Strip (1-click delete directly from chart) */}
      {priceLevels.length > 0 && (
        <div className="pointer-events-none absolute bottom-9 left-3 z-20 flex max-w-[calc(100%-220px)] flex-wrap items-center gap-1.5">
          {priceLevels.map((lvl) => (
            <div
              key={lvl.id}
              className={`pointer-events-auto inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] shadow-xs backdrop-blur-xs tabular-nums ${
                isLightTheme
                  ? 'border-amber-500/35 bg-white/92 text-slate-800'
                  : 'border-amber-500/35 bg-[#131722]/90 text-slate-200'
              }`}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: lvl.color }}
              />
              <span className="font-sans text-[10px] font-medium text-amber-500">
                {lvl.label}
              </span>
              <span>{formatMarketPrice(lvl.price, assetClass, symbol)}</span>
              {onRemovePriceLevel && (
                <button
                  type="button"
                  onClick={() => onRemovePriceLevel(lvl.id)}
                  title={`Remove ${lvl.label} (${formatMarketPrice(lvl.price, assetClass, symbol)})`}
                  aria-label={`Remove ${lvl.label}`}
                  className={`ml-0.5 rounded p-0.5 transition-colors ${
                    isLightTheme
                      ? 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                      : 'text-slate-400 hover:bg-red-500/15 hover:text-red-400'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
          {priceLevels.length > 1 && onClearPriceLevels && (
            <button
              type="button"
              onClick={onClearPriceLevels}
              title="Remove all pinned levels on this chart"
              className={`pointer-events-auto rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                isLightTheme
                  ? 'border-slate-200 bg-white/92 text-slate-500 hover:border-red-300 hover:text-red-600'
                  : 'border-[#2A2E39] bg-[#131722]/90 text-slate-400 hover:border-red-500/40 hover:text-red-400'
              }`}
            >
              Clear levels
            </button>
          )}
        </div>
      )}

      {/* Quiet Timezone Metadata Label */}
      <span
        className={`pointer-events-none absolute right-15 bottom-9 z-10 select-none font-mono text-[10px] lg:right-24 lg:text-[11px] ${mutedText}`}
      >
        {timeFmts.badgeText}
      </span>

      {/* Interactive Chart & Drawing Viewport */}
      <div
        ref={viewportRef}
        className="relative h-full min-h-[240px] w-full flex-1 lg:min-h-[420px]"
        onPointerDownCapture={handleViewportPointerDownCapture}
        onPointerMoveCapture={handleViewportPointerMoveCapture}
        onPointerUpCapture={handleViewportPointerUpCapture}
        onPointerUp={handleViewportPointerUp}
        onPointerLeave={() => {
          if (hoveredDrawingIdRef.current !== null) {
            hoveredDrawingIdRef.current = null;
            requestAnimationFrame(() => renderOverlayRef.current());
          }
          setChartCursor('');
        }}
        onDoubleClickCapture={handleViewportDoubleClickCapture}
        onContextMenu={handleViewportContextMenu}
      >
        {/* Canvas Mount for Lightweight Charts */}
        <div ref={containerRef} className="h-full w-full" />

        {/* Synchronized Drawing Render Overlay */}
        <canvas
          ref={overlayCanvasRef}
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
        />

        {/* Bar Replay Cut-Point Selection Overlay */}
        {replaySelecting && (
          <div
            className="absolute top-0 right-[54px] bottom-[28px] left-0 z-25 cursor-crosshair lg:right-[82px]"
            onPointerMove={(e) => {
              const el = containerRef.current;
              const chart = chartRef.current;
              if (!el || !chart || candles.length === 0) return;
              const rect = el.getBoundingClientRect();
              const x = e.clientX - rect.left;
              const logical = chart.timeScale().coordinateToLogical(x);
              if (logical === null) return;
              const idx = Math.max(1, Math.min(candles.length - 1, Math.round(logical)));
              setReplayHoverIndex(idx);
            }}
            onPointerDown={(e) => {
              if (e.button === 2) {
                e.preventDefault();
                onCancelReplaySelect?.();
                return;
              }
              if (e.button !== 0) return;
              const el = containerRef.current;
              const chart = chartRef.current;
              if (!el || !chart || candles.length === 0) return;
              const rect = el.getBoundingClientRect();
              const x = e.clientX - rect.left;
              const logical = chart.timeScale().coordinateToLogical(x);
              if (logical === null) return;
              const idx = Math.max(1, Math.min(candles.length - 1, Math.round(logical)));
              setReplayHoverIndex(null);
              onSelectReplayCutoff?.(idx);
            }}
            onPointerLeave={() => setReplayHoverIndex(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setReplayHoverIndex(null);
              onCancelReplaySelect?.();
            }}
          />
        )}

        {/* Interactive Drawing Capture Layer (only intercepts pointer when a drawing tool is active) */}
        {!replaySelecting && activeTool !== 'cursor' && (
          <div
            className="absolute top-0 right-[54px] bottom-[28px] left-0 z-15 cursor-crosshair lg:right-[82px]"
            onPointerDown={handleDrawPointerDown}
            onPointerMove={handleDrawPointerMove}
            onPointerUp={handleDrawPointerUp}
            onDoubleClick={(e) => {
              if (
                (activeTool === 'elliott' || activeTool === 'polyline') &&
                draftPoints.length >= 2
              ) {
                e.preventDefault();
                finishMultiPointDraft();
              }
            }}
            onPointerLeave={() => {
              hoverPxRef.current = null;
              if (!isBrushingRef.current) setHoverPoint(null);
              requestAnimationFrame(() => renderOverlayRef.current());
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (
                (activeTool === 'elliott' || activeTool === 'polyline') &&
                draftPoints.length >= 2
              ) {
                finishMultiPointDraft();
                return;
              }
              setDraftPoints([]);
              setHoverPoint(null);
              drawStartPxRef.current = null;
              onSelectTool('cursor');
            }}
          />
        )}
      </div>

      {/* Floating Inline Text Annotation Input */}
      {pendingText && (
        <div
          className={`absolute z-30 flex items-center gap-1.5 rounded-md border p-1.5 shadow-lg ${
            isLightTheme
              ? 'border-slate-200 bg-white'
              : 'border-[#2A2E39] bg-[#131722]'
          }`}
          style={{
            left: `${Math.max(12, Math.min(pendingText.x, (containerRef.current?.clientWidth ?? 400) - 260))}px`,
            top: `${Math.max(48, Math.min(pendingText.y - 16, (containerRef.current?.clientHeight ?? 400) - 60))}px`,
          }}
        >
          <input
            type="text"
            autoFocus
            value={pendingText.value}
            onChange={(e) => setPendingText({ ...pendingText, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitPendingText();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setPendingText(null);
              }
            }}
            placeholder="Chart note..."
            className={`w-40 rounded border px-2 py-1 text-xs focus:border-teal-500 focus:outline-none ${
              isLightTheme
                ? 'border-slate-200 bg-slate-50 text-slate-900 placeholder-slate-400'
                : 'border-[#2A2E39] bg-[#0B0E14] text-white placeholder-slate-500'
            }`}
          />
          <button
            type="button"
            onClick={commitPendingText}
            className="rounded bg-teal-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-teal-500"
          >
            {pendingText.editingDrawingId ? 'Save' : 'Add'}
          </button>
        </div>
      )}

      {/* Visible Data Loading Banner (switching symbol/TF or scrolling earlier history) */}
      {((loading && candles.length > 0) || loadingMoreHistory) && (
        <div
          className={`pointer-events-none absolute top-14 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium shadow-lg backdrop-blur-xs ${
            isLightTheme
              ? 'border-teal-500/40 bg-white/95 text-slate-800'
              : 'border-teal-500/40 bg-[#131722]/95 text-slate-100'
          }`}
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-teal-500" />
          <span className="whitespace-nowrap">
            {loading
              ? `Loading ${displaySymbol} (${interval}) data...`
              : `Loading previous ${interval} data...`}
          </span>
        </div>
      )}

      {/* Historical Jump Banner + Return to Live button */}
      {isHistoricalJump && !loading && !loadingMoreHistory && !isReplayMode && focusTimeRequest && (
        <div
          className={`absolute top-14 left-1/2 z-25 flex -translate-x-1/2 items-center gap-2.5 rounded-md border px-3 py-1 text-xs font-medium shadow-lg backdrop-blur-xs ${
            isLightTheme
              ? 'border-teal-500/40 bg-white/95 text-slate-800'
              : 'border-teal-500/40 bg-[#131722]/95 text-slate-100'
          }`}
        >
          <Calendar className="h-3.5 w-3.5 shrink-0 text-teal-500" />
          <span className="whitespace-nowrap font-mono text-[11px]">
            {interval === '1D' || interval === '1W'
              ? timeFmts.crosshairDate.format(new Date(focusTimeRequest.time * 1000))
              : `${timeFmts.crosshairDateTime.format(new Date(focusTimeRequest.time * 1000))} ${timeFmts.shortTag}`}
          </span>
          {onOpenGoToDate && (
            <button
              type="button"
              onClick={onOpenGoToDate}
              className={`whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                isLightTheme
                  ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  : 'border-[#2A2E39] text-slate-300 hover:bg-[#1E222D] hover:text-white'
              }`}
            >
              Change Date
            </button>
          )}
          {onJumpToLatest && (
            <button
              type="button"
              onClick={onJumpToLatest}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded bg-teal-600 px-2.5 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-teal-500"
            >
              <ChevronsRight className="h-3 w-3" />
              <span>Return to Live</span>
            </button>
          )}
        </div>
      )}

      {/* No Data Available Notice When Scrolled to Earliest Free Bar */}
      {!loading &&
        !loadingMoreHistory &&
        !hasMoreHistory &&
        !isReplayMode &&
        !isHistoricalJump &&
        candles.length > 0 &&
        isAtEarliestEdge && (
          <div
            className={`pointer-events-none absolute top-14 left-1/2 z-25 flex -translate-x-1/2 items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium shadow-lg backdrop-blur-xs ${
              isLightTheme
                ? 'border-amber-500/50 bg-white/95 text-slate-800'
                : 'border-amber-500/40 bg-[#131722]/95 text-slate-100'
            }`}
          >
            <Info className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            <span className="whitespace-nowrap">No data available in free chart</span>
            {oldestLoadedTime && (
              <span className={`whitespace-nowrap font-mono text-[11px] ${mutedText}`}>
                · Earliest {timeFmts.sinceDate.format(new Date(oldestLoadedTime * 1000))}
              </span>
            )}
          </div>
        )}

      {loading && candles.length === 0 && (
        <div
          className={`absolute inset-0 z-30 flex items-center justify-center ${
            isLightTheme ? 'bg-white/85' : 'bg-[#0F131A]/85'
          }`}
        >
          <div
            className={`flex items-center gap-2.5 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-lg ${
              isLightTheme
                ? 'border-slate-200 bg-white text-slate-800'
                : 'border-[#2A2E39] bg-[#131722] text-slate-100'
            }`}
          >
            <Loader2 className="h-4 w-4 animate-spin text-teal-500" />
            <span>Loading {displaySymbol} ({interval}) chart data...</span>
          </div>
        </div>
      )}

      {!loading && candles.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div
            className={`flex items-center gap-2.5 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-lg ${
              isLightTheme
                ? 'border-amber-500/40 bg-white/95 text-slate-800'
                : 'border-amber-500/40 bg-[#131722]/95 text-slate-100'
            }`}
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
            <span>No data available in free chart</span>
          </div>
        </div>
      )}

      {/* Right-Click Chart Context Menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          role="menu"
          aria-label="Chart Context Menu"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          onContextMenu={(e) => e.preventDefault()}
          className={`absolute z-40 max-h-[calc(100%-16px)] w-60 overflow-y-auto rounded-lg border p-1.5 shadow-2xl backdrop-blur-sm ${
            isLightTheme
              ? 'border-slate-200 bg-white/98 text-slate-800'
              : 'border-[#2A2E39] bg-[#131722]/98 text-slate-100'
          }`}
        >
          {contextMenu.hitDrawingId &&
            (() => {
              const targetDrawing = drawings.find((d) => d.id === contextMenu.hitDrawingId);
              if (!targetDrawing) return null;
              const label = getDrawingTypeLabel(targetDrawing.type);
              return (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectDrawing(targetDrawing.id);
                      const step = INTERVAL_SECONDS[interval];
                      const priceList = workingCandlesRef.current;
                      const lastPrice =
                        priceList[priceList.length - 1]?.close ??
                        targetDrawing.points[0]?.price ??
                        1;
                      const priceOffset =
                        targetDrawing.type === 'hline' ? lastPrice * 0.002 : 0;
                      const timeOffset = targetDrawing.type === 'hline' ? 0 : step * 4;
                      onAddDrawing({
                        ...cloneDrawing(targetDrawing),
                        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        points: targetDrawing.points.map((p) => ({
                          time: p.time + timeOffset,
                          price: p.price + priceOffset,
                        })),
                      });
                      setContextMenu(null);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                      isLightTheme
                        ? 'text-slate-700 hover:bg-slate-100'
                        : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
                    }`}
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0 opacity-80" />
                    <span className="truncate">Duplicate {label}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (onDeleteDrawingById) {
                        onDeleteDrawingById(targetDrawing.id);
                      } else {
                        onSelectDrawing(targetDrawing.id);
                        onDeleteSelectedDrawing();
                      }
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-red-500 transition-colors hover:bg-red-500/12"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Delete {label}</span>
                  </button>
                  {!(drawings.length > 0 && onClearDrawings) && (
                    <div
                      className={`my-1 h-px ${isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'}`}
                    />
                  )}
                </>
              );
            })()}

          {drawings.length > 0 && onClearDrawings && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onClearDrawings();
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-red-500 transition-colors hover:bg-red-500/12"
              >
                <Eraser className="h-3.5 w-3.5 shrink-0" />
                <span>Delete All Drawings ({drawings.length})</span>
              </button>
              <div
                className={`my-1 h-px ${isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'}`}
              />
            </>
          )}

          {contextMenu.cursorPrice !== null && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onAddPriceLevel(contextMenu.cursorPrice as number);
                setContextMenu(null);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                isLightTheme
                  ? 'text-slate-700 hover:bg-slate-100'
                  : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Pin className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                <span className="truncate">Pin Level</span>
              </span>
              <span
                className={`shrink-0 font-mono text-[11px] tabular-nums ${
                  isLightTheme ? 'text-slate-500' : 'text-slate-400'
                }`}
              >
                {formatMarketPrice(contextMenu.cursorPrice, assetClass, symbol)}
              </span>
            </button>
          )}

          {liveReadout &&
            (contextMenu.cursorPrice === null ||
              Math.abs(liveReadout.close - contextMenu.cursorPrice) > 1e-8) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onAddPriceLevel(liveReadout.close);
                  setContextMenu(null);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                  isLightTheme
                    ? 'text-slate-700 hover:bg-slate-100'
                    : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Pin className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  <span className="truncate">Pin Live Price</span>
                </span>
                <span
                  className={`shrink-0 font-mono text-[11px] tabular-nums ${
                    isLightTheme ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  {formatMarketPrice(liveReadout.close, assetClass, symbol)}
                </span>
              </button>
            )}

          {priceLevels.length > 0 && onClearPriceLevels && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClearPriceLevels();
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-red-500 transition-colors hover:bg-red-500/12"
            >
              <X className="h-3.5 w-3.5 shrink-0" />
              <span>Clear Pinned Levels ({priceLevels.length})</span>
            </button>
          )}

          <div className={`my-1 h-px ${isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'}`} />

          {onOpenGoToDate && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                onOpenGoToDate();
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                isLightTheme
                  ? 'text-slate-700 hover:bg-slate-100'
                  : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-teal-500" />
                <span>Go to Date...</span>
              </span>
              <span
                className={`font-mono text-[10px] ${
                  isLightTheme ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                Alt+G
              </span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (isHistoricalJump && onJumpToLatest) {
                onJumpToLatest();
              } else {
                jumpToLatestWindow();
              }
              setContextMenu(null);
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
              isScrolledLeft || isHistoricalJump
                ? isLightTheme
                  ? 'text-teal-700 hover:bg-teal-50'
                  : 'text-teal-300 hover:bg-teal-500/15'
                : isLightTheme
                ? 'text-slate-700 hover:bg-slate-100'
                : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <ChevronsRight className="h-3.5 w-3.5 shrink-0" />
              <span>{isHistoricalJump ? 'Return to Live' : 'Jump to Latest'}</span>
            </span>
            {(isScrolledLeft || isHistoricalJump) && (
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-teal-500">
                Live
              </span>
            )}
          </button>

          {activeIndicators.includes('orderflow') && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                zoomToFootprintWindow();
                setContextMenu(null);
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                isLightTheme
                  ? 'text-amber-700 hover:bg-amber-50'
                  : 'text-amber-300 hover:bg-amber-500/15'
              }`}
            >
              <ZoomIn className="h-3.5 w-3.5 shrink-0" />
              <span>Footprint Zoom</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              chartRef.current?.timeScale().fitContent();
              setContextMenu(null);
            }}
            className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
              isLightTheme
                ? 'text-slate-700 hover:bg-slate-100'
                : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
            <span>Fit All</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
              setContextMenu(null);
            }}
            className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
              isLightTheme
                ? 'text-slate-700 hover:bg-slate-100'
                : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0 opacity-80" />
            <span>Reset Price Scale</span>
          </button>

          {(onRefresh || onOpenSettings) && (
            <>
              <div
                className={`my-1 h-px ${isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'}`}
              />
              {onRefresh && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setContextMenu(null);
                    onRefresh();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                    isLightTheme
                      ? 'text-slate-700 hover:bg-slate-100'
                      : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
                  }`}
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  <span>Refresh Chart</span>
                </button>
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setContextMenu(null);
                    onOpenSettings();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                    isLightTheme
                      ? 'text-slate-700 hover:bg-slate-100'
                      : 'text-slate-200 hover:bg-[#1E222D] hover:text-white'
                  }`}
                >
                  <Settings className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  <span>Chart Settings...</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
