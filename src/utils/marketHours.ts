import type { AssetClass } from '../types/market.ts';

export function inferAssetClass(symbol: string): AssetClass {
  const s = symbol.trim().toUpperCase();
  if (
    s.endsWith('-USD') ||
    s === 'BTC' ||
    s === 'BTCUSD' ||
    s === 'BTC/USD' ||
    s === 'ETH' ||
    s === 'ETHUSD' ||
    s === 'ETH/USD' ||
    s === 'SOL' ||
    s === 'SOLUSD' ||
    s === 'SOL/USD'
  ) {
    return 'crypto';
  }
  if (
    s.endsWith('=X') ||
    s === 'EURUSD' ||
    s === 'EUR/USD' ||
    s === 'GBPUSD' ||
    s === 'GBP/USD' ||
    s === 'USDJPY' ||
    s === 'USD/JPY' ||
    s === 'USDINR' ||
    s === 'USD/INR'
  ) {
    return 'forex';
  }
  if (
    s.endsWith('=F') ||
    s === 'XAUUSD' ||
    s === 'XAU/USD' ||
    s === 'GOLD' ||
    s === 'XAGUSD' ||
    s === 'XAG/USD' ||
    s === 'SILVER' ||
    s === 'USOIL' ||
    s === 'WTI' ||
    s === 'WTI/USD' ||
    s === 'NATGAS' ||
    s === 'NG/USD'
  ) {
    return 'commodity';
  }
  if (s.startsWith('^') || s === 'NIFTY' || s === 'SPX') {
    return 'index';
  }
  return 'stock';
}

/**
 * Determines whether a market is closed purely by global UTC trading schedule:
 * - Crypto: Open 24/7
 * - Forex / Spot Metals / Energy CFDs: Closed Friday 22:02 UTC -> Sunday 21:00 UTC (all Saturday)
 * - Stocks / Indices: Closed Saturday & Sunday
 */
export function isMarketClosedBySchedule(
  assetClass: AssetClass,
  nowMs: number = Date.now()
): boolean {
  if (assetClass === 'crypto') return false;

  const dt = new Date(nowMs);
  const dow = dt.getUTCDay(); // 0 = Sun ... 6 = Sat
  if (dow === 6) return true; // Saturday closed for all non-crypto markets

  if (assetClass === 'stock' || assetClass === 'index') {
    return dow === 0; // Sunday closed for equities & indices
  }

  // Forex & Commodities (24/5 FX & Metals market)
  const utcMinutes = dt.getUTCHours() * 60 + dt.getUTCMinutes();
  if (dow === 5 && utcMinutes >= 22 * 60 + 2) return true;
  if (dow === 0 && utcMinutes < 21 * 60) return true;

  return false;
}

/**
 * Checks if the upstream exchange quote timestamp is stale (> 10 min old),
 * catching market holidays and after-hours pauses for equities/indices.
 */
export function isMarketTimeStale(
  assetClass: AssetClass,
  marketTimeSec?: number,
  nowSec: number = Math.floor(Date.now() / 1000)
): boolean {
  if (assetClass === 'crypto') return false;
  if (typeof marketTimeSec !== 'number' || !Number.isFinite(marketTimeSec)) return false;
  return nowSec - marketTimeSec > 600;
}
