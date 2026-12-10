import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchSwissquoteSpot,
  getCachedExnessQuoteSummary,
  getExnessHistoryBefore,
  getExnessInitialChart,
  warmExnessCacheInBackground,
} from './server/exness.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface OhlcvCandle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface AliasEntry {
  displaySymbol: string;
  yahooSymbol: string;
  name: string;
  assetClass: 'commodity' | 'crypto' | 'forex' | 'index' | 'stock';
  exchange: string;
  coinbasePair?: string;
  krakenPair?: string;
  exnessSymbol?: string;
  swissquotePair?: string;
}

const SYMBOL_ALIASES: Record<string, AliasEntry> = {
  XAUUSD: {
    displaySymbol: 'XAU/USD',
    yahooSymbol: 'GC=F',
    name: 'Gold Spot / US Dollar',
    assetClass: 'commodity',
    exchange: 'Exness / Spot',
    exnessSymbol: 'XAUUSD',
    swissquotePair: 'XAU/USD',
  },
  'XAU/USD': {
    displaySymbol: 'XAU/USD',
    yahooSymbol: 'GC=F',
    name: 'Gold Spot / US Dollar',
    assetClass: 'commodity',
    exchange: 'Exness / Spot',
    exnessSymbol: 'XAUUSD',
    swissquotePair: 'XAU/USD',
  },
  GOLD: {
    displaySymbol: 'XAU/USD',
    yahooSymbol: 'GC=F',
    name: 'Gold Spot / US Dollar',
    assetClass: 'commodity',
    exchange: 'Exness / Spot',
    exnessSymbol: 'XAUUSD',
    swissquotePair: 'XAU/USD',
  },
  'GC=F': {
    displaySymbol: 'XAU/USD',
    yahooSymbol: 'GC=F',
    name: 'Gold Spot / US Dollar',
    assetClass: 'commodity',
    exchange: 'Exness / Spot',
    exnessSymbol: 'XAUUSD',
    swissquotePair: 'XAU/USD',
  },
  XAGUSD: {
    displaySymbol: 'XAG/USD',
    yahooSymbol: 'SI=F',
    name: 'Silver Spot / US Dollar',
    assetClass: 'commodity',
    exchange: 'Exness / Spot',
    exnessSymbol: 'XAGUSD',
    swissquotePair: 'XAG/USD',
  },
  SILVER: {
    displaySymbol: 'XAG/USD',
    yahooSymbol: 'SI=F',
    name: 'Silver Spot / US Dollar',
    assetClass: 'commodity',
    exchange: 'Exness / Spot',
    exnessSymbol: 'XAGUSD',
    swissquotePair: 'XAG/USD',
  },
  'SI=F': {
    displaySymbol: 'XAG/USD',
    yahooSymbol: 'SI=F',
    name: 'Silver Spot / US Dollar',
    assetClass: 'commodity',
    exchange: 'Exness / Spot',
    exnessSymbol: 'XAGUSD',
    swissquotePair: 'XAG/USD',
  },
  USOIL: {
    displaySymbol: 'WTI/USD',
    yahooSymbol: 'CL=F',
    name: 'Crude Oil WTI',
    assetClass: 'commodity',
    exchange: 'Exness / CFD',
    exnessSymbol: 'USOIL',
  },
  WTI: {
    displaySymbol: 'WTI/USD',
    yahooSymbol: 'CL=F',
    name: 'Crude Oil WTI',
    assetClass: 'commodity',
    exchange: 'Exness / CFD',
    exnessSymbol: 'USOIL',
  },
  'CL=F': {
    displaySymbol: 'WTI/USD',
    yahooSymbol: 'CL=F',
    name: 'Crude Oil WTI',
    assetClass: 'commodity',
    exchange: 'Exness / CFD',
    exnessSymbol: 'USOIL',
  },
  NATGAS: {
    displaySymbol: 'NG/USD',
    yahooSymbol: 'NG=F',
    name: 'Natural Gas',
    assetClass: 'commodity',
    exchange: 'NYMEX',
  },
  BTCUSD: {
    displaySymbol: 'BTC/USD',
    yahooSymbol: 'BTC-USD',
    name: 'Bitcoin / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'BTC-USD',
    krakenPair: 'XBTUSD',
  },
  'BTC/USD': {
    displaySymbol: 'BTC/USD',
    yahooSymbol: 'BTC-USD',
    name: 'Bitcoin / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'BTC-USD',
    krakenPair: 'XBTUSD',
  },
  BTC: {
    displaySymbol: 'BTC/USD',
    yahooSymbol: 'BTC-USD',
    name: 'Bitcoin / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'BTC-USD',
    krakenPair: 'XBTUSD',
  },
  'BTC-USD': {
    displaySymbol: 'BTC/USD',
    yahooSymbol: 'BTC-USD',
    name: 'Bitcoin / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'BTC-USD',
    krakenPair: 'XBTUSD',
  },
  ETHUSD: {
    displaySymbol: 'ETH/USD',
    yahooSymbol: 'ETH-USD',
    name: 'Ethereum / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'ETH-USD',
    krakenPair: 'ETHUSD',
  },
  ETH: {
    displaySymbol: 'ETH/USD',
    yahooSymbol: 'ETH-USD',
    name: 'Ethereum / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'ETH-USD',
    krakenPair: 'ETHUSD',
  },
  'ETH-USD': {
    displaySymbol: 'ETH/USD',
    yahooSymbol: 'ETH-USD',
    name: 'Ethereum / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'ETH-USD',
    krakenPair: 'ETHUSD',
  },
  SOLUSD: {
    displaySymbol: 'SOL/USD',
    yahooSymbol: 'SOL-USD',
    name: 'Solana / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'SOL-USD',
    krakenPair: 'SOLUSD',
  },
  SOL: {
    displaySymbol: 'SOL/USD',
    yahooSymbol: 'SOL-USD',
    name: 'Solana / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'SOL-USD',
    krakenPair: 'SOLUSD',
  },
  'SOL-USD': {
    displaySymbol: 'SOL/USD',
    yahooSymbol: 'SOL-USD',
    name: 'Solana / US Dollar',
    assetClass: 'crypto',
    exchange: 'Kraken / Coinbase',
    coinbasePair: 'SOL-USD',
    krakenPair: 'SOLUSD',
  },
  EURUSD: {
    displaySymbol: 'EUR/USD',
    yahooSymbol: 'EURUSD=X',
    name: 'Euro / US Dollar',
    assetClass: 'forex',
    exchange: 'Exness / Spot',
    exnessSymbol: 'EURUSD',
    swissquotePair: 'EUR/USD',
  },
  'EUR/USD': {
    displaySymbol: 'EUR/USD',
    yahooSymbol: 'EURUSD=X',
    name: 'Euro / US Dollar',
    assetClass: 'forex',
    exchange: 'Exness / Spot',
    exnessSymbol: 'EURUSD',
    swissquotePair: 'EUR/USD',
  },
  'EURUSD=X': {
    displaySymbol: 'EUR/USD',
    yahooSymbol: 'EURUSD=X',
    name: 'Euro / US Dollar',
    assetClass: 'forex',
    exchange: 'Exness / Spot',
    exnessSymbol: 'EURUSD',
    swissquotePair: 'EUR/USD',
  },
  GBPUSD: {
    displaySymbol: 'GBP/USD',
    yahooSymbol: 'GBPUSD=X',
    name: 'British Pound / US Dollar',
    assetClass: 'forex',
    exchange: 'Exness / Spot',
    exnessSymbol: 'GBPUSD',
    swissquotePair: 'GBP/USD',
  },
  'GBP/USD': {
    displaySymbol: 'GBP/USD',
    yahooSymbol: 'GBPUSD=X',
    name: 'British Pound / US Dollar',
    assetClass: 'forex',
    exchange: 'Exness / Spot',
    exnessSymbol: 'GBPUSD',
    swissquotePair: 'GBP/USD',
  },
  'GBPUSD=X': {
    displaySymbol: 'GBP/USD',
    yahooSymbol: 'GBPUSD=X',
    name: 'British Pound / US Dollar',
    assetClass: 'forex',
    exchange: 'Exness / Spot',
    exnessSymbol: 'GBPUSD',
    swissquotePair: 'GBP/USD',
  },
  USDJPY: {
    displaySymbol: 'USD/JPY',
    yahooSymbol: 'USDJPY=X',
    name: 'US Dollar / Japanese Yen',
    assetClass: 'forex',
    exchange: 'Exness / Spot',
    exnessSymbol: 'USDJPY',
    swissquotePair: 'USD/JPY',
  },
  'USDJPY=X': {
    displaySymbol: 'USD/JPY',
    yahooSymbol: 'USDJPY=X',
    name: 'US Dollar / Japanese Yen',
    assetClass: 'forex',
    exchange: 'Exness / Spot',
    exnessSymbol: 'USDJPY',
    swissquotePair: 'USD/JPY',
  },
  USDINR: {
    displaySymbol: 'USD/INR',
    yahooSymbol: 'USDINR=X',
    name: 'US Dollar / Indian Rupee',
    assetClass: 'forex',
    exchange: 'FX Spot',
  },
  'USD/INR': {
    displaySymbol: 'USD/INR',
    yahooSymbol: 'USDINR=X',
    name: 'US Dollar / Indian Rupee',
    assetClass: 'forex',
    exchange: 'FX Spot',
  },
  'USDINR=X': {
    displaySymbol: 'USD/INR',
    yahooSymbol: 'USDINR=X',
    name: 'US Dollar / Indian Rupee',
    assetClass: 'forex',
    exchange: 'FX Spot',
  },
  NIFTY: {
    displaySymbol: 'NIFTY 50',
    yahooSymbol: '^NSEI',
    name: 'NSE Nifty 50 Index',
    assetClass: 'index',
    exchange: 'NSE',
  },
  '^NSEI': {
    displaySymbol: 'NIFTY 50',
    yahooSymbol: '^NSEI',
    name: 'NSE Nifty 50 Index',
    assetClass: 'index',
    exchange: 'NSE',
  },
  SPX: {
    displaySymbol: 'S&P 500',
    yahooSymbol: '^GSPC',
    name: 'S&P 500 Index',
    assetClass: 'index',
    exchange: 'NYSE / CME',
  },
  '^GSPC': {
    displaySymbol: 'S&P 500',
    yahooSymbol: '^GSPC',
    name: 'S&P 500 Index',
    assetClass: 'index',
    exchange: 'NYSE / CME',
  },
};

const INTERVAL_CONFIG: Record<
  string,
  { yahooInterval: string; yahooRange?: string; lookbackYears?: number; aggregateHours?: number }
> = {
  '1m': { yahooInterval: '1m', yahooRange: '7d' },
  '5m': { yahooInterval: '5m', yahooRange: '60d' },
  '15m': { yahooInterval: '15m', yahooRange: '60d' },
  '1h': { yahooInterval: '1h', yahooRange: '730d' },
  '4h': { yahooInterval: '1h', yahooRange: '730d', aggregateHours: 4 },
  '1D': { yahooInterval: '1d', lookbackYears: 25 },
  '1W': { yahooInterval: '1wk', lookbackYears: 25 },
};

function resolveSymbol(raw: string): AliasEntry {
  const cleaned = raw.trim().toUpperCase();
  if (SYMBOL_ALIASES[cleaned]) {
    return SYMBOL_ALIASES[cleaned];
  }
  const noSlash = cleaned.replace(/\//g, '');
  if (SYMBOL_ALIASES[noSlash]) {
    return SYMBOL_ALIASES[noSlash];
  }

  let assetClass: AliasEntry['assetClass'] = 'stock';
  if (cleaned.endsWith('=X')) assetClass = 'forex';
  else if (cleaned.endsWith('-USD')) assetClass = 'crypto';
  else if (cleaned.endsWith('=F')) assetClass = 'commodity';
  else if (cleaned.startsWith('^')) assetClass = 'index';

  return {
    displaySymbol: cleaned,
    yahooSymbol: cleaned,
    name: cleaned,
    assetClass,
    exchange: 'Market',
    coinbasePair: assetClass === 'crypto' && cleaned.endsWith('-USD') ? cleaned : undefined,
  };
}

function aggregateCandles(candles: OhlcvCandle[], hours: number): OhlcvCandle[] {
  const bucketSeconds = hours * 3600;
  const buckets = new Map<number, OhlcvCandle>();

  for (const c of candles) {
    const bucketTime = Math.floor(c.time / bucketSeconds) * bucketSeconds;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

const INTERVAL_SECONDS: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
  '1W': 604800,
};

function getCandleBucketBounds(nowSec: number, interval: string): {
  bucketTime: number;
  nextCloseTime: number;
} {
  if (interval === '1W') {
    const offset = 345600;
    const weekSec = 604800;
    const bucketTime = Math.floor((nowSec + offset) / weekSec) * weekSec - offset;
    return { bucketTime, nextCloseTime: bucketTime + weekSec };
  }
  const step = INTERVAL_SECONDS[interval] ?? 900;
  const bucketTime = Math.floor(nowSec / step) * step;
  return { bucketTime, nextCloseTime: bucketTime + step };
}

async function fetchCoinbaseSpot(pair: string): Promise<number | null> {
  try {
    const res = await fetch(`https://api.coinbase.com/v2/prices/${encodeURIComponent(pair)}/spot`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: { amount?: string } };
    const price = Number.parseFloat(data?.data?.amount ?? '');
    return Number.isFinite(price) ? price : null;
  } catch {
    return null;
  }
}

async function fetchKrakenTicker(
  pair: string
): Promise<{ price: number; bid?: number; ask?: number; volume?: number } | null> {
  try {
    const res = await fetch(
      `https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(pair)}`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      error?: string[];
      result?: Record<
        string,
        {
          a?: [string, string, string];
          b?: [string, string, string];
          c?: [string, string];
          v?: [string, string];
        }
      >;
    };
    const firstKey = data.result ? Object.keys(data.result)[0] : undefined;
    if (!firstKey || !data.result) return null;
    const ticker = data.result[firstKey];
    const price = Number.parseFloat(ticker?.c?.[0] ?? '');
    if (!Number.isFinite(price)) return null;
    const bid = Number.parseFloat(ticker?.b?.[0] ?? '');
    const ask = Number.parseFloat(ticker?.a?.[0] ?? '');
    const volume = Number.parseFloat(ticker?.v?.[1] ?? '');
    return {
      price,
      bid: Number.isFinite(bid) ? bid : undefined,
      ask: Number.isFinite(ask) ? ask : undefined,
      volume: Number.isFinite(volume) ? volume : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchYahooLiveTick(
  yahooSymbol: string
): Promise<{ price: number; marketTime?: number; volume?: number } | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      yahooSymbol
    )}?interval=1m&range=1d&includePrePost=true`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
      },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            regularMarketTime?: number;
            regularMarketVolume?: number;
          };
        }>;
      };
    };
    const meta = json.chart?.result?.[0]?.meta;
    if (!meta || typeof meta.regularMarketPrice !== 'number') return null;
    return {
      price: meta.regularMarketPrice,
      marketTime: typeof meta.regularMarketTime === 'number' ? meta.regularMarketTime : undefined,
      volume: typeof meta.regularMarketVolume === 'number' ? meta.regularMarketVolume : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchLiveTickData(resolved: AliasEntry): Promise<{
  price: number;
  bid?: number;
  ask?: number;
  volume?: number;
  marketTime?: number;
  source: string;
} | null> {
  if (resolved.swissquotePair) {
    const sq = await fetchSwissquoteSpot(resolved.swissquotePair);
    if (sq) {
      return {
        price: sq.price,
        bid: sq.bid,
        ask: sq.ask,
        marketTime: Math.floor(Date.now() / 1000),
        source: 'Swissquote Spot',
      };
    }
  }

  if (resolved.krakenPair) {
    const kraken = await fetchKrakenTicker(resolved.krakenPair);
    if (kraken) {
      return {
        ...kraken,
        marketTime: Math.floor(Date.now() / 1000),
        source: 'Kraken Live',
      };
    }
  }

  if (resolved.coinbasePair) {
    const spot = await fetchCoinbaseSpot(resolved.coinbasePair);
    if (spot !== null) {
      return {
        price: spot,
        marketTime: Math.floor(Date.now() / 1000),
        source: 'Coinbase Live',
      };
    }
  }

  const yahoo = await fetchYahooLiveTick(resolved.yahooSymbol);
  if (yahoo) {
    return {
      price: yahoo.price,
      volume: yahoo.volume,
      marketTime: yahoo.marketTime,
      source: 'Yahoo Live',
    };
  }

  return null;
}

async function fetchCoinbaseHistoryBefore(
  pair: string,
  intervalKey: string,
  beforeSec: number
): Promise<{ candles: OhlcvCandle[]; hasMore: boolean }> {
  const granularityMap: Record<string, { gran: number; pages: number; aggregateHours?: number }> = {
    '1m': { gran: 60, pages: 6 },
    '5m': { gran: 300, pages: 6 },
    '15m': { gran: 900, pages: 6 },
    '1h': { gran: 3600, pages: 6 },
    '4h': { gran: 3600, pages: 8, aggregateHours: 4 },
  };
  const cfg = granularityMap[intervalKey];
  if (!cfg) return { candles: [], hasMore: false };

  const pageSpan = 300 * cfg.gran;
  const pageIndices = Array.from({ length: cfg.pages }, (_, i) => i);

  const rawPages = await Promise.all(
    pageIndices.map(async (idx) => {
      const endSec = beforeSec - idx * pageSpan;
      const startSec = endSec - pageSpan;
      if (endSec <= 0) return [] as OhlcvCandle[];
      const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(
        pair
      )}/candles?granularity=${cfg.gran}&start=${encodeURIComponent(
        new Date(startSec * 1000).toISOString()
      )}&end=${encodeURIComponent(new Date(endSec * 1000).toISOString())}`;

      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Ledgerline/1.0' },
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return [] as OhlcvCandle[];
        const rows = (await res.json()) as Array<[number, number, number, number, number, number]>;
        if (!Array.isArray(rows)) return [] as OhlcvCandle[];
        return rows
          .filter(
            (r) =>
              Array.isArray(r) &&
              r.length >= 6 &&
              Number.isFinite(r[0]) &&
              Number.isFinite(r[1]) &&
              Number.isFinite(r[2]) &&
              Number.isFinite(r[3]) &&
              Number.isFinite(r[4]) &&
              r[0] < beforeSec
          )
          .map((r) => ({
            time: r[0],
            low: r[1],
            high: r[2],
            open: r[3],
            close: r[4],
            volume: Number.isFinite(r[5]) ? r[5] : 0,
          }));
      } catch {
        return [] as OhlcvCandle[];
      }
    })
  );

  const dedup = new Map<number, OhlcvCandle>();
  for (const page of rawPages) {
    for (const c of page) {
      if (!dedup.has(c.time)) dedup.set(c.time, c);
    }
  }

  let sorted = Array.from(dedup.values()).sort((a, b) => a.time - b.time);
  if (cfg.aggregateHours) {
    sorted = aggregateCandles(sorted, cfg.aggregateHours).filter((c) => c.time < beforeSec);
  }

  const tenYearsAgo = Math.floor(Date.now() / 1000) - 10 * 365 * 86400;
  const hasMore = sorted.length > 0 && sorted[0].time > tenYearsAgo;
  return { candles: sorted, hasMore };
}

async function fetchYahoo1mWindow(
  yahooSymbol: string,
  startSec: number,
  endSec: number
): Promise<OhlcvCandle[]> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      yahooSymbol
    )}?interval=1m&period1=${Math.floor(startSec)}&period2=${Math.floor(endSec)}&includePrePost=false`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return [];
    const json = (await response.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
    const result = json.chart?.result?.[0];
    if (!result) return [];
    const timestamps = result.timestamp ?? [];
    const quote = result.indicators?.quote?.[0] ?? {};
    const opens = quote.open ?? [];
    const highs = quote.high ?? [];
    const lows = quote.low ?? [];
    const closes = quote.close ?? [];
    const volumes = quote.volume ?? [];
    const out: OhlcvCandle[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i];
      const o = opens[i];
      const h = highs[i];
      const l = lows[i];
      const c = closes[i];
      const v = volumes[i] ?? 0;
      if (
        typeof t === 'number' &&
        typeof o === 'number' &&
        typeof h === 'number' &&
        typeof l === 'number' &&
        typeof c === 'number' &&
        Number.isFinite(o) &&
        Number.isFinite(h) &&
        Number.isFinite(l) &&
        Number.isFinite(c)
      ) {
        out.push({
          time: t,
          open: o,
          high: h,
          low: l,
          close: c,
          volume: typeof v === 'number' && Number.isFinite(v) ? v : 0,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchYahooChart(yahooSymbol: string, intervalKey: string, rangeOverride?: string) {
  const cfg = INTERVAL_CONFIG[intervalKey] ?? INTERVAL_CONFIG['15m'];
  const nowSec = Math.floor(Date.now() / 1000);
  const queryWindow = rangeOverride
    ? `range=${encodeURIComponent(rangeOverride)}`
    : cfg.lookbackYears
    ? `period1=${nowSec - cfg.lookbackYears * 365 * 86400}&period2=${nowSec}`
    : `range=${encodeURIComponent(cfg.yahooRange ?? '60d')}`;

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yahooSymbol
  )}?interval=${encodeURIComponent(cfg.yahooInterval)}&${queryWindow}&includePrePost=false`;

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Market feed HTTP ${response.status}`);
  }

  const json = (await response.json()) as {
    chart?: {
      result?: Array<{
        meta?: {
          symbol?: string;
          shortName?: string;
          longName?: string;
          currency?: string;
          exchangeName?: string;
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
          regularMarketDayHigh?: number;
          regularMarketDayLow?: number;
          regularMarketVolume?: number;
        };
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
      error?: { description?: string } | null;
    };
  };

  const result = json.chart?.result?.[0];
  if (!result || !result.meta) {
    throw new Error(json.chart?.error?.description || `Symbol "${yahooSymbol}" not found`);
  }

  const timestamps = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0] ?? {};
  const opens = quote.open ?? [];
  const highs = quote.high ?? [];
  const lows = quote.low ?? [];
  const closes = quote.close ?? [];
  const volumes = quote.volume ?? [];

  const rawCandles: OhlcvCandle[] = [];
  let prevTime = -1;

  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    const v = volumes[i] ?? 0;

    if (
      typeof t !== 'number' ||
      typeof o !== 'number' ||
      typeof h !== 'number' ||
      typeof l !== 'number' ||
      typeof c !== 'number' ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(c)
    ) {
      continue;
    }

    if (t <= prevTime) continue;
    prevTime = t;

    rawCandles.push({
      time: t,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: typeof v === 'number' && Number.isFinite(v) ? v : 0,
    });
  }

  const candles = cfg.aggregateHours
    ? aggregateCandles(rawCandles, cfg.aggregateHours)
    : rawCandles;

  return {
    meta: result.meta,
    candles,
  };
}

// Lightweight 4-second response cache for batch quotes
const quoteCache = new Map<string, { expiresAt: number; data: unknown }>();

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/market/chart', async (req, res) => {
    try {
      const rawSymbol = String(req.query.symbol ?? 'XAUUSD');
      const interval = String(req.query.interval ?? '15m');
      const resolved = resolveSymbol(rawSymbol);

      if (resolved.exnessSymbol) {
        const [exData, sqSpot] = await Promise.all([
          getExnessInitialChart(resolved.exnessSymbol, interval),
          resolved.swissquotePair
            ? fetchSwissquoteSpot(resolved.swissquotePair)
            : Promise.resolve(null),
        ]);

        if (exData.candles.length > 0) {
          const candles = exData.candles;
          const lastCandle = candles[candles.length - 1];
          const livePrice = sqSpot?.price ?? lastCandle.close;

          if (sqSpot) {
            const nowSec = Math.floor(Date.now() / 1000);
            const { bucketTime } = getCandleBucketBounds(nowSec, interval);
            if (bucketTime > lastCandle.time) {
              candles.push({
                time: bucketTime,
                open: lastCandle.close,
                high: Math.max(lastCandle.close, sqSpot.price),
                low: Math.min(lastCandle.close, sqSpot.price),
                close: sqSpot.price,
                volume: 1,
              });
            } else {
              lastCandle.close = sqSpot.price;
              lastCandle.high = Math.max(lastCandle.high, sqSpot.price);
              lastCandle.low = Math.min(lastCandle.low, sqSpot.price);
            }
          }

          const prevClose = exData.previousClose || livePrice;
          const change = livePrice - prevClose;
          const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

          res.json({
            symbol: resolved.yahooSymbol,
            displaySymbol: resolved.displaySymbol,
            name: resolved.name,
            assetClass: resolved.assetClass,
            exchange: resolved.exchange,
            currency: 'USD',
            price: livePrice,
            previousClose: prevClose,
            change,
            changePercent,
            high24h: Math.max(exData.high24h, livePrice),
            low24h: Math.min(exData.low24h, livePrice),
            volume: exData.volume24h,
            interval,
            hasMoreHistory: true,
            updatedAt: new Date().toISOString(),
            candles,
          });
          return;
        }
      }

      const [{ meta, candles }, coinbaseSpot] = await Promise.all([
        fetchYahooChart(resolved.yahooSymbol, interval),
        resolved.coinbasePair ? fetchCoinbaseSpot(resolved.coinbasePair) : Promise.resolve(null),
      ]);

      const lastCandle = candles[candles.length - 1];
      const livePrice =
        coinbaseSpot ??
        meta.regularMarketPrice ??
        (lastCandle ? lastCandle.close : 0);

      // Update latest candle close/high/low with fresher Coinbase spot tick if applicable
      if (coinbaseSpot && lastCandle) {
        lastCandle.close = coinbaseSpot;
        lastCandle.high = Math.max(lastCandle.high, coinbaseSpot);
        lastCandle.low = Math.min(lastCandle.low, coinbaseSpot);
      }

      const prevClose =
        meta.previousClose ??
        meta.chartPreviousClose ??
        (candles[0] ? candles[0].open : livePrice);
      const change = livePrice - prevClose;
      const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

      const hasMoreHistory =
        Boolean(resolved.coinbasePair && interval !== '1D' && interval !== '1W') ||
        interval === '1m';

      res.json({
        symbol: resolved.yahooSymbol,
        displaySymbol: resolved.displaySymbol,
        name:
          resolved.name !== resolved.yahooSymbol
            ? resolved.name
            : meta.shortName || meta.longName || resolved.displaySymbol,
        assetClass: resolved.assetClass,
        exchange: meta.exchangeName || resolved.exchange,
        currency: meta.currency || 'USD',
        price: livePrice,
        previousClose: prevClose,
        change,
        changePercent,
        high24h: meta.regularMarketDayHigh ?? (lastCandle ? lastCandle.high : livePrice),
        low24h: meta.regularMarketDayLow ?? (lastCandle ? lastCandle.low : livePrice),
        volume: meta.regularMarketVolume ?? (lastCandle ? lastCandle.volume : 0),
        interval,
        hasMoreHistory,
        updatedAt: new Date().toISOString(),
        candles,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch market chart';
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/market/history', async (req, res) => {
    try {
      const rawSymbol = String(req.query.symbol ?? 'BTC-USD');
      const interval = String(req.query.interval ?? '1h');
      const before = Number(req.query.before);
      if (!Number.isFinite(before) || before <= 0) {
        res.status(400).json({ error: 'Valid "before" unix timestamp is required' });
        return;
      }

      const resolved = resolveSymbol(rawSymbol);

      if (resolved.exnessSymbol) {
        const result = await getExnessHistoryBefore(resolved.exnessSymbol, interval, before);
        res.json({
          symbol: resolved.yahooSymbol,
          interval,
          candles: result.candles,
          hasMore: result.hasMore,
          source: 'Exness Tick Archive',
        });
        return;
      }

      if (resolved.coinbasePair && interval !== '1D' && interval !== '1W') {
        const result = await fetchCoinbaseHistoryBefore(resolved.coinbasePair, interval, before);
        res.json({
          symbol: resolved.yahooSymbol,
          interval,
          candles: result.candles,
          hasMore: result.hasMore,
          source: 'Coinbase Exchange',
        });
        return;
      }

      if (interval === '1m') {
        const nowSec = Math.floor(Date.now() / 1000);
        const minAllowed = nowSec - 29 * 86400;
        if (before <= minAllowed + 60) {
          res.json({ symbol: resolved.yahooSymbol, interval, candles: [], hasMore: false });
          return;
        }
        const startSec = Math.max(minAllowed, before - 7 * 86400);
        const raw = await fetchYahoo1mWindow(resolved.yahooSymbol, startSec, before);
        const candles = raw
          .filter((c) => c.time < before)
          .sort((a, b) => a.time - b.time);
        res.json({
          symbol: resolved.yahooSymbol,
          interval,
          candles,
          hasMore: startSec > minAllowed && candles.length > 0,
          source: 'Yahoo Finance',
        });
        return;
      }

      res.json({
        symbol: resolved.yahooSymbol,
        interval,
        candles: [],
        hasMore: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch earlier history';
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/market/stream', (req, res) => {
    const rawSymbol = String(req.query.symbol ?? 'XAUUSD');
    const interval = String(req.query.interval ?? '15m');
    const resolved = resolveSymbol(rawSymbol);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    let inFlight = false;
    let lastPrice: number | null = null;

    const pushTick = async () => {
      if (closed || inFlight) return;
      inFlight = true;
      try {
        const tickData = await fetchLiveTickData(resolved);
        if (closed || !tickData) return;

        const nowSec = Math.floor(Date.now() / 1000);
        const { bucketTime, nextCloseTime } = getCandleBucketBounds(nowSec, interval);

        let tickDirection: 'up' | 'down' | 'flat' = 'flat';
        if (lastPrice !== null) {
          if (tickData.price > lastPrice) tickDirection = 'up';
          else if (tickData.price < lastPrice) tickDirection = 'down';
        }
        lastPrice = tickData.price;

        const payload = {
          symbol: resolved.yahooSymbol,
          price: tickData.price,
          bid: tickData.bid,
          ask: tickData.ask,
          volume: tickData.volume,
          serverTime: nowSec,
          marketTime: tickData.marketTime,
          bucketTime,
          nextCloseTime,
          tickDirection,
          source: tickData.source,
        };

        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch {
        // Ignore transient upstream tick fetch errors
      } finally {
        inFlight = false;
      }
    };

    const pollMs = resolved.assetClass === 'crypto' ? 1000 : 1500;
    void pushTick();

    const tickTimer = setInterval(() => {
      void pushTick();
    }, pollMs);

    const keepAliveTimer = setInterval(() => {
      if (!closed) {
        res.write(': keepalive\n\n');
      }
    }, 15000);

    req.on('close', () => {
      closed = true;
      clearInterval(tickTimer);
      clearInterval(keepAliveTimer);
    });
  });

  app.get('/api/market/quotes', async (req, res) => {
    const rawList = String(req.query.symbols ?? 'XAUUSD,BTCUSD,EURUSD,ETHUSD,USDINR,USOIL');
    const symbols = rawList
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const cacheKey = symbols.join(',');
    const cached = quoteCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.data);
      return;
    }

    const results = await Promise.all(
      symbols.map(async (rawSym) => {
        const resolved = resolveSymbol(rawSym);
        try {
          const exSummary = resolved.exnessSymbol
            ? getCachedExnessQuoteSummary(resolved.exnessSymbol)
            : null;
          const sqSpot = resolved.swissquotePair
            ? await fetchSwissquoteSpot(resolved.swissquotePair)
            : null;

          if (exSummary && (sqSpot || resolved.exnessSymbol)) {
            const latestExnessClose = exSummary.sparkline[exSummary.sparkline.length - 1] ?? 0;
            const price = sqSpot?.price ?? latestExnessClose;
            if (price > 0) {
              const prevClose = exSummary.previousClose || price;
              const change = price - prevClose;
              const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

              return {
                querySymbol: rawSym,
                symbol: resolved.yahooSymbol,
                displaySymbol: resolved.displaySymbol,
                name: resolved.name,
                assetClass: resolved.assetClass,
                exchange: resolved.exchange,
                currency: 'USD',
                price,
                change,
                changePercent,
                sparkline: exSummary.sparkline,
              };
            }
          }

          const [{ meta, candles }, coinbaseSpot] = await Promise.all([
            fetchYahooChart(resolved.yahooSymbol, '15m', '5d'),
            resolved.coinbasePair ? fetchCoinbaseSpot(resolved.coinbasePair) : Promise.resolve(null),
          ]);
          const last = candles[candles.length - 1];
          const price =
            sqSpot?.price ?? coinbaseSpot ?? meta.regularMarketPrice ?? last?.close ?? 0;
          const rawPrevClose =
            meta.previousClose ?? meta.chartPreviousClose ?? candles[0]?.open ?? price;
          const rawRefPrice = meta.regularMarketPrice ?? last?.close ?? rawPrevClose;

          // If using live Swissquote spot before Exness cache warms, preserve intraday % change without Futures basis skew
          let prevClose = rawPrevClose;
          if (sqSpot && !exSummary && rawPrevClose > 0) {
            const pctRatio = (rawRefPrice - rawPrevClose) / rawPrevClose;
            if (1 + pctRatio > 0) {
              prevClose = price / (1 + pctRatio);
            }
          }

          const change = price - prevClose;
          const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

          return {
            querySymbol: rawSym,
            symbol: resolved.yahooSymbol,
            displaySymbol: resolved.displaySymbol,
            name:
              resolved.name !== resolved.yahooSymbol
                ? resolved.name
                : meta.shortName || resolved.displaySymbol,
            assetClass: resolved.assetClass,
            exchange: resolved.exnessSymbol ? resolved.exchange : meta.exchangeName || resolved.exchange,
            currency: meta.currency || 'USD',
            price,
            change,
            changePercent,
            sparkline: candles.slice(-24).map((c) => c.close),
          };
        } catch {
          return null;
        }
      })
    );

    const quotes = results.filter((q): q is NonNullable<typeof q> => q !== null);
    const payload = { quotes, updatedAt: new Date().toISOString() };
    quoteCache.set(cacheKey, { expiresAt: Date.now() + 4000, data: payload });
    res.json(payload);
  });

  app.get('/api/market/search', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const qUpper = q.toUpperCase();

    // Match curated aliases first (XAUUSD, EURUSD, BTC, Gold, Silver, WTI, etc.)
    const aliasMatches: Array<{
      symbol: string;
      displaySymbol: string;
      name: string;
      assetClass: string;
      exchange: string;
    }> = [];
    const seen = new Set<string>();

    for (const [key, entry] of Object.entries(SYMBOL_ALIASES)) {
      if (
        !q ||
        key.includes(qUpper) ||
        entry.displaySymbol.toUpperCase().includes(qUpper) ||
        entry.name.toUpperCase().includes(qUpper)
      ) {
        if (!seen.has(entry.yahooSymbol)) {
          seen.add(entry.yahooSymbol);
          aliasMatches.push({
            symbol: entry.yahooSymbol,
            displaySymbol: entry.displaySymbol,
            name: entry.name,
            assetClass: entry.assetClass,
            exchange: entry.exchange,
          });
        }
      }
    }

    if (!q) {
      res.json({ results: aliasMatches.slice(0, 12) });
      return;
    }

    try {
      const yahooUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
        q
      )}&quotesCount=10&newsCount=0`;
      const response = await fetch(yahooUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
        },
        signal: AbortSignal.timeout(5000),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          quotes?: Array<{
            symbol?: string;
            shortname?: string;
            longname?: string;
            quoteType?: string;
            exchDisp?: string;
          }>;
        };

        for (const item of data.quotes ?? []) {
          if (!item.symbol || seen.has(item.symbol)) continue;
          seen.add(item.symbol);
          const qt = (item.quoteType ?? '').toLowerCase();
          const assetClass =
            qt === 'cryptocurrency'
              ? 'crypto'
              : qt === 'currency'
              ? 'forex'
              : qt === 'future'
              ? 'commodity'
              : qt === 'index'
              ? 'index'
              : 'stock';

          aliasMatches.push({
            symbol: item.symbol,
            displaySymbol: item.symbol,
            name: item.shortname || item.longname || item.symbol,
            assetClass,
            exchange: item.exchDisp || 'Market',
          });
        }
      }
    } catch {
      // Fallback gracefully to local alias matches
    }

    res.json({ results: aliasMatches.slice(0, 14) });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Ledgerline Market Terminal listening on http://0.0.0.0:${port}`);
    warmExnessCacheInBackground(['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'XAGUSD', 'USOIL']);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
