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
import { Copy, Edit3, Trash2 } from 'lucide-react';
import {
  AssetClass,
  ChartDrawing,
  ChartInterval,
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
  hitTestDrawings,
  renderChartDrawing,
} from '../utils/drawingGeometry';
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

interface TradingChartProps {
  symbol: string;
  displaySymbol: string;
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
  loading: boolean;
  onAddPriceLevel: (price: number) => void;
  onRequestSilentRefresh?: () => void;
}

interface CrosshairReadout {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  change: number;
  changePercent: number;
}

const QUICK_EDIT_COLORS = ['#26A69A', '#F59E0B', '#38BDF8', '#EF5350', '#E2E8F0'];

const IST_TZ = 'Asia/Kolkata';
const IST_YEAR_FMT = new Intl.DateTimeFormat('en-IN', { timeZone: IST_TZ, year: 'numeric' });
const IST_MONTH_FMT = new Intl.DateTimeFormat('en-IN', { timeZone: IST_TZ, month: 'short' });
const IST_DAY_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TZ,
  day: 'numeric',
  month: 'short',
});
const IST_TIME_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const IST_TIME_SEC_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TZ,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const IST_CROSSHAIR_DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TZ,
  day: '2-digit',
  month: 'short',
  year: '2-digit',
});
const IST_CROSSHAIR_DATETIME_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TZ,
  day: '2-digit',
  month: 'short',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const IST_SINCE_DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TZ,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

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

export const TradingChart: React.FC<TradingChartProps> = ({
  symbol,
  displaySymbol,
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
  loading,
  onAddPriceLevel,
  onRequestSilentRefresh,
}) => {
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
  const hasMoreHistoryRef = useRef(hasMoreHistory);
  const loadingMoreHistoryRef = useRef(loadingMoreHistory);
  const onLoadMoreHistoryRef = useRef(onLoadMoreHistory);
  const onUpdateDrawingRef = useRef(onUpdateDrawing);
  const onSelectDrawingRef = useRef(onSelectDrawing);
  const drawingsRef = useRef(drawings);
  const selectedDrawingIdRef = useRef(selectedDrawingId);
  const onRequestSilentRefreshRef = useRef(onRequestSilentRefresh);
  const lastAppliedBatchNonceRef = useRef(0);

  hasMoreHistoryRef.current = hasMoreHistory;
  loadingMoreHistoryRef.current = loadingMoreHistory;
  onLoadMoreHistoryRef.current = onLoadMoreHistory;
  onUpdateDrawingRef.current = onUpdateDrawing;
  onSelectDrawingRef.current = onSelectDrawing;
  onRequestSilentRefreshRef.current = onRequestSilentRefresh;
  drawingsRef.current = drawings;
  selectedDrawingIdRef.current = selectedDrawingId;

  const [oldestLoadedTime, setOldestLoadedTime] = useState<number | null>(null);

  const [hoveredCandle, setHoveredCandle] = useState<CrosshairReadout | null>(null);
  const [liveReadout, setLiveReadout] = useState<CrosshairReadout | null>(null);
  const [nextCloseTime, setNextCloseTime] = useState<number>(() =>
    getCandleBucketBounds(Math.floor(Date.now() / 1000), interval).nextCloseTime
  );
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  const [priceTagY, setPriceTagY] = useState<number | null>(null);
  const [tickPulse, setTickPulse] = useState<'up' | 'down' | null>(null);
  const [isScrolledLeft, setIsScrolledLeft] = useState(false);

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
    const priceAxisWidth = chart.priceScale('right').width() || 82;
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
      plotW: Math.max(0, el.clientWidth - priceAxisWidth),
      plotH: Math.max(0, el.clientHeight - timeAxisHeight),
    };
  }, [timeToX, timeToLogical, logicalToTime]);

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

    const activeEdit = activeEditDrawingRef.current;
    const hoveredId = hoveredDrawingIdRef.current;

    for (const d of drawings) {
      const effective = activeEdit && activeEdit.id === d.id ? activeEdit : d;
      renderChartDrawing(ctx, effective, conv, assetClass, symbol, {
        isSelected: effective.id === selectedDrawingId,
        isHovered: effective.id === hoveredId && effective.id !== selectedDrawingId,
        isPreview: false,
      });
    }

    // Active preview while placing a new drawing
    if (activeTool === 'brush' && brushPreview.length >= 2) {
      renderChartDrawing(
        ctx,
        { type: 'brush', points: brushPreview, color: drawingColor },
        conv,
        assetClass,
        symbol,
        { isSelected: false, isHovered: false, isPreview: true }
      );
    } else if (activeTool !== 'cursor' && hoverPoint) {
      if (activeTool === 'hline' || activeTool === 'vline') {
        renderChartDrawing(
          ctx,
          { type: activeTool, points: [hoverPoint], color: drawingColor },
          conv,
          assetClass,
          symbol,
          { isSelected: false, isHovered: false, isPreview: true }
        );
      } else if (draftPoints.length === 1) {
        renderChartDrawing(
          ctx,
          {
            type: activeTool as Exclude<DrawingToolId, 'cursor'>,
            points: [draftPoints[0], hoverPoint],
            color: drawingColor,
          },
          conv,
          assetClass,
          symbol,
          { isSelected: false, isHovered: false, isPreview: true }
        );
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
    getCoordConverter,
    assetClass,
    symbol,
  ]);

  const renderOverlayRef = useRef(renderOverlay);
  renderOverlayRef.current = renderOverlay;

  useEffect(() => {
    activeEditDrawingRef.current = null;
  }, [drawings]);

  useEffect(() => {
    requestAnimationFrame(() => renderOverlayRef.current());
  }, [renderOverlay, liveReadout]);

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
  }, [activeTool, symbol]);

  // Keyboard shortcuts: Esc to cancel drag/draft/tool, Delete/Backspace to remove selected drawing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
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
    onSelectTool,
    onSelectDrawing,
    onDeleteSelectedDrawing,
  ]);

  // High-precision 250ms clock ticker so candle-close countdown never skips a second
  useEffect(() => {
    const step = INTERVAL_SECONDS[interval];
    const timer = window.setInterval(() => {
      const current = Math.floor(Date.now() / 1000);
      setNowSec(current);
      setNextCloseTime((prev) => {
        if (current >= prev) {
          const stepsAhead = Math.floor((current - prev) / step) + 1;
          return prev + stepsAhead * step;
        }
        return prev;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [interval]);

  // Build / rebuild chart ONLY when base candles, style, indicators, interval, or symbol change
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const cloned = candles.map((c) => ({ ...c }));
    workingCandlesRef.current = cloned;
    lastAppliedBatchNonceRef.current = 0;
    setOldestLoadedTime(cloned[0]?.time ?? null);

    const map = new Map<number, OhlcvCandle>();
    for (const c of cloned) {
      map.set(c.time, c);
    }
    candleByTimeRef.current = map;

    const last = cloned[cloned.length - 1];
    if (last) {
      livePriceRef.current = last.close;
      const change = last.close - last.open;
      const changePercent = last.open > 0 ? (change / last.open) * 100 : 0;
      setLiveReadout({
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
        volume: last.volume,
        change,
        changePercent,
      });

      const now = Math.floor(Date.now() / 1000);
      const step = INTERVAL_SECONDS[interval];
      if (now < last.time + step) {
        setNextCloseTime(last.time + step);
      } else {
        setNextCloseTime(getCandleBucketBounds(now, interval).nextCloseTime);
      }
    } else {
      livePriceRef.current = null;
      setLiveReadout(null);
      setNextCloseTime(getCandleBucketBounds(Math.floor(Date.now() / 1000), interval).nextCloseTime);
    }

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#0F131A' },
        textColor: '#94A3B8',
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#1A202C' },
        horzLines: { color: '#1A202C' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: '#475569',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#1E293B',
        },
        horzLine: {
          color: '#475569',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#1E293B',
        },
      },
      localization: {
        locale: 'en-IN',
        timeFormatter: (time: Time) => {
          const d = toDateFromChartTime(time);
          if (!d) return '';
          if (interval === '1D' || interval === '1W') {
            return IST_CROSSHAIR_DATE_FMT.format(d);
          }
          return `${IST_CROSSHAIR_DATETIME_FMT.format(d)} IST`;
        },
      },
      rightPriceScale: {
        borderColor: '#1F2937',
        minimumWidth: 82,
        scaleMargins: {
          top: 0.08,
          bottom: activeIndicators.includes('volume') ? 0.22 : 0.08,
        },
      },
      timeScale: {
        borderColor: '#1F2937',
        timeVisible: interval !== '1D' && interval !== '1W',
        secondsVisible: interval === '1m',
        rightOffset: 6,
        shiftVisibleRangeOnNewBar: false,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) => {
          const d = toDateFromChartTime(time);
          if (!d) return null;
          switch (tickMarkType) {
            case TickMarkType.Year:
              return IST_YEAR_FMT.format(d);
            case TickMarkType.Month:
              return IST_MONTH_FMT.format(d);
            case TickMarkType.DayOfMonth:
              return IST_DAY_FMT.format(d);
            case TickMarkType.Time:
              return IST_TIME_FMT.format(d);
            case TickMarkType.TimeWithSeconds:
              return IST_TIME_SEC_FMT.format(d);
            default:
              return IST_TIME_FMT.format(d);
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

    let mainSeries: ISeriesApi<SeriesType>;
    if (chartStyle === 'candles') {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#26A69A',
        downColor: '#EF5350',
        borderVisible: false,
        wickUpColor: '#26A69A',
        wickDownColor: '#EF5350',
        lastValueVisible: false,
        priceLineVisible: true,
        priceLineColor: '#26A69A',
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
        upColor: '#26A69A',
        downColor: '#EF5350',
        lastValueVisible: false,
        priceLineVisible: true,
        priceLineColor: '#26A69A',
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
          color: c.close >= c.open ? 'rgba(38, 166, 154, 0.35)' : 'rgba(239, 83, 80, 0.35)',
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

    // Show comfortable latest ~180 candles on initial open of deep history, or preserve user's panned range
    const marketKey = `${symbol}:${interval}`;
    if (prevMarketKeyRef.current !== marketKey || !savedRangeRef.current) {
      if (cloned.length > 200) {
        chart.timeScale().setVisibleLogicalRange({
          from: cloned.length - 180,
          to: cloned.length + 6,
        });
      } else {
        chart.timeScale().fitContent();
      }
      prevMarketKeyRef.current = marketKey;
      savedRangeRef.current = chart.timeScale().getVisibleLogicalRange();
      setIsScrolledLeft(false);
    } else if (cloned.length > 0) {
      chart.timeScale().setVisibleLogicalRange(savedRangeRef.current);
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
      const change = match.close - match.open;
      const changePercent = match.open > 0 ? (change / match.open) * 100 : 0;
      setHoveredCandle({
        open: match.open,
        high: match.high,
        low: match.low,
        close: match.close,
        volume: match.volume,
        change,
        changePercent,
      });
    });

    const handleVisibleChange = (range: LogicalRange | null) => {
      if (range) {
        savedRangeRef.current = range;
        if (range.from < 60 && hasMoreHistoryRef.current && !loadingMoreHistoryRef.current) {
          const oldest = workingCandlesRef.current[0];
          if (oldest) {
            onLoadMoreHistoryRef.current(oldest.time);
          }
        }
      }
      setIsScrolledLeft(chart.timeScale().scrollPosition() < -2);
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

    const earliestExisting = current[0].time;
    const seen = new Set<number>();
    const olderClean: OhlcvCandle[] = [];
    for (const c of olderCandlesBatch.candles) {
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
          color: c.close >= c.open ? 'rgba(38, 166, 154, 0.35)' : 'rgba(239, 83, 80, 0.35)',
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

  // Apply every real-time tick in-place across the active timeframe without resetting zoom/pan
  useEffect(() => {
    if (!latestTick) return;
    if (latestTick.symbol.toUpperCase() !== symbol.toUpperCase()) return;

    const mainSeries = mainSeriesRef.current;
    const list = workingCandlesRef.current;
    if (!mainSeries || list.length === 0) return;

    const last = list[list.length - 1];
    const step = INTERVAL_SECONDS[interval];
    const now = latestTick.serverTime;

    const elapsedSteps = Math.max(0, Math.floor((now - last.time) / step));
    const candidateTime = last.time + elapsedSteps * step;

    const marketLag = latestTick.marketTime ? now - latestTick.marketTime : 0;
    const isMarketActive =
      assetClass === 'crypto' || marketLag <= Math.max(step, 900);

    // If multiple bars were missed (e.g. tab backgrounded or Exness archive lag), trigger silent exact OHLC backfill
    if (elapsedSteps > 1 && isMarketActive && candidateTime > last.time) {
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
          color: up ? 'rgba(38, 166, 154, 0.35)' : 'rgba(239, 83, 80, 0.35)',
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
    if (elapsedSteps > 0 && isMarketActive && candidateTime > last.time) {
      // Fill any intermediate skipped bar timestamps sequentially before opening candidateTime
      for (let k = 1; k < elapsedSteps; k++) {
        const fillBar: OhlcvCandle = {
          time: last.time + k * step,
          open: last.close,
          high: last.close,
          low: last.close,
          close: last.close,
          volume: 0,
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
        volume: 0,
      };
      list.push(activeCandle);
      setNextCloseTime(candidateTime + step);
      openedNewBar = true;
    } else {
      activeCandle = {
        ...last,
        high: Math.max(last.high, latestTick.price),
        low: Math.min(last.low, latestTick.price),
        close: latestTick.price,
      };
      list[list.length - 1] = activeCandle;
      if (isMarketActive && now < last.time + step) {
        setNextCloseTime(last.time + step);
      } else {
        setNextCloseTime(latestTick.nextCloseTime);
      }
    }

    livePriceRef.current = activeCandle.close;

    const isCandleUp = activeCandle.close >= activeCandle.open;
    const activeColor = isCandleUp ? '#26A69A' : '#EF5350';
    pushSeriesPoint(activeCandle);
    if (chartStyle === 'candles' || chartStyle === 'bars') {
      mainSeries.applyOptions({ priceLineColor: activeColor });
    }

    if (openedNewBar && chartRef.current && chartRef.current.timeScale().scrollPosition() >= -1) {
      chartRef.current.timeScale().scrollToRealTime();
    }

    const change = activeCandle.close - activeCandle.open;
    const changePercent = activeCandle.open > 0 ? (change / activeCandle.open) * 100 : 0;
    setLiveReadout({
      open: activeCandle.open,
      high: activeCandle.high,
      low: activeCandle.low,
      close: activeCandle.close,
      volume: activeCandle.volume,
      change,
      changePercent,
    });

    if (latestTick.tickDirection === 'up' || latestTick.tickDirection === 'down') {
      setTickPulse(latestTick.tickDirection);
    }

    requestAnimationFrame(() => {
      syncPriceTagCoordinate();
      renderOverlayRef.current();
    });
  }, [latestTick, symbol, interval, chartStyle, assetClass, syncPriceTagCoordinate]);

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

      const finishDrag = () => {
        window.removeEventListener('pointermove', onWindowMove);
        window.removeEventListener('pointerup', finishDrag);
        window.removeEventListener('pointercancel', finishDrag);

        document.body.style.cursor = '';
        setChartCursor('');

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
        requestAnimationFrame(() => renderOverlayRef.current());
      };

      window.addEventListener('pointermove', onWindowMove);
      window.addEventListener('pointerup', finishDrag);
      window.addEventListener('pointercancel', finishDrag);
    },
    [clientToChartPoint, getCoordConverter, setChartCursor]
  );

  // Cursor-mode capture handlers on chart viewport (never blocks buttons outside viewport)
  const handleViewportPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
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

    // Grabbing any edit handle or non-interior body starts instant resize/extend/move
    if (
      hit.kind === 'handle' ||
      hit.drawing.id === selectedDrawingIdRef.current ||
      !hit.isInteriorArea
    ) {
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
      return;
    }

    // Unselected rectangle interior: allow chart panning if dragged, or select on clean click
    pointerDownPosRef.current = { x, y, candidateDrawingId: hit.drawing.id };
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

    if (hit && (hit.kind === 'handle' || !hit.isInteriorArea || hit.drawing.id === selectedDrawingIdRef.current)) {
      setChartCursor(hit.cursor);
    } else {
      setChartCursor('');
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

    // 2-point tools: trendline, ray, fib, rect (supports both drag-to-draw and 2-click placement)
    if (draftPoints.length === 0) {
      drawStartPxRef.current = { x: hit.x, y: hit.y };
      setDraftPoints([hit.point]);
      setHoverPoint(hit.point);
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      onAddDrawing({
        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        symbol,
        type: activeTool,
        points: [draftPoints[0], hit.point],
        color: drawingColor,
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

    if (activeTool === 'brush' && isBrushingRef.current) {
      const prev = brushPointsRef.current[brushPointsRef.current.length - 1];
      if (!prev || prev.time !== hit.point.time || Math.abs(prev.price - hit.point.price) > 0) {
        brushPointsRef.current = [...brushPointsRef.current, hit.point];
        setBrushPreview([...brushPointsRef.current]);
      }
      return;
    }
    setHoverPoint(hit.point);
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
        });
        onSelectTool('cursor');
      }
      return;
    }

    // Complete 2-point drawing immediately on release if user dragged >= 8px
    if (
      activeTool !== 'cursor' &&
      activeTool !== 'hline' &&
      activeTool !== 'vline' &&
      activeTool !== 'text' &&
      draftPoints.length === 1 &&
      drawStartPxRef.current
    ) {
      const hit = clientToChartPoint(e.clientX, e.clientY);
      const start = drawStartPxRef.current;
      drawStartPxRef.current = null;
      if (hit && Math.hypot(hit.x - start.x, hit.y - start.y) >= 8) {
        onAddDrawing({
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          type: activeTool,
          points: [draftPoints[0], hit.point],
          color: drawingColor,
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
        from: len - 180,
        to: len + 6,
      });
    } else {
      chart.timeScale().scrollToRealTime();
    }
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

  return (
    <div className="relative flex h-full w-full flex-col bg-[#0F131A]">
      {/* Floating OHLCV + Candle Countdown Legend Bar */}
      <div className="pointer-events-none absolute top-3 left-3 z-20 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-[#0F131A]/85 px-2.5 py-1.5 backdrop-blur-xs">
        <div className="flex items-center gap-2">
          <span className="font-display text-xs font-semibold text-slate-100">
            {displaySymbol} · {interval}
          </span>
          {liveStreaming && (
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full transition-transform ${
                tickPulse === 'up'
                  ? 'scale-125 bg-[#26A69A]'
                  : tickPulse === 'down'
                  ? 'scale-125 bg-[#EF5350]'
                  : 'bg-teal-400/80'
              }`}
            />
          )}
        </div>

        {readout && (
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className="text-slate-400">
              O{' '}
              <span className={isUp ? 'text-[#26A69A]' : 'text-[#EF5350]'}>
                {formatMarketPrice(readout.open, assetClass, symbol)}
              </span>
            </span>
            <span className="text-slate-400">
              H{' '}
              <span className={isUp ? 'text-[#26A69A]' : 'text-[#EF5350]'}>
                {formatMarketPrice(readout.high, assetClass, symbol)}
              </span>
            </span>
            <span className="text-slate-400">
              L{' '}
              <span className={isUp ? 'text-[#26A69A]' : 'text-[#EF5350]'}>
                {formatMarketPrice(readout.low, assetClass, symbol)}
              </span>
            </span>
            <span className="text-slate-400">
              C{' '}
              <span
                className={`transition-colors ${
                  tickPulse === 'up'
                    ? 'text-[#34D399]'
                    : tickPulse === 'down'
                    ? 'text-[#F87171]'
                    : isUp
                    ? 'text-[#26A69A]'
                    : 'text-[#EF5350]'
                }`}
              >
                {formatMarketPrice(readout.close, assetClass, symbol)}
              </span>
            </span>
            <span className={isUp ? 'text-[#26A69A]' : 'text-[#EF5350]'}>
              {readout.change >= 0 ? '+' : ''}
              {readout.changePercent.toFixed(2)}%
            </span>
            {readout.volume > 0 && (
              <span className="text-slate-400">
                Vol <span className="text-slate-200">{formatVolumeCompact(readout.volume)}</span>
              </span>
            )}
            <span className="text-slate-400">
              Close <span className="font-semibold text-amber-300">{countdownText}</span>
            </span>
            {oldestLoadedTime && (
              <span className="hidden text-slate-500 xl:inline">
                Since{' '}
                <span className="text-slate-300">
                  {IST_SINCE_DATE_FMT.format(new Date(oldestLoadedTime * 1000))}
                </span>
              </span>
            )}
            {loadingMoreHistory && (
              <span className="text-teal-300">Loading earlier bars...</span>
            )}
            {latestTick?.bid !== undefined && latestTick?.ask !== undefined && (
              <span className="hidden text-slate-400 xl:inline">
                B/A{' '}
                <span className="text-slate-200">
                  {latestTick.bid.toFixed(precision)} / {latestTick.ask.toFixed(precision)}
                </span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Active Drawing Tool Hint */}
      {activeTool !== 'cursor' && (
        <div className="pointer-events-none absolute top-3 right-24 z-20 rounded border border-teal-500/40 bg-[#131722]/90 px-2.5 py-1 text-[11px] font-medium text-teal-300">
          {activeTool === 'brush'
            ? 'Drag to draw · Esc for Cursor'
            : draftPoints.length === 1
            ? 'Release or click 2nd point to finish · Esc to cancel'
            : activeTool === 'hline' || activeTool === 'vline' || activeTool === 'text'
            ? 'Click chart to place · Esc for Cursor'
            : 'Click & drag or click 2 points · Esc for Cursor'}
        </div>
      )}

      {/* Selected Drawing Interactive Edit Bar */}
      {activeTool === 'cursor' && selectedDrawing && (
        <div className="absolute top-3 right-24 z-20 flex items-center gap-2 rounded-md border border-[#2A2E39] bg-[#131722]/95 px-2.5 py-1.5 text-[11px] text-slate-200 shadow-lg backdrop-blur-xs">
          <span className="whitespace-nowrap font-medium text-slate-300">
            {getDrawingTypeLabel(selectedDrawing.type)}
          </span>

          <div className="h-3.5 w-px bg-[#2A2E39]" />

          {/* Color Switcher */}
          <div className="flex items-center gap-1">
            {QUICK_EDIT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onUpdateDrawing({ ...selectedDrawing, color: hex })}
                title="Change drawing color"
                aria-label={`Color ${hex}`}
                className={`h-3 w-3 rounded-full transition-transform ${
                  selectedDrawing.color === hex
                    ? 'scale-125 ring-1 ring-white ring-offset-1 ring-offset-[#131722]'
                    : 'opacity-75 hover:opacity-100'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>

          {selectedDrawing.type !== 'text' && (
            <>
              <div className="h-3.5 w-px bg-[#2A2E39]" />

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
                          ? 'bg-[#2A2E39] text-white'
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
                    ? 'bg-[#2A2E39] text-teal-300'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Toggle Solid / Dashed line"
              >
                {selectedDrawing.lineStyle === 'dashed' ? 'Dashed' : 'Solid'}
              </button>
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
                  ? 'bg-teal-500/20 text-teal-300'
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
              className="inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium text-teal-300 hover:bg-[#1E222D]"
              title="Edit text note (or double-click text on chart)"
            >
              <Edit3 className="h-3 w-3" />
              Edit
            </button>
          )}

          <div className="h-3.5 w-px bg-[#2A2E39]" />

          <button
            type="button"
            onClick={handleDuplicateSelected}
            className="rounded p-1 text-slate-400 transition-colors hover:bg-[#1E222D] hover:text-white"
            title="Duplicate drawing"
            aria-label="Duplicate drawing"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onDeleteSelectedDrawing}
            className="rounded p-1 text-red-400 transition-colors hover:bg-red-500/15 hover:text-red-300"
            title="Delete drawing (Del)"
            aria-label="Delete drawing"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* TradingView-Style Right Price-Axis Live Price + Candle Close Countdown Tag */}
      {liveReadout && priceTagY !== null && (
        <div
          className="pointer-events-none absolute right-0.5 z-20 flex min-w-[78px] flex-col items-end rounded-l px-1.5 py-0.5 font-mono leading-tight text-white shadow-sm tabular-nums"
          style={{
            top: `${Math.round(priceTagY - 12)}px`,
            backgroundColor: isLiveCandleUp ? '#26A69A' : '#EF5350',
          }}
        >
          <span className="text-[11px] font-semibold">
            {formatMarketPrice(liveReadout.close, assetClass, symbol)}
          </span>
          <span className="text-[10px] font-medium text-white/95">{countdownText}</span>
        </div>
      )}

      {/* Quick Chart Actions (Jump to Latest, Fit & Pin Level) */}
      <div className="absolute right-24 bottom-9 z-20 flex items-center gap-1.5">
        {isScrolledLeft && (
          <button
            type="button"
            onClick={jumpToLatestWindow}
            className="rounded border border-teal-500/50 bg-[#131722]/95 px-2 py-1 text-[11px] font-medium text-teal-300 transition-colors hover:border-teal-400 hover:text-white"
            title="Jump back to latest live candle"
          >
            Latest →
          </button>
        )}
        {liveReadout && (
          <button
            type="button"
            onClick={() => onAddPriceLevel(liveReadout.close)}
            className="rounded border border-[#2A2E39] bg-[#131722]/90 px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-teal-500/60 hover:text-white"
            title="Pin a horizontal reference line at current price"
          >
            + Pin Level
          </button>
        )}
        <button
          type="button"
          onClick={() => chartRef.current?.timeScale().fitContent()}
          className="rounded border border-[#2A2E39] bg-[#131722]/90 px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
          title="Fit all loaded historical candles"
        >
          Fit All
        </button>
        <span className="pointer-events-none select-none pl-1 font-mono text-[11px] text-slate-400">
          IST (UTC+5:30)
        </span>
      </div>

      {/* Interactive Chart & Drawing Viewport */}
      <div
        ref={viewportRef}
        className="relative h-full min-h-[420px] w-full flex-1"
        onPointerDownCapture={handleViewportPointerDownCapture}
        onPointerMoveCapture={handleViewportPointerMoveCapture}
        onPointerUp={handleViewportPointerUp}
        onPointerLeave={() => {
          if (hoveredDrawingIdRef.current !== null) {
            hoveredDrawingIdRef.current = null;
            requestAnimationFrame(() => renderOverlayRef.current());
          }
          setChartCursor('');
        }}
        onDoubleClickCapture={handleViewportDoubleClickCapture}
      >
        {/* Canvas Mount for Lightweight Charts */}
        <div ref={containerRef} className="h-full w-full" />

        {/* Synchronized Drawing Render Overlay */}
        <canvas
          ref={overlayCanvasRef}
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
        />

        {/* Interactive Drawing Capture Layer (only intercepts pointer when a drawing tool is active) */}
        {activeTool !== 'cursor' && (
          <div
            className="absolute top-0 right-[82px] bottom-[28px] left-0 z-15 cursor-crosshair"
            onPointerDown={handleDrawPointerDown}
            onPointerMove={handleDrawPointerMove}
            onPointerUp={handleDrawPointerUp}
            onPointerLeave={() => {
              if (!isBrushingRef.current) setHoverPoint(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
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
          className="absolute z-30 flex items-center gap-1.5 rounded-md border border-[#2A2E39] bg-[#131722] p-1.5 shadow-lg"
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
            className="w-40 rounded border border-[#2A2E39] bg-[#0B0E14] px-2 py-1 text-xs text-white placeholder-slate-500 focus:border-teal-500 focus:outline-none"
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

      {loading && candles.length === 0 && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0F131A]/80">
          <span className="font-mono text-xs text-slate-400">
            Fetching live {displaySymbol} market candles...
          </span>
        </div>
      )}
    </div>
  );
};
