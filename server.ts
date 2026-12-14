import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  aggregateExnessCandles,
  fetchSwissquoteSpot,
  getCachedExnessQuoteSummary,
  getExnessHistoryAroundDate,
  getExnessHistoryBefore,
  getExnessInitial1m,
  warmExnessCacheInBackground,
  warmExnessYearInBackground,
} from './server/exness.ts';
import { isMarketClosedBySchedule, isMarketTimeStale } from './src/utils/marketHours.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface OhlcvCandle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVol?: number;
  sellVol?: number;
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
    const mondayOffset = 345600;
    const weekSec = 604800;
    const bucketTime = Math.floor((nowSec - mondayOffset) / weekSec) * weekSec + mondayOffset;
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
): Promise<{ price: number; marketTime?: number; marketState?: string; volume?: number } | null> {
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
            marketState?: string;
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
      marketState: typeof meta.marketState === 'string' ? meta.marketState : undefined,
      volume: typeof meta.regularMarketVolume === 'number' ? meta.regularMarketVolume : undefined,
    };
  } catch {
    return null;
  }
}

const LIVE_CACHE_DIR = '/tmp/ledgerline_exness_cache';
const SWISSQUOTE_PAIRS_BY_EXNESS: Record<string, string> = {
  XAUUSD: 'XAU/USD',
  XAGUSD: 'XAG/USD',
  EURUSD: 'EUR/USD',
  GBPUSD: 'GBP/USD',
  USDJPY: 'USD/JPY',
};

const spotSnapshotCache = new Map<
  string,
  { price: number; bid: number; ask: number; marketTime?: number; fetchedAt: number }
>();
const spotInflight = new Map<
  string,
  Promise<{ price: number; bid: number; ask: number; marketTime?: number } | null>
>();
const live1mBarsByExness = new Map<string, Map<number, OhlcvCandle>>();
const live1mLastFlush = new Map<string, number>();

function ensureLiveCacheDir() {
  if (!fs.existsSync(LIVE_CACHE_DIR)) {
    fs.mkdirSync(LIVE_CACHE_DIR, { recursive: true });
  }
}

function getLive1mMap(exnessSymbol: string): Map<number, OhlcvCandle> {
  let map = live1mBarsByExness.get(exnessSymbol);
  if (!map) {
    map = new Map<number, OhlcvCandle>();
    try {
      const diskPath = path.join(LIVE_CACHE_DIR, `${exnessSymbol}_live1m.json`);
      if (fs.existsSync(diskPath)) {
        const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8')) as OhlcvCandle[];
        const cutoff = Math.floor(Date.now() / 1000) - 6 * 3600;
        for (const c of parsed) {
          if (
            c &&
            typeof c.time === 'number' &&
            c.time >= cutoff &&
            !isMarketClosedBySchedule('forex', c.time * 1000)
          ) {
            map.set(c.time, c);
          }
        }
      }
    } catch {
      // Ignore corrupt disk cache
    }
    live1mBarsByExness.set(exnessSymbol, map);
  }
  return map;
}

const lastLiveSpotPrice = new Map<string, { price: number; side: 'buy' | 'sell' }>();

function recordLiveSpotTick(exnessSymbol: string, price: number, nowSec: number) {
  if (!Number.isFinite(price) || price <= 0) return;
  const prevState = lastLiveSpotPrice.get(exnessSymbol);
  let side: 'buy' | 'sell' = prevState?.side ?? 'buy';
  if (prevState) {
    if (price > prevState.price) side = 'buy';
    else if (price < prevState.price) side = 'sell';
  }
  lastLiveSpotPrice.set(exnessSymbol, { price, side });
  const isBuy = side === 'buy';

  const map = getLive1mMap(exnessSymbol);
  const minuteBucket = Math.floor(nowSec / 60) * 60;
  const existing = map.get(minuteBucket);
  if (!existing) {
    map.set(minuteBucket, {
      time: minuteBucket,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 1,
      buyVol: isBuy ? 1 : 0,
      sellVol: isBuy ? 0 : 1,
    });
    const cutoff = minuteBucket - 6 * 3600;
    for (const t of map.keys()) {
      if (t < cutoff) map.delete(t);
    }
  } else {
    if (price > existing.high) existing.high = price;
    if (price < existing.low) existing.low = price;
    existing.close = price;
    existing.volume += 1;
    if (isBuy) existing.buyVol = (existing.buyVol ?? 0) + 1;
    else existing.sellVol = (existing.sellVol ?? 0) + 1;
  }

  const lastFlush = live1mLastFlush.get(exnessSymbol) ?? 0;
  if (Date.now() - lastFlush > 15_000) {
    live1mLastFlush.set(exnessSymbol, Date.now());
    try {
      ensureLiveCacheDir();
      const arr = Array.from(map.values()).sort((a, b) => a.time - b.time);
      fs.writeFileSync(
        path.join(LIVE_CACHE_DIR, `${exnessSymbol}_live1m.json`),
        JSON.stringify(arr)
      );
    } catch {
      // Ignore disk write failure
    }
  }
}

async function getSwissquoteSpotCached(
  pair: string,
  exnessSymbol?: string
): Promise<{ price: number; bid: number; ask: number; marketTime?: number } | null> {
  const closedBySchedule = isMarketClosedBySchedule('forex');
  const ttlMs = closedBySchedule ? 15 * 60_000 : 1200;
  const cached = spotSnapshotCache.get(pair);
  if (cached && Date.now() - cached.fetchedAt < ttlMs) {
    return {
      price: cached.price,
      bid: cached.bid,
      ask: cached.ask,
      marketTime: cached.marketTime,
    };
  }

  const inflight = spotInflight.get(pair);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const sq = await fetchSwissquoteSpot(pair);
      if (sq) {
        spotSnapshotCache.set(pair, { ...sq, fetchedAt: Date.now() });
        const sym =
          exnessSymbol ??
          Object.entries(SWISSQUOTE_PAIRS_BY_EXNESS).find(([, p]) => p === pair)?.[0];
        const isQuoteFresh =
          !closedBySchedule &&
          (!sq.marketTime || !isMarketTimeStale('forex', sq.marketTime));
        if (sym && isQuoteFresh) {
          recordLiveSpotTick(sym, sq.price, Math.floor(Date.now() / 1000));
        }
      }
      return sq;
    } finally {
      spotInflight.delete(pair);
    }
  })();

  spotInflight.set(pair, task);
  return task;
}

const bridge1mCache = new Map<string, { expiresAt: number; candles: OhlcvCandle[] }>();

async function fetchYahoo1mCached(
  yahooSymbol: string,
  startSec: number,
  endSec: number
): Promise<OhlcvCandle[]> {
  const key = `y_${yahooSymbol}`;
  const cached = bridge1mCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.candles;
  }
  const candles = await fetchYahoo1mWindow(yahooSymbol, startSec, endSec);
  bridge1mCache.set(key, { expiresAt: Date.now() + 15_000, candles });
  return candles;
}

async function fetchBinancePaxg1mCached(): Promise<OhlcvCandle[]> {
  const key = 'b_PAXGUSDT';
  const cached = bridge1mCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.candles;
  }
  try {
    const res = await fetch(
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=1m&limit=240',
      {
        headers: { 'User-Agent': 'Ledgerline/1.0' },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return cached?.candles ?? [];
    const rows = (await res.json()) as Array<
      [number, string, string, string, string, string, number, string, number, string]
    >;
    if (!Array.isArray(rows)) return cached?.candles ?? [];
    const candles: OhlcvCandle[] = rows
      .map((r) => {
        const totalVol = Math.max(1, Math.round(Number(r[5]) * 100));
        const rawTakerBuy = Number(r[9]);
        const buyVol = Number.isFinite(rawTakerBuy)
          ? Math.max(0, Math.min(totalVol, Math.round(rawTakerBuy * 100)))
          : Math.round(totalVol * 0.5);
        return {
          time: Math.floor(Number(r[0]) / 1000 / 60) * 60,
          open: Number(r[1]),
          high: Number(r[2]),
          low: Number(r[3]),
          close: Number(r[4]),
          volume: totalVol,
          buyVol,
          sellVol: Math.max(0, totalVol - buyVol),
        };
      })
      .filter(
        (c) =>
          Number.isFinite(c.time) &&
          Number.isFinite(c.open) &&
          Number.isFinite(c.high) &&
          Number.isFinite(c.low) &&
          Number.isFinite(c.close)
      );
    bridge1mCache.set(key, { expiresAt: Date.now() + 10_000, candles });
    return candles;
  } catch {
    return cached?.candles ?? [];
  }
}

async function buildSeamlessExnessCandles(
  resolved: AliasEntry,
  intervalKey: string,
  sqSpot: { price: number; bid: number; ask: number } | null
): Promise<{
  candles: OhlcvCandle[];
  previousClose: number;
  high24h: number;
  low24h: number;
  volume24h: number;
}> {
  const exSym = resolved.exnessSymbol!;
  const base = await getExnessInitial1m(exSym, intervalKey);
  const ex1m = base.candles1m;
  if (ex1m.length === 0) {
    return {
      candles: [],
      previousClose: base.previousClose,
      high24h: base.high24h,
      low24h: base.low24h,
      volume24h: base.volume24h,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const nowMin = Math.floor(nowSec / 60) * 60;
  const lastEx = ex1m[ex1m.length - 1];
  const mergedMap = new Map<number, OhlcvCandle>();
  for (const c of ex1m) mergedMap.set(c.time, { ...c });

  // Only bridge intraday live archive lag (<= 4 hours), never weekend market close gaps
  const gapSec = nowMin - lastEx.time;
  if (gapSec > 60 && gapSec <= 4 * 3600) {
    const liveMap = getLive1mMap(exSym);
    // Keep genuinely complete 1m live Spot bars (plus current active minute)
    const liveBars = Array.from(liveMap.values())
      .filter(
        (c) =>
          c.time > lastEx.time &&
          c.time <= nowMin &&
          (c.volume >= 5 || c.time === nowMin)
      )
      .sort((a, b) => a.time - b.time);

    const earliestLiveTime = liveBars[0]?.time ?? nowMin + 60;
    const needExternalBridgeEnd = Math.min(nowMin, earliestLiveTime - 60);

    if (needExternalBridgeEnd > lastEx.time) {
      // For Gold (XAUUSD), liquid Binance PAXGUSDT tracks Spot Gold 1:1 with 0s lag across the entire gap
      const binanceGold = exSym === 'XAUUSD' ? await fetchBinancePaxg1mCached() : [];
      const primaryBridge =
        exSym === 'XAUUSD' && binanceGold.length > 0
          ? binanceGold
          : await fetchYahoo1mCached(resolved.yahooSymbol, lastEx.time - 300, nowSec + 60);

      const gapBars = primaryBridge.filter(
        (c) => c.time > lastEx.time && c.time <= needExternalBridgeEnd
      );

      if (gapBars.length > 0) {
        const isDirectSpot =
          primaryBridge !== binanceGold &&
          (resolved.assetClass === 'forex' || exSym === 'USOIL');

        let startBasis = 0;
        let endBasis = 0;
        const firstG = gapBars[0];
        const lastG = gapBars[gapBars.length - 1];

        if (!isDirectSpot) {
          // Median spread across overlapping Exness + bridge minutes avoids single-tick basis skew
          const diffs: number[] = [];
          for (let offset = 0; offset <= 120; offset += 60) {
            const exSample = mergedMap.get(lastEx.time - offset);
            const brSample = primaryBridge.find((c) => c.time === lastEx.time - offset);
            if (exSample && brSample) {
              diffs.push(exSample.close - brSample.close);
            }
          }
          if (diffs.length > 0) {
            diffs.sort((a, b) => a - b);
            startBasis = diffs[Math.floor(diffs.length / 2)];
          } else {
            const refAtEx =
              primaryBridge.find((c) => c.time === lastEx.time) ??
              primaryBridge.filter((c) => c.time <= lastEx.time).pop() ??
              firstG;
            startBasis = lastEx.close - refAtEx.close;
          }

          // Compute right-hand endBasis strictly at matched (or immediately adjacent) timestamps
          const firstCompleteLive = liveBars[0];
          const brAtLiveStart = firstCompleteLive
            ? primaryBridge.find((c) => c.time === firstCompleteLive.time)
            : undefined;

          if (firstCompleteLive && brAtLiveStart) {
            endBasis = firstCompleteLive.open - brAtLiveStart.open;
          } else if (firstCompleteLive && lastG.time === firstCompleteLive.time - 60) {
            endBasis = firstCompleteLive.open - lastG.close;
          } else if (sqSpot && lastG.time === nowMin) {
            endBasis = sqSpot.price - lastG.close;
          } else {
            endBasis = startBasis;
          }
        }

        const span = Math.max(1, lastG.time - firstG.time);
        for (const bc of gapBars) {
          const frac = (bc.time - firstG.time) / span;
          const basis = startBasis + (endBasis - startBasis) * frac;
          mergedMap.set(bc.time, {
            time: bc.time,
            open: bc.open + basis,
            high: bc.high + basis,
            low: bc.low + basis,
            close: bc.close + basis,
            volume: bc.volume || 1,
            buyVol: bc.buyVol,
            sellVol: bc.sellVol,
          });
        }
      }
    }

    // Apply genuine real-time recorded Swissquote Spot 1m bars on top
    for (const lb of liveBars) {
      mergedMap.set(lb.time, { ...lb });
    }

    // Ensure current minute exists with live Swissquote spot quote and zero minute gaps
    if (sqSpot) {
      // Fill any unrecorded 1-minute holes between Exness tail / bridge / live Spot up to nowMin
      if (nowMin - lastEx.time <= 4 * 3600) {
        let rollingClose = lastEx.close;
        for (let t = lastEx.time + 60; t < nowMin; t += 60) {
          const existingBar = mergedMap.get(t);
          if (existingBar) {
            rollingClose = existingBar.close;
          } else if (nowMin - t <= 5400) {
            mergedMap.set(t, {
              time: t,
              open: rollingClose,
              high: rollingClose,
              low: rollingClose,
              close: rollingClose,
              volume: 0,
            });
          }
        }
      }

      const curMinBar = mergedMap.get(nowMin);
      const prevBar = mergedMap.get(nowMin - 60);
      const prevSortedClose =
        prevBar?.close ??
        Array.from(mergedMap.values())
          .filter((c) => c.time < nowMin)
          .sort((a, b) => a.time - b.time)
          .pop()?.close ??
        sqSpot.price;
      const prevClose = prevSortedClose;

      if (!curMinBar) {
        mergedMap.set(nowMin, {
          time: nowMin,
          open: prevClose,
          high: Math.max(prevClose, sqSpot.price),
          low: Math.min(prevClose, sqSpot.price),
          close: sqSpot.price,
          volume: 1,
        });
      } else {
        curMinBar.close = sqSpot.price;
        curMinBar.high = Math.max(curMinBar.high, sqSpot.price);
        curMinBar.low = Math.min(curMinBar.low, sqSpot.price);
      }
    }
  } else if (sqSpot && gapSec <= 60) {
    const cur = mergedMap.get(nowMin);
    if (cur) {
      cur.close = sqSpot.price;
      cur.high = Math.max(cur.high, sqSpot.price);
      cur.low = Math.min(cur.low, sqSpot.price);
    } else {
      mergedMap.set(nowMin, {
        time: nowMin,
        open: lastEx.close,
        high: Math.max(lastEx.close, sqSpot.price),
        low: Math.min(lastEx.close, sqSpot.price),
        close: sqSpot.price,
        volume: 1,
      });
    }
  }

  const merged1m = Array.from(mergedMap.values()).sort((a, b) => a.time - b.time);
  const aggregated = aggregateExnessCandles(merged1m, intervalKey);
  const candles = aggregated.length > 1500 ? aggregated.slice(-1500) : aggregated;

  return {
    candles,
    previousClose: base.previousClose,
    high24h: base.high24h,
    low24h: base.low24h,
    volume24h: base.volume24h,
  };
}

async function fetchLiveTickData(resolved: AliasEntry): Promise<{
  price: number;
  bid?: number;
  ask?: number;
  volume?: number;
  marketTime?: number;
  marketOpen: boolean;
  source: string;
} | null> {
  const schedClosed = isMarketClosedBySchedule(resolved.assetClass);

  if (resolved.swissquotePair) {
    const sq = await getSwissquoteSpotCached(resolved.swissquotePair, resolved.exnessSymbol);
    if (sq) {
      const marketOpen =
        !schedClosed && !isMarketTimeStale(resolved.assetClass, sq.marketTime);
      return {
        price: sq.price,
        bid: sq.bid,
        ask: sq.ask,
        marketTime: sq.marketTime,
        marketOpen,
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
        marketOpen: true,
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
        marketOpen: true,
        source: 'Coinbase Live',
      };
    }
  }

  const yahoo = await fetchYahooLiveTick(resolved.yahooSymbol);
  if (yahoo) {
    const marketOpen =
      !schedClosed &&
      yahoo.marketState !== 'CLOSED' &&
      !isMarketTimeStale(resolved.assetClass, yahoo.marketTime);
    return {
      price: yahoo.price,
      volume: yahoo.volume,
      marketTime: yahoo.marketTime,
      marketOpen,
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
    '1m': { gran: 60, pages: 8 },
    '5m': { gran: 300, pages: 10 },
    '15m': { gran: 900, pages: 10 },
    '1h': { gran: 3600, pages: 8 },
    '4h': { gran: 3600, pages: 8, aggregateHours: 4 },
  };
  const cfg = granularityMap[intervalKey];
  if (!cfg) return { candles: [], hasMore: false };

  const pageSpan = 300 * cfg.gran;
  const pageIndices = Array.from({ length: cfg.pages }, (_, i) => i);
  const rawPages: OhlcvCandle[][] = [];
  let sawTransientError = false;

  const fetchOnePage = async (idx: number): Promise<OhlcvCandle[]> => {
    const endSec = beforeSec - idx * pageSpan;
    const startSec = endSec - pageSpan;
    if (endSec <= 0) return [];
    const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(
      pair
    )}/candles?granularity=${cfg.gran}&start=${encodeURIComponent(
      new Date(startSec * 1000).toISOString()
    )}&end=${encodeURIComponent(new Date(endSec * 1000).toISOString())}`;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Ledgerline/1.0' },
          signal: AbortSignal.timeout(6500),
        });
        if (res.status === 429 || res.status >= 500) {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 380 + idx * 40));
            continue;
          }
          sawTransientError = true;
          return [];
        }
        if (!res.ok) return [];
        const rows = (await res.json()) as Array<[number, number, number, number, number, number]>;
        if (!Array.isArray(rows)) return [];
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
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        sawTransientError = true;
        return [];
      }
    }
    return [];
  };

  for (let i = 0; i < pageIndices.length; i += 4) {
    const chunk = pageIndices.slice(i, i + 4);
    const results = await Promise.all(chunk.map(fetchOnePage));
    for (const r of results) rawPages.push(r);
  }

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
  const hasMore =
    (sorted.length > 0 && sorted[0].time > tenYearsAgo) ||
    (sorted.length === 0 && sawTransientError);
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
    const bucketMap = new Map<number, OhlcvCandle>();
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
        const minT = Math.floor(t / 60) * 60;
        const vol = typeof v === 'number' && Number.isFinite(v) ? v : 0;
        const prev = bucketMap.get(minT);
        // Ignore off-minute zero-volume regularMarketTime snapshot duplicates if we already have the minute candle
        if (prev && t % 60 !== 0 && vol === 0) {
          continue;
        }
        if (!prev) {
          bucketMap.set(minT, {
            time: minT,
            open: o,
            high: h,
            low: l,
            close: c,
            volume: vol,
          });
        } else {
          prev.high = Math.max(prev.high, h);
          prev.low = Math.min(prev.low, l);
          prev.close = c;
          if (t === minT) {
            prev.volume += vol;
          } else if (vol > prev.volume) {
            prev.volume = vol;
          }
        }
      }
    }
    return Array.from(bucketMap.values()).sort((a, b) => a.time - b.time);
  } catch {
    return [];
  }
}

async function fetchYahooChart(
  yahooSymbol: string,
  intervalKey: string,
  rangeOverride?: string,
  assetClass?: AliasEntry['assetClass'],
  period1Override?: number,
  period2Override?: number
) {
  const cfg = INTERVAL_CONFIG[intervalKey] ?? INTERVAL_CONFIG['15m'];
  const nowSec = Math.floor(Date.now() / 1000);
  const queryWindow =
    typeof period1Override === 'number' && typeof period2Override === 'number'
      ? `period1=${Math.floor(period1Override)}&period2=${Math.floor(period2Override)}`
      : rangeOverride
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
          marketState?: string;
          regularMarketPrice?: number;
          regularMarketTime?: number;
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

  const resolvedClass = assetClass ?? resolveSymbol(yahooSymbol).assetClass;
  const isSessionEquity = resolvedClass === 'stock' || resolvedClass === 'index';

  const timestamps = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0] ?? {};
  const opens = quote.open ?? [];
  const highs = quote.high ?? [];
  const lows = quote.low ?? [];
  const closes = quote.close ?? [];
  const volumes = quote.volume ?? [];

  const bucketMap = new Map<number, OhlcvCandle>();
  const rawCandles: OhlcvCandle[] = [];
  let lastRawTime = -1;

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

    if (t <= lastRawTime) continue;
    lastRawTime = t;

    const vol = typeof v === 'number' && Number.isFinite(v) ? v : 0;

    if (intervalKey === '1m' || intervalKey === '5m' || intervalKey === '15m') {
      const step = INTERVAL_SECONDS[intervalKey] ?? 900;
      const bucketTime = Math.floor(t / step) * step;
      const existing = bucketMap.get(bucketTime);
      if (!existing) {
        bucketMap.set(bucketTime, {
          time: bucketTime,
          open: o,
          high: h,
          low: l,
          close: c,
          volume: vol,
        });
      } else {
        existing.high = Math.max(existing.high, h);
        existing.low = Math.min(existing.low, l);
        existing.close = c;
        if (t === bucketTime) {
          existing.volume += vol;
        } else if (vol > existing.volume) {
          existing.volume = vol;
        }
      }
      continue;
    }

    if (intervalKey === '1h' || cfg.aggregateHours) {
      if (!isSessionEquity) {
        const bucketTime = Math.floor(t / 3600) * 3600;
        const existing = bucketMap.get(bucketTime);
        if (!existing) {
          bucketMap.set(bucketTime, {
            time: bucketTime,
            open: o,
            high: h,
            low: l,
            close: c,
            volume: vol,
          });
        } else {
          existing.high = Math.max(existing.high, h);
          existing.low = Math.min(existing.low, l);
          existing.close = c;
          if (t === bucketTime) {
            existing.volume += vol;
          } else if (vol > existing.volume) {
            existing.volume = vol;
          }
        }
      } else {
        // Session equities/indices (e.g. NYSE :30, NSE :15) — preserve session-aligned hourly opens,
        // while merging Yahoo's off-grid live regularMarketTime snapshot into the active trading hour.
        const prevBar = rawCandles[rawCandles.length - 1];
        if (
          prevBar &&
          t - prevBar.time < 3600 &&
          (t % 300 !== 0 || vol === 0)
        ) {
          prevBar.high = Math.max(prevBar.high, h);
          prevBar.low = Math.min(prevBar.low, l);
          prevBar.close = c;
          if (vol > prevBar.volume) {
            prevBar.volume = vol;
          }
        } else {
          let canonicalTime = t;
          if (t % 300 !== 0) {
            const sessionOffset = prevBar ? prevBar.time % 3600 : 0;
            const shifted = Math.floor((t - sessionOffset) / 3600) * 3600 + sessionOffset;
            canonicalTime = prevBar && shifted > prevBar.time ? shifted : Math.floor(t / 900) * 900;
          }
          if (prevBar && canonicalTime === prevBar.time) {
            prevBar.high = Math.max(prevBar.high, h);
            prevBar.low = Math.min(prevBar.low, l);
            prevBar.close = c;
            if (vol > prevBar.volume) prevBar.volume = vol;
          } else {
            rawCandles.push({
              time: canonicalTime,
              open: o,
              high: h,
              low: l,
              close: c,
              volume: vol,
            });
          }
        }
      }
      continue;
    }

    if (intervalKey === '1D') {
      const dayKey = Math.floor(t / 86400) * 86400;
      const existing = bucketMap.get(dayKey);
      if (!existing) {
        const canonicalTime = !isSessionEquity
          ? t % 86400 === 0
            ? t
            : dayKey
          : t % 300 === 0
          ? t
          : Math.floor(t / 60) * 60;
        bucketMap.set(dayKey, {
          time: canonicalTime,
          open: o,
          high: h,
          low: l,
          close: c,
          volume: vol,
        });
      } else {
        existing.high = Math.max(existing.high, h);
        existing.low = Math.min(existing.low, l);
        existing.close = c;
        if (vol > existing.volume) {
          existing.volume = vol;
        }
      }
      continue;
    }

    if (intervalKey === '1W') {
      const weekKey = getCandleBucketBounds(t, '1W').bucketTime;
      const existing = bucketMap.get(weekKey);
      if (!existing) {
        const canonicalTime = !isSessionEquity || t % 60 !== 0 ? weekKey : t;
        bucketMap.set(weekKey, {
          time: canonicalTime,
          open: o,
          high: h,
          low: l,
          close: c,
          volume: vol,
        });
      } else {
        existing.high = Math.max(existing.high, h);
        existing.low = Math.min(existing.low, l);
        existing.close = c;
        if (t - existing.time >= 86400 && t % 86400 !== 0 && vol < existing.volume) {
          existing.volume += vol;
        } else if (vol > existing.volume) {
          existing.volume = vol;
        }
      }
      continue;
    }

    rawCandles.push({
      time: t,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: vol,
    });
  }

  const normalizedCandles =
    bucketMap.size > 0
      ? Array.from(bucketMap.values()).sort((a, b) => a.time - b.time)
      : rawCandles;

  const candles = cfg.aggregateHours
    ? aggregateCandles(normalizedCandles, cfg.aggregateHours)
    : normalizedCandles;

  return {
    meta: result.meta,
    candles,
  };
}

// Lightweight response caches for quotes
const quoteCache = new Map<string, { expiresAt: number; data: unknown }>();
const closedSymbolQuoteCache = new Map<string, { expiresAt: number; quote: Record<string, unknown> }>();

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/market/chart', async (req, res) => {
    try {
      const rawSymbol = String(req.query.symbol ?? 'XAUUSD');
      const interval = String(req.query.interval ?? '15m');
      const resolved = resolveSymbol(rawSymbol);
      const schedClosed = isMarketClosedBySchedule(resolved.assetClass);

      if (resolved.exnessSymbol) {
        warmExnessYearInBackground(resolved.exnessSymbol);
        const sqSpot = resolved.swissquotePair
          ? await getSwissquoteSpotCached(resolved.swissquotePair, resolved.exnessSymbol)
          : null;
        const exData = await buildSeamlessExnessCandles(resolved, interval, sqSpot);

        if (exData.candles.length > 0) {
          const candles = exData.candles;
          const lastCandle = candles[candles.length - 1];
          const livePrice = sqSpot?.price ?? lastCandle.close;

          const prevClose = exData.previousClose || livePrice;
          const change = livePrice - prevClose;
          const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
          const marketOpen =
            !schedClosed &&
            (!sqSpot?.marketTime || !isMarketTimeStale(resolved.assetClass, sqSpot.marketTime));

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
            marketOpen,
            updatedAt: new Date().toISOString(),
            candles,
          });
          return;
        }
      }

      const [{ meta, candles }, coinbaseSpot] = await Promise.all([
        fetchYahooChart(resolved.yahooSymbol, interval, undefined, resolved.assetClass),
        resolved.coinbasePair ? fetchCoinbaseSpot(resolved.coinbasePair) : Promise.resolve(null),
      ]);

      const nowSec = Math.floor(Date.now() / 1000);
      let lastCandle = candles[candles.length - 1];
      const livePrice =
        coinbaseSpot ??
        meta.regularMarketPrice ??
        (lastCandle ? lastCandle.close : 0);

      // Update or open the exact timeframe bucket with fresher Coinbase spot tick if applicable
      if (coinbaseSpot && lastCandle) {
        const { bucketTime } = getCandleBucketBounds(nowSec, interval);
        const effectiveBucket =
          interval === '1D'
            ? Math.floor(nowSec / 86400) === Math.floor(lastCandle.time / 86400)
              ? lastCandle.time
              : bucketTime
            : interval === '1W'
            ? getCandleBucketBounds(lastCandle.time, '1W').bucketTime === bucketTime
              ? lastCandle.time
              : bucketTime
            : bucketTime;

        if (effectiveBucket > lastCandle.time) {
          lastCandle = {
            time: effectiveBucket,
            open: lastCandle.close,
            high: Math.max(lastCandle.close, coinbaseSpot),
            low: Math.min(lastCandle.close, coinbaseSpot),
            close: coinbaseSpot,
            volume: 0,
          };
          candles.push(lastCandle);
        } else if (effectiveBucket === lastCandle.time) {
          lastCandle.close = coinbaseSpot;
          lastCandle.high = Math.max(lastCandle.high, coinbaseSpot);
          lastCandle.low = Math.min(lastCandle.low, coinbaseSpot);
        }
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
      const marketOpen =
        resolved.assetClass === 'crypto' ||
        (!schedClosed &&
          meta.marketState !== 'CLOSED' &&
          !isMarketTimeStale(resolved.assetClass, meta.regularMarketTime ?? lastCandle?.time));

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
        marketOpen,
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
        warmExnessYearInBackground(resolved.exnessSymbol);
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

  app.get('/api/market/jump-to-date', async (req, res) => {
    try {
      const rawSymbol = String(req.query.symbol ?? 'BTC-USD');
      const interval = String(req.query.interval ?? '15m');
      const rawTarget = Number(req.query.target);
      if (!Number.isFinite(rawTarget) || rawTarget <= 0) {
        res.status(400).json({ error: 'Valid "target" unix timestamp is required' });
        return;
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const target = Math.min(nowSec, Math.floor(rawTarget));
      const resolved = resolveSymbol(rawSymbol);

      if (resolved.exnessSymbol) {
        warmExnessYearInBackground(resolved.exnessSymbol);
        const result = await getExnessHistoryAroundDate(
          resolved.exnessSymbol,
          interval,
          target
        );
        res.json({
          symbol: resolved.yahooSymbol,
          interval,
          targetTime: target,
          candles: result.candles,
          hasMore: result.hasMore,
          source: 'Exness Tick Archive',
        });
        return;
      }

      if (resolved.coinbasePair && interval !== '1D' && interval !== '1W') {
        const step = INTERVAL_SECONDS[interval] ?? 900;
        const endSec = Math.min(nowSec, target + step * 350);
        const result = await fetchCoinbaseHistoryBefore(resolved.coinbasePair, interval, endSec);
        res.json({
          symbol: resolved.yahooSymbol,
          interval,
          targetTime: target,
          candles: result.candles,
          hasMore: result.hasMore,
          source: 'Coinbase Exchange',
        });
        return;
      }

      const halfSpanByInterval: Record<string, number> = {
        '1m': 3 * 86400,
        '5m': 12 * 86400,
        '15m': 14 * 86400,
        '1h': 90 * 86400,
        '4h': 120 * 86400,
        '1D': 365 * 86400,
        '1W': 3 * 365 * 86400,
      };
      const halfSpan = halfSpanByInterval[interval] ?? 30 * 86400;
      const p1 = Math.max(0, target - halfSpan);
      const p2 = Math.min(nowSec, target + halfSpan);

      if (interval === '1m') {
        const minAllowed = nowSec - 29 * 86400;
        if (p2 <= minAllowed) {
          res.json({
            symbol: resolved.yahooSymbol,
            interval,
            targetTime: target,
            candles: [],
            hasMore: false,
            source: 'Yahoo Finance',
          });
          return;
        }
        const raw = await fetchYahoo1mWindow(
          resolved.yahooSymbol,
          Math.max(minAllowed, p1),
          p2
        );
        res.json({
          symbol: resolved.yahooSymbol,
          interval,
          targetTime: target,
          candles: raw,
          hasMore: p1 > minAllowed && raw.length > 0,
          source: 'Yahoo Finance',
        });
        return;
      }

      const { candles } = await fetchYahooChart(
        resolved.yahooSymbol,
        interval,
        undefined,
        resolved.assetClass,
        p1,
        p2
      );
      res.json({
        symbol: resolved.yahooSymbol,
        interval,
        targetTime: target,
        candles,
        hasMore: false,
        source: 'Yahoo Finance',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to jump to requested date';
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
    let lastPausedCheckAt = 0;

    const sendClosedNotice = () => {
      if (closed) return;
      const nowSec = Math.floor(Date.now() / 1000);
      const { bucketTime, nextCloseTime } = getCandleBucketBounds(nowSec, interval);
      res.write(
        `data: ${JSON.stringify({
          symbol: resolved.yahooSymbol,
          serverTime: nowSec,
          marketOpen: false,
          bucketTime,
          nextCloseTime,
          tickDirection: 'flat',
          source: 'Market Closed',
        })}\n\n`
      );
    };

    const pushTick = async () => {
      if (closed || inFlight) return;
      if (isMarketClosedBySchedule(resolved.assetClass)) {
        if (lastPausedCheckAt === 0) {
          lastPausedCheckAt = Date.now();
          sendClosedNotice();
        }
        return;
      }
      if (lastPausedCheckAt > 0 && Date.now() - lastPausedCheckAt < 30_000) {
        return;
      }
      inFlight = true;
      try {
        const tickData = await fetchLiveTickData(resolved);
        if (closed || !tickData) return;

        const nowSec = Math.floor(Date.now() / 1000);
        const { bucketTime, nextCloseTime } = getCandleBucketBounds(nowSec, interval);

        if (!tickData.marketOpen) {
          lastPausedCheckAt = Date.now();
          res.write(
            `data: ${JSON.stringify({
              symbol: resolved.yahooSymbol,
              price: tickData.price,
              bid: tickData.bid,
              ask: tickData.ask,
              volume: tickData.volume,
              serverTime: nowSec,
              marketTime: tickData.marketTime,
              marketOpen: false,
              bucketTime,
              nextCloseTime,
              tickDirection: 'flat',
              source: tickData.source,
            })}\n\n`
          );
          return;
        }

        lastPausedCheckAt = 0;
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
          marketOpen: true,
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
        const symClosed = isMarketClosedBySchedule(resolved.assetClass);
        if (symClosed) {
          const cachedClosed = closedSymbolQuoteCache.get(resolved.yahooSymbol);
          if (cachedClosed && cachedClosed.expiresAt > Date.now()) {
            return { ...cachedClosed.quote, querySymbol: rawSym };
          }
        }
        try {
          const exSummary = resolved.exnessSymbol
            ? getCachedExnessQuoteSummary(resolved.exnessSymbol)
            : null;
          const sqSpot = resolved.swissquotePair
            ? await getSwissquoteSpotCached(resolved.swissquotePair, resolved.exnessSymbol)
            : null;

          if (exSummary && (sqSpot || resolved.exnessSymbol)) {
            const latestExnessClose = exSummary.sparkline[exSummary.sparkline.length - 1] ?? 0;
            const price = sqSpot?.price ?? latestExnessClose;
            if (price > 0) {
              const prevClose = exSummary.previousClose || price;
              const change = price - prevClose;
              const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

              const qObj = {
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
              if (symClosed) {
                closedSymbolQuoteCache.set(resolved.yahooSymbol, {
                  expiresAt: Date.now() + 15 * 60_000,
                  quote: qObj,
                });
              }
              return qObj;
            }
          }

          const [{ meta, candles }, coinbaseSpot] = await Promise.all([
            fetchYahooChart(resolved.yahooSymbol, '15m', '5d', resolved.assetClass),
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

          const qObj = {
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
          if (symClosed) {
            closedSymbolQuoteCache.set(resolved.yahooSymbol, {
              expiresAt: Date.now() + 15 * 60_000,
              quote: qObj,
            });
          }
          return qObj;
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

  if (process.env.NODE_ENV === 'production' || Boolean(process.env.RAILWAY_ENVIRONMENT)) {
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
    // Continuously record live Swissquote Spot 1m OHLC candles in background (only when FX/Metals market is open)
    setInterval(() => {
      if (isMarketClosedBySchedule('forex')) return;
      for (const [exSym, sqPair] of Object.entries(SWISSQUOTE_PAIRS_BY_EXNESS)) {
        void getSwissquoteSpotCached(sqPair, exSym);
      }
    }, 2000);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
