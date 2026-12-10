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
}

const CACHE_DIR = '/tmp/ledgerline_exness_cache';
const TODAY_MEMORY_TTL_MS = 45_000;

const monthMemoryCache = new Map<string, OhlcvCandle[]>();
const todayCache = new Map<string, { expiresAt: number; candles: OhlcvCandle[] }>();
const inflightMap = new Map<string, Promise<OhlcvCandle[]>>();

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
  const weekOffset = 345600; // Align 1W to Monday 00:00 UTC

  const buckets = new Map<number, OhlcvCandle>();
  for (const c of candles1m) {
    const bucketTime = isWeekly
      ? Math.floor((c.time + weekOffset) / step) * step - weekOffset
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
      });
    } else {
      if (c.high > cur.high) cur.high = c.high;
      if (c.low < cur.low) cur.low = c.low;
      cur.close = c.close;
      cur.volume += c.volume;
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

    const cur = candles1m.get(minBucket);
    if (!cur) {
      candles1m.set(minBucket, {
        time: minBucket,
        open: bid,
        high: bid,
        low: bid,
        close: bid,
        volume: 1,
      });
    } else {
      if (bid > cur.high) cur.high = bid;
      if (bid < cur.low) cur.low = bid;
      cur.close = bid;
      cur.volume += 1;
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
    if (mem && mem.expiresAt > Date.now()) {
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
  const now = new Date();
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;
  const prev = stepMonthBack(curY, curM);

  const [prevCandles, curCandles] = await Promise.all([
    getExnessMonth1m(exnessSymbol, prev.year, prev.month),
    getExnessMonth1m(exnessSymbol, curY, curM),
  ]);

  const dedup = new Map<number, OhlcvCandle>();
  for (const c of prevCandles) dedup.set(c.time, c);
  for (const c of curCandles) dedup.set(c.time, c);
  const all1m = Array.from(dedup.values()).sort((a, b) => a.time - b.time);

  const daily = aggregateExnessCandles(all1m, '1D');
  const todayDaily = daily[daily.length - 1];
  const yesterdayDaily = daily[daily.length - 2];

  const candles = aggregateExnessCandles(all1m, intervalKey);
  const lastPrice = candles[candles.length - 1]?.close ?? 0;

  return {
    candles,
    previousClose: yesterdayDaily?.close ?? todayDaily?.open ?? lastPrice,
    high24h: todayDaily?.high ?? lastPrice,
    low24h: todayDaily?.low ?? lastPrice,
    volume24h: todayDaily?.volume ?? 0,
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
      : intervalKey === '1h' || intervalKey === '4h'
      ? 2
      : 1;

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

  const dedup = new Map<number, OhlcvCandle>();
  for (const batch of batches) {
    for (const c of batch) {
      if (c.time < beforeSec) dedup.set(c.time, c);
    }
  }
  const combined1m = Array.from(dedup.values()).sort((a, b) => a.time - b.time);
  const aggregated = aggregateExnessCandles(combined1m, intervalKey).filter(
    (c) => c.time < beforeSec
  );

  return {
    candles: aggregated,
    hasMore: y >= minYear && aggregated.length > 0,
  };
}

export async function fetchSwissquoteSpot(
  pair: string
): Promise<{ price: number; bid: number; ask: number } | null> {
  try {
    const res = await fetch(
      `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${pair}`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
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
    return {
      price: (pick.bid + pick.ask) / 2,
      bid: pick.bid,
      ask: pick.ask,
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

export function warmExnessCacheInBackground(symbols: string[]) {
  void (async () => {
    const now = new Date();
    const curY = now.getUTCFullYear();
    const curM = now.getUTCMonth() + 1;
    const prev = stepMonthBack(curY, curM);
    for (const sym of symbols) {
      try {
        await getExnessMonth1m(sym, curY, curM);
        await getExnessMonth1m(sym, prev.year, prev.month);
      } catch {
        // Ignore background warmup failures
      }
    }
  })();
}
