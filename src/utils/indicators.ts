import { AssetClass, ChartInterval, OhlcvCandle } from '../types/market';

export interface LinePoint {
  time: number;
  value: number;
}

export const INTERVAL_SECONDS: Record<ChartInterval, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
  '1W': 604800,
};

export function getCandleBucketBounds(
  nowSec: number,
  interval: ChartInterval
): { bucketTime: number; nextCloseTime: number } {
  if (interval === '1W') {
    // Align weekly boundary to Monday 00:00 UTC (epoch 1970-01-01 was Thursday; first Monday is +345600s)
    const mondayOffset = 345600;
    const weekSec = 604800;
    const bucketTime = Math.floor((nowSec - mondayOffset) / weekSec) * weekSec + mondayOffset;
    return { bucketTime, nextCloseTime: bucketTime + weekSec };
  }

  const step = INTERVAL_SECONDS[interval];
  const bucketTime = Math.floor(nowSec / step) * step;
  return { bucketTime, nextCloseTime: bucketTime + step };
}

export function formatCountdown(remainingSec: number): string {
  const safe = Math.max(0, Math.floor(remainingSec));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');

  if (days > 0) {
    return `${days}d ${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function computeSMA(candles: OhlcvCandle[], period: number): LinePoint[] {
  if (candles.length < period) return [];
  const out: LinePoint[] = [];
  let sum = 0;

  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) {
      sum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      out.push({
        time: candles[i].time,
        value: sum / period,
      });
    }
  }

  return out;
}

export function computeEMA(candles: OhlcvCandle[], period: number): LinePoint[] {
  if (candles.length < period) return [];
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i++) {
    ema += candles[i].close;
  }
  ema /= period;

  const out: LinePoint[] = [{ time: candles[period - 1].time, value: ema }];
  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    out.push({ time: candles[i].time, value: ema });
  }
  return out;
}

export function computeBollingerBands(
  candles: OhlcvCandle[],
  period = 20,
  stdDevMult = 2
): { upper: LinePoint[]; middle: LinePoint[]; lower: LinePoint[] } {
  if (candles.length < period) return { upper: [], middle: [], lower: [] };

  const upper: LinePoint[] = [];
  const middle: LinePoint[] = [];
  const lower: LinePoint[] = [];

  for (let i = period - 1; i < candles.length; i++) {
    const slice = candles.slice(i - period + 1, i + 1);
    const mean = slice.reduce((s, c) => s + c.close, 0) / period;
    const variance =
      slice.reduce((s, c) => s + (c.close - mean) * (c.close - mean), 0) / period;
    const sd = Math.sqrt(variance);

    const t = candles[i].time;
    middle.push({ time: t, value: mean });
    upper.push({ time: t, value: mean + stdDevMult * sd });
    lower.push({ time: t, value: mean - stdDevMult * sd });
  }

  return { upper, middle, lower };
}

export function computeRSI(candles: OhlcvCandle[], period = 14): LinePoint[] {
  if (candles.length <= period) return [];

  const out: LinePoint[] = [];
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i <= period; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    if (delta >= 0) avgGain += delta;
    else avgLoss += Math.abs(delta);
  }
  avgGain /= period;
  avgLoss /= period;

  const firstRs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  out.push({
    time: candles[period].time,
    value: avgLoss === 0 ? 100 : 100 - 100 / (1 + firstRs),
  });

  for (let i = period + 1; i < candles.length; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    out.push({
      time: candles[i].time,
      value: avgLoss === 0 ? 100 : 100 - 100 / (1 + rs),
    });
  }

  return out;
}

export function getPricePrecision(assetClass: AssetClass, symbol: string, price: number): number {
  const sym = symbol.toUpperCase();
  if (assetClass === 'forex') {
    if (sym.includes('JPY') || sym.includes('INR')) return 3;
    return 5;
  }
  if (price > 0 && price < 1) return 5;
  if (price >= 1 && price < 10) return 4;
  return 2;
}

export function formatMarketPrice(
  price: number,
  assetClass: AssetClass,
  symbol: string
): string {
  if (!Number.isFinite(price)) return '—';
  const decimals = getPricePrecision(assetClass, symbol, price);
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(price);
}

export function formatVolumeCompact(volume: number): string {
  if (!Number.isFinite(volume) || volume <= 0) return '—';
  if (volume >= 1_000_000_000) return `${(volume / 1_000_000_000).toFixed(2)}B`;
  if (volume >= 1_000_000) return `${(volume / 1_000_000).toFixed(2)}M`;
  if (volume >= 1_000) return `${(volume / 1_000).toFixed(1)}K`;
  return String(Math.round(volume));
}

export function getPipConfig(
  assetClass: AssetClass,
  symbol: string,
  refPrice: number
): { pipSize: number; unit: 'pips' | 'pts'; decimals: number } {
  const sym = symbol.toUpperCase();
  if (assetClass === 'forex') {
    if (sym.includes('JPY') || sym.includes('INR')) {
      return { pipSize: 0.01, unit: 'pips', decimals: 1 };
    }
    return { pipSize: 0.0001, unit: 'pips', decimals: 1 };
  }
  if (assetClass === 'commodity') {
    // Gold (XAU/USD / GC=F): 1 pip = $0.10 ($1.00 move = 10.0 pips, standard Exness/MT pip convention)
    if (sym.includes('XAU') || sym.includes('GC=F')) {
      return { pipSize: 0.1, unit: 'pips', decimals: 1 };
    }
    // Silver & WTI Oil: 1 pip = $0.01
    return { pipSize: 0.01, unit: 'pips', decimals: 1 };
  }
  if (refPrice > 0 && refPrice < 1) {
    return { pipSize: 0.0001, unit: 'pips', decimals: 1 };
  }
  if (refPrice >= 1 && refPrice < 20) {
    return { pipSize: 0.01, unit: 'pips', decimals: 1 };
  }
  return { pipSize: 1, unit: 'pts', decimals: 2 };
}

export function formatDurationCompact(seconds: number): string {
  const abs = Math.abs(Math.round(seconds));
  if (abs < 60) return `${abs}s`;
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${mins}m`;
}
