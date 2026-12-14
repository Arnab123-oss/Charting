import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import zlib from 'zlib';

export interface OhlcvCandle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVol?: number;
  sellVol?: number;
}

const CACHE_DIR = '/tmp/ledgerline_exness_cache';
const TODAY_MEMORY_TTL_MS = 120_000;
const INITIAL_CHART_MAX_BARS = 1500;

const monthMemoryCache = new Map<string, OhlcvCandle[]>();
const todayCache = new Map<string, { expiresAt: number; candles: OhlcvCandle[] }>();
const inflightMap = new Map<string, Promise<OhlcvCandle[]>>();
const todayRefreshMap = new Map<string, Promise<void>>();

function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getBucketSeconds(intervalKey: string): number {
  switch (intervalKey) {
    case '1m':
      return 60;
    case '5m':
      return 300;
    case '15m':
      return 900;
    case '1h':
      return 3600;
    case '4h':
      return 14400;
    case '1D':
      return 86400;
    case '1W':
      return 604800;
    default:
      return 900;
  }
}

export function aggregateExnessCandles(
  candles1m: OhlcvCandle[],
  intervalKey: string
): OhlcvCandle[] {
  if (intervalKey === '1m') return candles1m.map((c) => ({ ...c }));

  const step = getBucketSeconds(intervalKey);
  const isWeekly = intervalKey === '1W';
  const mondayOffset = 345600; // Align 1W to Monday 00:00 UTC (1970-01-05)

  const buckets = new Map<number, OhlcvCandle>();
  for (const c of candles1m) {
    const bucketTime = isWeekly
      ? Math.floor((c.time - mondayOffset) / step) * step + mondayOffset
      : Math.floor(c.time / step) * step;

    const cur = buckets.get(bucketTime);
    if (!cur) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
        buyVol: c.buyVol ?? 0,
        sellVol: c.sellVol ?? 0,
      });
    } else {
      if (c.high > cur.high) cur.high = c.high;
      if (c.low < cur.low) cur.low = c.low;
      cur.close = c.close;
      cur.volume += c.volume;
      if (c.buyVol !== undefined) cur.buyVol = (cur.buyVol ?? 0) + c.buyVol;
      if (c.sellVol !== undefined) cur.sellVol = (cur.sellVol ?? 0) + c.sellVol;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

async function parseExnessZipTo1mCandles(buf: Buffer): Promise<OhlcvCandle[]> {
  const sigEocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (sigEocd === -1) return [];

  const cdOffset = buf.readUInt32LE(sigEocd + 16);
  if (cdOffset + 46 > buf.length || buf.readUInt32LE(cdOffset) !== 0x02014b50) {
    return [];
  }

  const method = buf.readUInt16LE(cdOffset + 10);
  const compSize = buf.readUInt32LE(cdOffset + 20);
  const lfhOffset = buf.readUInt32LE(cdOffset + 42);
  if (lfhOffset + 30 > buf.length) return [];

  const nameLen = buf.readUInt16LE(lfhOffset + 26);
  const extraLen = buf.readUInt16LE(lfhOffset + 28);
  const dataStart = lfhOffset + 30 + nameLen + extraLen;
  const compressedSlice = buf.subarray(dataStart, dataStart + compSize);

  const candles1m = new Map<number, OhlcvCandle>();
  let leftover = '';
  let lastMinutePrefix = '';
  let lastMinuteUnix = 0;
  let prevTickBid = 0;
  let lastTickSide: 'buy' | 'sell' = 'buy';

  const processLine = (line: string) => {
    if (line.length < 36 || line[1] === 'E') return;
    // Sample: "exness","XAUUSD","2026-11-25 00:00:00.123Z",3541.123,3541.323
    const firstDigit = line.indexOf('20');
    if (firstDigit === -1) return;
    const tsEnd = line.indexOf('"', firstDigit);
    if (tsEnd === -1 || tsEnd - firstDigit < 16) return;

    const prefix = line.slice(firstDigit, firstDigit + 16); // YYYY-MM-DD HH:MM
    let minBucket = lastMinuteUnix;
    if (prefix !== lastMinutePrefix) {
      const yr = Number.parseInt(prefix.slice(0, 4), 10);
      const mo = Number.parseInt(prefix.slice(5, 7), 10);
      const dy = Number.parseInt(prefix.slice(8, 10), 10);
      const hr = Number.parseInt(prefix.slice(11, 13), 10);
      const mn = Number.parseInt(prefix.slice(14, 16), 10);
      if (
        !Number.isFinite(yr) ||
        !Number.isFinite(mo) ||
        !Number.isFinite(dy) ||
        !Number.isFinite(hr) ||
        !Number.isFinite(mn)
      ) {
        return;
      }
      minBucket = Math.floor(Date.UTC(yr, mo - 1, dy, hr, mn, 0) / 1000);
      lastMinutePrefix = prefix;
      lastMinuteUnix = minBucket;
    }

    const commaAfterTs = line.indexOf(',', tsEnd);
    if (commaAfterTs === -1) return;
    const commaAfterBid = line.indexOf(',', commaAfterTs + 1);
    const bidStr =
      commaAfterBid === -1
        ? line.slice(commaAfterTs + 1)
        : line.slice(commaAfterTs + 1, commaAfterBid);
    const bid = Number.parseFloat(bidStr);
    if (!Number.isFinite(bid) || bid <= 0) return;

    if (prevTickBid > 0) {
      if (bid > prevTickBid) lastTickSide = 'buy';
      else if (bid < prevTickBid) lastTickSide = 'sell';
    }
    prevTickBid = bid;
    const isBuy = lastTickSide === 'buy';

    const cur = candles1m.get(minBucket);
    if (!cur) {
      candles1m.set(minBucket, {
        time: minBucket,
        open: bid,
        high: bid,
        low: bid,
        close: bid,
        volume: 1,
        buyVol: isBuy ? 1 : 0,
        sellVol: isBuy ? 0 : 1,
      });
    } else {
      if (bid > cur.high) cur.high = bid;
      if (bid < cur.low) cur.low = bid;
      cur.close = bid;
      cur.volume += 1;
      if (isBuy) cur.buyVol = (cur.buyVol ?? 0) + 1;
      else cur.sellVol = (cur.sellVol ?? 0) + 1;
    }
  };

  if (method === 0) {
    const str = compressedSlice.toString('utf8');
    let start = 0;
    let nl: number;
    while ((nl = str.indexOf('\n', start)) !== -1) {
      processLine(str.slice(start, nl));
      start = nl + 1;
    }
    if (start < str.length) processLine(str.slice(start));
  } else {
    await new Promise<void>((resolve, reject) => {
      const inflater = zlib.createInflateRaw();
      const src = Readable.from(compressedSlice);
      src.pipe(inflater);
      inflater.on('data', (chunk: Buffer) => {
        const str = leftover + chunk.toString('utf8');
        let start = 0;
        let nl: number;
        while ((nl = str.indexOf('\n', start)) !== -1) {
          processLine(str.slice(start, nl));
          start = nl + 1;
        }
        leftover = str.slice(start);
      });
      inflater.on('end', () => {
        if (leftover.length > 0) processLine(leftover);
        resolve();
      });
      inflater.on('error', reject);
    });
  }

  return Array.from(candles1m.values()).sort((a, b) => a.time - b.time);
}

async function downloadExnessDaily1m(
  symbol: string,
  year: number,
  month: number,
  day: number,
  isToday: boolean,
  key: string
): Promise<OhlcvCandle[]> {
  const mm = pad2(month);
  const dd = pad2(day);
  const url = `https://ticks.ex2archive.com/ticks/${encodeURIComponent(
    symbol
  )}/${year}/${mm}/${dd}/Exness_${encodeURIComponent(symbol)}_${year}_${mm}_${dd}.zip`;

  const res = await fetch(url, {
    headers: { 'User-Agent': 'Ledgerline/1.0' },
    signal: AbortSignal.timeout(15000),
  });

  if (res.status === 404) {
    if (!isToday) {
      ensureCacheDir();
      fs.writeFileSync(path.join(CACHE_DIR, `${key}.json`), '[]');
      monthMemoryCache.set(key, []);
    }
    return [];
  }
  if (!res.ok) return [];

  const buf = Buffer.from(await res.arrayBuffer());
  const candles = await parseExnessZipTo1mCandles(buf);

  if (isToday) {
    todayCache.set(key, { expiresAt: Date.now() + TODAY_MEMORY_TTL_MS, candles });
  } else {
    ensureCacheDir();
    fs.writeFileSync(path.join(CACHE_DIR, `${key}.json`), JSON.stringify(candles));
    monthMemoryCache.set(key, candles);
  }
  return candles;
}

function triggerTodayBackgroundRefresh(
  symbol: string,
  year: number,
  month: number,
  day: number,
  key: string
) {
  if (todayRefreshMap.has(key)) return;
  const task = (async () => {
    try {
      await downloadExnessDaily1m(symbol, year, month, day, true, key);
    } catch {
      // Keep stale cache on transient network error
    } finally {
      todayRefreshMap.delete(key);
    }
  })();
  todayRefreshMap.set(key, task);
}

async function fetchExnessDaily1m(
  symbol: string,
  year: number,
  month: number,
  day: number,
  isToday: boolean
): Promise<OhlcvCandle[]> {
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  if (dow === 6) return []; // Market closed Saturdays

  const key = `${symbol}_${year}_${pad2(month)}_${pad2(day)}`;
  if (isToday) {
    const mem = todayCache.get(key);
    if (mem) {
      // Stale-while-revalidate: never block timeframe switching waiting for today's ZIP refresh
      if (mem.expiresAt <= Date.now()) {
        triggerTodayBackgroundRefresh(symbol, year, month, day, key);
      }
      return mem.candles;
    }
  } else {
    const mem = monthMemoryCache.get(key);
    if (mem) return mem;
    ensureCacheDir();
    const diskPath = path.join(CACHE_DIR, `${key}.json`);
    if (fs.existsSync(diskPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8')) as OhlcvCandle[];
        monthMemoryCache.set(key, parsed);
        return parsed;
      } catch {
        // Re-fetch if corrupted
      }
    }
  }

  const existingInflight = inflightMap.get(key);
  if (existingInflight) return existingInflight;

  const task = (async () => {
    try {
      return await downloadExnessDaily1m(symbol, year, month, day, isToday, key);
    } catch {
      return [];
    } finally {
      inflightMap.delete(key);
    }
  })();

  inflightMap.set(key, task);
  return task;
}

export async function getExnessMonth1m(
  symbol: string,
  year: number,
  month: number
): Promise<OhlcvCandle[]> {
  const now = new Date();
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;
  const curD = now.getUTCDate();

  if (year === curY && month === curM) {
    const days = Array.from({ length: curD }, (_, i) => i + 1);
    const dailyArrays = await Promise.all(
      days.map((d) => fetchExnessDaily1m(symbol, year, month, d, d === curD))
    );
    const merged: OhlcvCandle[] = [];
    for (const arr of dailyArrays) {
      for (const c of arr) merged.push(c);
    }
    return merged.sort((a, b) => a.time - b.time);
  }

  const key = `${symbol}_${year}_${pad2(month)}`;
  const mem = monthMemoryCache.get(key);
  if (mem) return mem;

  ensureCacheDir();
  const diskPath = path.join(CACHE_DIR, `${key}.json`);
  if (fs.existsSync(diskPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8')) as OhlcvCandle[];
      monthMemoryCache.set(key, parsed);
      return parsed;
    } catch {
      // Re-fetch if corrupted
    }
  }

  const existingInflight = inflightMap.get(key);
  if (existingInflight) return existingInflight;

  const task = (async () => {
    try {
      const mm = pad2(month);
      const url = `https://ticks.ex2archive.com/ticks/${encodeURIComponent(
        symbol
      )}/${year}/${mm}/Exness_${encodeURIComponent(symbol)}_${year}_${mm}.zip`;

      const res = await fetch(url, {
        headers: { 'User-Agent': 'Ledgerline/1.0' },
        signal: AbortSignal.timeout(60000),
      });
      if (res.status === 404) {
        fs.writeFileSync(diskPath, '[]');
        monthMemoryCache.set(key, []);
        return [];
      }
      if (!res.ok) return [];

      const buf = Buffer.from(await res.arrayBuffer());
      const candles = await parseExnessZipTo1mCandles(buf);
      fs.writeFileSync(diskPath, JSON.stringify(candles));
      monthMemoryCache.set(key, candles);
      return candles;
    } catch {
      return [];
    } finally {
      inflightMap.delete(key);
    }
  })();

  inflightMap.set(key, task);
  return task;
}

function stepMonthBack(year: number, month: number): { year: number; month: number } {
  if (month === 1) return { year: year - 1, month: 12 };
  return { year, month: month - 1 };
}

function isMonthCachedLocally(symbol: string, year: number, month: number): boolean {
  const key = `${symbol}_${year}_${pad2(month)}`;
  if (monthMemoryCache.has(key)) return true;
  return fs.existsSync(path.join(CACHE_DIR, `${key}.json`));
}

export async function getExnessInitial1m(exnessSymbol: string, intervalKey: string): Promise<{
  candles1m: OhlcvCandle[];
  previousClose: number;
  high24h: number;
  low24h: number;
  volume24h: number;
}> {
  const now = new Date();
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;
  const prev = stepMonthBack(curY, curM);

  const curCandles = await getExnessMonth1m(exnessSymbol, curY, curM);
  const needsPrevForTimeframe =
    intervalKey === '1h' ||
    intervalKey === '4h' ||
    intervalKey === '1D' ||
    intervalKey === '1W' ||
    curCandles.length < 1800;

  let prevCandles: OhlcvCandle[] = [];
  if (needsPrevForTimeframe || isMonthCachedLocally(exnessSymbol, prev.year, prev.month)) {
    prevCandles = await getExnessMonth1m(exnessSymbol, prev.year, prev.month);
  } else {
    // Warm previous month silently in background for instant left-scroll pagination
    void getExnessMonth1m(exnessSymbol, prev.year, prev.month);
  }

  const dedup = new Map<number, OhlcvCandle>();
  for (const c of prevCandles) dedup.set(c.time, c);
  for (const c of curCandles) dedup.set(c.time, c);
  const all1m = Array.from(dedup.values()).sort((a, b) => a.time - b.time);

  // Only aggregate recent ~2500 days/bars needed for initial chart + 2D summary
  const dailyWindow1m = all1m.length > 4500 ? all1m.slice(-4500) : all1m;
  const daily = aggregateExnessCandles(intervalKey === '1D' || intervalKey === '1W' ? all1m : dailyWindow1m, '1D');
  const todayDaily = daily[daily.length - 1];
  const yesterdayDaily = daily[daily.length - 2];

  const lastPrice = all1m[all1m.length - 1]?.close ?? 0;

  // Keep enough 1m source bars to cleanly produce up to INITIAL_CHART_MAX_BARS in target interval
  const stepMin = Math.max(1, Math.floor(getBucketSeconds(intervalKey) / 60));
  const max1mNeeded =
    intervalKey === '1D' || intervalKey === '1W' || intervalKey === '4h'
      ? all1m.length
      : Math.min(all1m.length, INITIAL_CHART_MAX_BARS * stepMin + stepMin);

  const trimmed1m = all1m.length > max1mNeeded ? all1m.slice(-max1mNeeded) : all1m;

  return {
    candles1m: trimmed1m,
    previousClose: yesterdayDaily?.close ?? todayDaily?.open ?? lastPrice,
    high24h: todayDaily?.high ?? lastPrice,
    low24h: todayDaily?.low ?? lastPrice,
    volume24h: todayDaily?.volume ?? 0,
  };
}

export async function getExnessInitialChart(
  exnessSymbol: string,
  intervalKey: string
): Promise<{
  candles: OhlcvCandle[];
  previousClose: number;
  high24h: number;
  low24h: number;
  volume24h: number;
}> {
  const base = await getExnessInitial1m(exnessSymbol, intervalKey);
  const aggregated = aggregateExnessCandles(base.candles1m, intervalKey);
  const candles =
    aggregated.length > INITIAL_CHART_MAX_BARS
      ? aggregated.slice(-INITIAL_CHART_MAX_BARS)
      : aggregated;
  return {
    candles,
    previousClose: base.previousClose,
    high24h: base.high24h,
    low24h: base.low24h,
    volume24h: base.volume24h,
  };
}

export async function getExnessHistoryBefore(
  exnessSymbol: string,
  intervalKey: string,
  beforeSec: number
): Promise<{ candles: OhlcvCandle[]; hasMore: boolean }> {
  const dt = new Date((beforeSec - 1) * 1000);
  let y = dt.getUTCFullYear();
  let m = dt.getUTCMonth() + 1;

  const minYear = new Date().getUTCFullYear() - 7;
  const monthsPerBatch =
    intervalKey === '1D' || intervalKey === '1W'
      ? 3
      : intervalKey === '1h' ||
        intervalKey === '4h' ||
        intervalKey === '15m' ||
        intervalKey === '5m'
      ? 2
      : 1;

  const dedup = new Map<number, OhlcvCandle>();
  let attempts = 0;

  while (attempts < 4 && y >= minYear) {
    attempts++;
    const targets: Array<{ year: number; month: number }> = [];
    for (let i = 0; i < monthsPerBatch; i++) {
      if (y < minYear) break;
      targets.push({ year: y, month: m });
      const next = stepMonthBack(y, m);
      y = next.year;
      m = next.month;
    }

    if (targets.length === 0) {
      return { candles: [], hasMore: false };
    }

    const batches = await Promise.all(
      targets.map((t) => getExnessMonth1m(exnessSymbol, t.year, t.month))
    );

    for (const batch of batches) {
      for (const c of batch) {
        if (c.time < beforeSec) {
          dedup.set(c.time, c);
        }
      }
    }

    if (dedup.size > 0) {
      const combined1m = Array.from(dedup.values()).sort((a, b) => a.time - b.time);
      const aggregated = aggregateExnessCandles(combined1m, intervalKey).filter(
        (c) => c.time < beforeSec
      );
      if (aggregated.length > 0 && (aggregated.length >= 200 || y < minYear || attempts >= 4)) {
        // Silently prefetch the next earlier month so continued left-scroll is instant
        if (y >= minYear) {
          void getExnessMonth1m(exnessSymbol, y, m);
        }
        return {
          candles: aggregated,
          hasMore: y >= minYear,
        };
      }
    }
  }

  return {
    candles: [],
    hasMore: false,
  };
}

function stepMonthForward(year: number, month: number): { year: number; month: number } {
  if (month === 12) return { year: year + 1, month: 1 };
  return { year, month: month + 1 };
}

export async function getExnessHistoryAroundDate(
  exnessSymbol: string,
  intervalKey: string,
  targetSec: number
): Promise<{ candles: OhlcvCandle[]; hasMore: boolean }> {
  const now = new Date();
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;
  const minYear = curY - 7;

  const dt = new Date(targetSec * 1000);
  let centerY = dt.getUTCFullYear();
  let centerM = dt.getUTCMonth() + 1;

  if (centerY < minYear) {
    centerY = minYear;
    centerM = 1;
  }
  if (centerY > curY || (centerY === curY && centerM > curM)) {
    centerY = curY;
    centerM = curM;
  }

  const backCount =
    intervalKey === '1D' || intervalKey === '1W'
      ? 4
      : intervalKey === '4h' || intervalKey === '1h'
      ? 2
      : 1;
  const forwardCount =
    intervalKey === '1D' || intervalKey === '1W'
      ? 2
      : intervalKey === '4h' || intervalKey === '1h'
      ? 1
      : 1;

  const targetMonths: Array<{ year: number; month: number }> = [];
  let by = centerY;
  let bm = centerM;
  for (let i = 0; i < backCount; i++) {
    const prev = stepMonthBack(by, bm);
    by = prev.year;
    bm = prev.month;
    if (by >= minYear) {
      targetMonths.unshift({ year: by, month: bm });
    }
  }
  targetMonths.push({ year: centerY, month: centerM });
  let fy = centerY;
  let fm = centerM;
  for (let i = 0; i < forwardCount; i++) {
    const next = stepMonthForward(fy, fm);
    fy = next.year;
    fm = next.month;
    if (fy < curY || (fy === curY && fm <= curM)) {
      targetMonths.push({ year: fy, month: fm });
    }
  }

  const batches = await Promise.all(
    targetMonths.map((t) => getExnessMonth1m(exnessSymbol, t.year, t.month))
  );
  const dedup = new Map<number, OhlcvCandle>();
  for (const batch of batches) {
    for (const c of batch) {
      dedup.set(c.time, c);
    }
  }

  const combined1m = Array.from(dedup.values()).sort((a, b) => a.time - b.time);
  const aggregated = aggregateExnessCandles(combined1m, intervalKey);

  let result = aggregated;
  if (aggregated.length > INITIAL_CHART_MAX_BARS) {
    let closestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < aggregated.length; i++) {
      const dist = Math.abs(aggregated[i].time - targetSec);
      if (dist < bestDist) {
        bestDist = dist;
        closestIdx = i;
      }
    }
    const half = Math.floor(INITIAL_CHART_MAX_BARS / 2);
    const startIdx = Math.max(
      0,
      Math.min(closestIdx - half, aggregated.length - INITIAL_CHART_MAX_BARS)
    );
    result = aggregated.slice(startIdx, startIdx + INITIAL_CHART_MAX_BARS);
  }

  const earliestMonth = targetMonths[0] ?? { year: centerY, month: centerM };
  const prevCheck = stepMonthBack(earliestMonth.year, earliestMonth.month);
  if (prevCheck.year >= minYear) {
    void getExnessMonth1m(exnessSymbol, prevCheck.year, prevCheck.month);
  }

  return {
    candles: result,
    hasMore: prevCheck.year >= minYear && result.length > 0,
  };
}

export async function fetchSwissquoteSpot(
  pair: string
): Promise<{ price: number; bid: number; ask: number; marketTime?: number } | null> {
  try {
    const res = await fetch(
      `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${pair}`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      ts?: number;
      spreadProfilePrices?: Array<{
        spreadProfile?: string;
        bid?: number;
        ask?: number;
      }>;
    }>;
    const profiles = rows?.[0]?.spreadProfilePrices;
    if (!Array.isArray(profiles) || profiles.length === 0) return null;
    const pick =
      profiles.find((p) => p.spreadProfile === 'elite') ??
      profiles.find((p) => p.spreadProfile === 'prime') ??
      profiles[0];
    if (typeof pick?.bid !== 'number' || typeof pick?.ask !== 'number') return null;
    const rawTs = rows?.[0]?.ts;
    const marketTime =
      typeof rawTs === 'number' && Number.isFinite(rawTs)
        ? Math.floor(rawTs / 1000)
        : undefined;
    return {
      price: (pick.bid + pick.ask) / 2,
      bid: pick.bid,
      ask: pick.ask,
      marketTime,
    };
  } catch {
    return null;
  }
}

export function getCachedExnessQuoteSummary(exnessSymbol: string): {
  previousClose: number;
  sparkline: number[];
} | null {
  try {
    const now = new Date();
    const curY = now.getUTCFullYear();
    const curM = now.getUTCMonth() + 1;
    const curD = now.getUTCDate();
    const collected: OhlcvCandle[] = [];

    for (let offset = 4; offset >= 0; offset--) {
      const dt = new Date(Date.UTC(curY, curM - 1, curD - offset));
      const key = `${exnessSymbol}_${dt.getUTCFullYear()}_${pad2(dt.getUTCMonth() + 1)}_${pad2(
        dt.getUTCDate()
      )}`;
      const mem = todayCache.get(key)?.candles ?? monthMemoryCache.get(key);
      if (mem && mem.length > 0) {
        for (const c of mem) collected.push(c);
      } else {
        const diskPath = path.join(CACHE_DIR, `${key}.json`);
        if (fs.existsSync(diskPath)) {
          const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8')) as OhlcvCandle[];
          for (const c of parsed) collected.push(c);
        }
      }
    }

    if (collected.length === 0) return null;
    collected.sort((a, b) => a.time - b.time);
    const daily = aggregateExnessCandles(collected, '1D');
    const m15 = aggregateExnessCandles(collected, '15m');
    if (daily.length === 0 || m15.length === 0) return null;

    const todayUtcStart = Math.floor(Date.UTC(curY, curM - 1, curD) / 1000);
    const lastDaily = daily[daily.length - 1];
    const prevDaily =
      lastDaily.time >= todayUtcStart
        ? daily[daily.length - 2] ?? lastDaily
        : lastDaily;

    return {
      previousClose: prevDaily.close,
      sparkline: m15.slice(-24).map((c) => c.close),
    };
  } catch {
    return null;
  }
}

const yearWarmPromises = new Map<string, Promise<void>>();

export function warmExnessYearInBackground(exnessSymbol: string) {
  if (yearWarmPromises.has(exnessSymbol)) return;
  const task = (async () => {
    try {
      const now = new Date();
      let y = now.getUTCFullYear();
      let m = now.getUTCMonth() + 1;
      for (let i = 0; i < 14; i++) {
        try {
          await getExnessMonth1m(exnessSymbol, y, m);
        } catch {
          // Ignore individual month warmup errors
        }
        const prev = stepMonthBack(y, m);
        y = prev.year;
        m = prev.month;
      }
    } catch {
      yearWarmPromises.delete(exnessSymbol);
    }
  })();
  yearWarmPromises.set(exnessSymbol, task);
}

export function warmExnessCacheInBackground(symbols: string[]) {
  void (async () => {
    const now = new Date();
    const curY = now.getUTCFullYear();
    const curM = now.getUTCMonth() + 1;
    const prev = stepMonthBack(curY, curM);
    // Warm current month sequentially so we never saturate bandwidth during initial chart switches
    for (const sym of symbols) {
      try {
        await getExnessMonth1m(sym, curY, curM);
      } catch {
        // Ignore background warmup failures
      }
    }
    // Then gently warm previous month for faster 1h/4h/1D/left-scroll
    for (const sym of symbols) {
      try {
        await getExnessMonth1m(sym, prev.year, prev.month);
      } catch {
        // Ignore background warmup failures
      }
    }
  })();
}
