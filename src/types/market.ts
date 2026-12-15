export type AssetClass = 'commodity' | 'crypto' | 'forex' | 'index' | 'stock';

export type ChartInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1D' | '1W';

export type ChartStyle = 'candles' | 'bars' | 'area' | 'line';

export type IndicatorId = 'ema20' | 'sma50' | 'bb' | 'volume' | 'rsi' | 'orderflow';

export interface OhlcvCandle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVol?: number;
  sellVol?: number;
}

export interface MarketChartPayload {
  symbol: string;
  displaySymbol: string;
  name: string;
  assetClass: AssetClass;
  exchange: string;
  currency: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  high24h: number;
  low24h: number;
  volume: number;
  interval: ChartInterval;
  hasMoreHistory?: boolean;
  marketOpen?: boolean;
  updatedAt: string;
  candles: OhlcvCandle[];
}

export interface MarketHistoryPayload {
  symbol: string;
  interval: ChartInterval;
  candles: OhlcvCandle[];
  hasMore: boolean;
  source?: string;
}

export interface LiveTickEvent {
  symbol: string;
  price?: number;
  bid?: number;
  ask?: number;
  volume?: number;
  serverTime: number; // Unix seconds
  marketTime?: number; // Exchange last trade unix seconds
  marketOpen?: boolean;
  bucketTime: number; // Current candle open unix seconds
  nextCloseTime: number; // Current candle close unix seconds
  tickDirection: 'up' | 'down' | 'flat';
  source: string;
}

export interface WatchlistQuote {
  querySymbol: string;
  symbol: string;
  displaySymbol: string;
  name: string;
  assetClass: AssetClass;
  exchange: string;
  currency: string;
  price: number;
  change: number;
  changePercent: number;
  sparkline: number[];
}

export interface SearchResultItem {
  symbol: string;
  displaySymbol: string;
  name: string;
  assetClass: AssetClass;
  exchange: string;
}

export interface HorizontalPriceLevel {
  id: string;
  symbol: string;
  price: number;
  label: string;
  color: string;
}

export type DrawingToolId =
  | 'cursor'
  | 'trendline'
  | 'hsegment'
  | 'ray'
  | 'hline'
  | 'vline'
  | 'elliott'
  | 'polyline'
  | 'long'
  | 'short'
  | 'measure'
  | 'fib'
  | 'rect'
  | 'rotated_rect'
  | 'circle'
  | 'brush'
  | 'text';

export interface DrawingPoint {
  time: number; // Unix timestamp in seconds
  price: number;
}

export interface ChartDrawing {
  id: string;
  symbol: string;
  type: Exclude<DrawingToolId, 'cursor'>;
  points: DrawingPoint[];
  color: string;
  text?: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed';
  extendRight?: boolean;
  createdAt?: number;
}

export type LayoutThemeId = 'dark' | 'midnight' | 'light' | 'monochrome';

export interface ChartSettings {
  theme: LayoutThemeId;
  chartBgColor: string;
  gridVisible: boolean;
  gridColor: string;
  axisTextColor: string;
  upCandleColor: string;
  downCandleColor: string;
  borderUpColor: string;
  borderDownColor: string;
  wickUpColor: string;
  wickDownColor: string;
  showBorders: boolean;
  showWicks: boolean;
  showPriceLine: boolean;
  showCountdown: boolean;
  legendTextColor: string;
  legendUseCandleColors: boolean;
  timezone: string;
  crosshairColor: string;
}

export interface SavedChartLayout {
  id: string;
  name: string;
  symbol: string;
  displaySymbol: string;
  interval: ChartInterval;
  chartStyle: ChartStyle;
  activeIndicators: IndicatorId[];
  drawings: ChartDrawing[];
  priceLevels: HorizontalPriceLevel[];
  settings?: ChartSettings;
  savedAt: number;
}

