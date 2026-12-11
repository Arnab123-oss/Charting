import { AssetClass, OhlcvCandle } from '../types/market';
import { CoordConverter } from './drawingGeometry';

export interface FootprintLevel {
  priceTop: number;
  priceBottom: number;
  priceMid: number;
  bidVol: number;
  askVol: number;
  totalVol: number;
  isPoc: boolean;
  imbalance: 'buy' | 'sell' | 'none';
}

export interface CandleOrderflowProfile {
  buyVol: number;
  sellVol: number;
  delta: number;
  totalVol: number;
  pocPrice: number;
  levels: FootprintLevel[];
}

export function formatOrderflowCompact(val: number): string {
  const abs = Math.abs(Math.round(val));
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${Math.round(val / 1_000)}K`;
  if (abs >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return String(Math.round(val));
}

export function getCandleBuySellTotals(candle: OhlcvCandle): {
  buyVol: number;
  sellVol: number;
  totalVol: number;
  delta: number;
} {
  const hasRealFlow =
    typeof candle.buyVol === 'number' &&
    typeof candle.sellVol === 'number' &&
    candle.buyVol + candle.sellVol > 0;

  if (hasRealFlow) {
    const buy = Math.max(0, Math.round(candle.buyVol!));
    const sell = Math.max(0, Math.round(candle.sellVol!));
    return {
      buyVol: buy,
      sellVol: sell,
      totalVol: buy + sell,
      delta: buy - sell,
    };
  }

  // Fallback derived cleanly from OHLC body position & real candle volume
  const total = Math.max(1, Math.round(candle.volume > 0 ? candle.volume : 24));
  const range = Math.max(1e-9, candle.high - candle.low);
  const bodyRatio = (candle.close - candle.open) / range;
  const closePos = (candle.close - candle.low) / range - 0.5;
  const buyFrac = Math.max(0.18, Math.min(0.82, 0.5 + bodyRatio * 0.28 + closePos * 0.14));
  const buy = Math.round(total * buyFrac);
  const sell = Math.max(0, total - buy);
  return {
    buyVol: buy,
    sellVol: sell,
    totalVol: total,
    delta: buy - sell,
  };
}

export function buildCandleOrderflowProfile(
  candle: OhlcvCandle,
  rowCount: number
): CandleOrderflowProfile {
  const { buyVol, sellVol, totalVol, delta } = getCandleBuySellTotals(candle);
  const rows = Math.max(1, Math.min(16, rowCount));
  const high = candle.high;
  const low = candle.low;
  const span = high - low;

  if (span <= 1e-9 || rows === 1) {
    return {
      buyVol,
      sellVol,
      delta,
      totalVol,
      pocPrice: candle.close,
      levels: [
        {
          priceTop: high,
          priceBottom: low,
          priceMid: (high + low) / 2,
          bidVol: sellVol,
          askVol: buyVol,
          totalVol,
          isPoc: true,
          imbalance:
            buyVol >= 2.1 * Math.max(1, sellVol)
              ? 'buy'
              : sellVol >= 2.1 * Math.max(1, buyVol)
              ? 'sell'
              : 'none',
        },
      ],
    };
  }

  const step = span / rows;
  const bodyLow = Math.min(candle.open, candle.close);
  const bodyHigh = Math.max(candle.open, candle.close);
  const pocAnchor = (candle.open + candle.close * 2) / 3;

  const buyWeights: number[] = [];
  const sellWeights: number[] = [];

  for (let i = 0; i < rows; i++) {
    // i = 0 is top (highest price), i = rows - 1 is bottom (lowest price)
    const priceTop = high - i * step;
    const priceBottom = high - (i + 1) * step;
    const mid = (priceTop + priceBottom) / 2;

    const inBody = mid >= bodyLow && mid <= bodyHigh;
    const distNorm = Math.abs(mid - pocAnchor) / span;
    const baseDensity = (inBody ? 1.55 : 0.65) * Math.exp(-distNorm * 1.9);

    // Directional microstructure tilt across upper vs lower levels inside candle
    const relY = (mid - low) / span; // 0 = bottom, 1 = top
    const askBias = 0.72 + relY * 0.56;
    const bidBias = 0.72 + (1 - relY) * 0.56;

    buyWeights.push(baseDensity * askBias);
    sellWeights.push(baseDensity * bidBias);
  }

  const sumBuyW = buyWeights.reduce((a, b) => a + b, 0) || 1;
  const sumSellW = sellWeights.reduce((a, b) => a + b, 0) || 1;

  const askAllocated = buyWeights.map((w) => Math.floor((w / sumBuyW) * buyVol));
  const bidAllocated = sellWeights.map((w) => Math.floor((w / sumSellW) * sellVol));

  // Assign rounding remainders to peak-weight rows so totals match 100% exactly
  let askRem = buyVol - askAllocated.reduce((a, b) => a + b, 0);
  if (askRem > 0) {
    const order = buyWeights
      .map((w, idx) => ({ w, idx }))
      .sort((a, b) => b.w - a.w);
    let k = 0;
    while (askRem > 0) {
      askAllocated[order[k % order.length].idx] += 1;
      askRem--;
      k++;
    }
  }

  let bidRem = sellVol - bidAllocated.reduce((a, b) => a + b, 0);
  if (bidRem > 0) {
    const order = sellWeights
      .map((w, idx) => ({ w, idx }))
      .sort((a, b) => b.w - a.w);
    let k = 0;
    while (bidRem > 0) {
      bidAllocated[order[k % order.length].idx] += 1;
      bidRem--;
      k++;
    }
  }

  let pocIdx = 0;
  let maxRowVol = -1;
  const rawLevels: FootprintLevel[] = [];

  for (let i = 0; i < rows; i++) {
    const priceTop = high - i * step;
    const priceBottom = high - (i + 1) * step;
    const bid = bidAllocated[i];
    const ask = askAllocated[i];
    const tot = bid + ask;
    if (tot > maxRowVol) {
      maxRowVol = tot;
      pocIdx = i;
    }

    let imbalance: 'buy' | 'sell' | 'none' = 'none';
    if (tot >= 4) {
      if (ask >= 2.1 * Math.max(1, bid)) imbalance = 'buy';
      else if (bid >= 2.1 * Math.max(1, ask)) imbalance = 'sell';
    }

    rawLevels.push({
      priceTop,
      priceBottom,
      priceMid: (priceTop + priceBottom) / 2,
      bidVol: bid,
      askVol: ask,
      totalVol: tot,
      isPoc: false,
      imbalance,
    });
  }

  if (rawLevels[pocIdx]) {
    rawLevels[pocIdx].isPoc = true;
  }

  return {
    buyVol,
    sellVol,
    delta,
    totalVol,
    pocPrice: rawLevels[pocIdx]?.priceMid ?? candle.close,
    levels: rawLevels,
  };
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0] + clean[0], 16);
    const g = Number.parseInt(clean[1] + clean[1], 16);
    const b = Number.parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
  } else if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
  }
  return null;
}

function getRelativeLuminance(rgb: { r: number; g: number; b: number }): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

function blendRgbaOverRgb(
  bg: { r: number; g: number; b: number },
  fg: { r: number; g: number; b: number },
  alpha: number
): { r: number; g: number; b: number } {
  return {
    r: Math.round(bg.r * (1 - alpha) + fg.r * alpha),
    g: Math.round(bg.g * (1 - alpha) + fg.g * alpha),
    b: Math.round(bg.b * (1 - alpha) + fg.b * alpha),
  };
}

function contrastRatio(l1: number, l2: number): number {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function pickContrastTextColor(
  surfaceRgb: { r: number; g: number; b: number },
  preferredHex: string
): string {
  const surfaceLum = getRelativeLuminance(surfaceRgb);
  const prefRgb = parseHexRgb(preferredHex);
  if (prefRgb) {
    const prefLum = getRelativeLuminance(prefRgb);
    if (contrastRatio(prefLum, surfaceLum) >= 4.8) {
      return preferredHex;
    }
  }
  const whiteContrast = contrastRatio(1, surfaceLum);
  const blackContrast = contrastRatio(0, surfaceLum);
  return blackContrast >= whiteContrast ? '#000000' : '#FFFFFF';
}

export function renderOrderflowOverlay(
  ctx: CanvasRenderingContext2D,
  candles: OhlcvCandle[],
  visibleFromIdx: number,
  visibleToIdx: number,
  conv: CoordConverter,
  _assetClass: AssetClass,
  _symbol: string,
  chartBgColor: string | boolean = '#0F131A'
) {
  if (candles.length === 0) return;

  const bgHex =
    typeof chartBgColor === 'boolean'
      ? chartBgColor
        ? '#FFFFFF'
        : '#0F131A'
      : chartBgColor;
  const bgRgb = parseHexRgb(bgHex) ?? { r: 15, g: 19, b: 26 };
  const bgLum = getRelativeLuminance(bgRgb);
  const isWhiteCanvas = bgLum >= 0.78;
  const isLightCanvas = bgLum > 0.42;

  const startIdx = Math.max(0, Math.floor(visibleFromIdx) - 1);
  const endIdx = Math.min(candles.length - 1, Math.ceil(visibleToIdx) + 1);
  if (endIdx < startIdx) return;

  // Determine exact bar spacing in pixels on screen
  let barSpacingPx = 0;
  for (let i = startIdx; i < endIdx; i++) {
    const x1 = conv.timeToX(candles[i].time);
    const x2 = conv.timeToX(candles[i + 1].time);
    if (x1 !== null && x2 !== null && x2 > x1) {
      barSpacingPx = x2 - x1;
      break;
    }
  }
  if (barSpacingPx <= 0) {
    const visibleCount = Math.max(1, endIdx - startIdx + 1);
    barSpacingPx = conv.plotW / visibleCount;
  }

  if (barSpacingPx < 7) return;

  const isClusterMode = barSpacingPx >= 36;
  const showDeltaStrip = barSpacingPx >= 18;
  const cellBoxW = Math.min(92, Math.max(28, barSpacingPx * 0.84));
  const halfBoxW = cellBoxW / 2;

  const posFillRgb = { r: 38, g: 166, b: 154 };
  const negFillRgb = { r: 239, g: 83, b: 80 };
  const deltaFillAlpha = isLightCanvas ? 0.24 : 0.22;
  const posCellRgb = blendRgbaOverRgb(bgRgb, posFillRgb, deltaFillAlpha);
  const negCellRgb = blendRgbaOverRgb(bgRgb, negFillRgb, deltaFillAlpha);

  const posDeltaTextColor = isWhiteCanvas
    ? '#000000'
    : pickContrastTextColor(posCellRgb, isLightCanvas ? '#065F46' : '#34D399');
  const negDeltaTextColor = isWhiteCanvas
    ? '#000000'
    : pickContrastTextColor(negCellRgb, isLightCanvas ? '#7F1D1D' : '#FCA5A5');

  ctx.save();

  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    const cx = conv.timeToX(c.time);
    const yHigh = conv.priceToY(c.high);
    const yLow = conv.priceToY(c.low);
    const yOpen = conv.priceToY(c.open);
    const yClose = conv.priceToY(c.close);

    if (cx === null || yHigh === null || yLow === null || yOpen === null || yClose === null) {
      continue;
    }
    if (cx + halfBoxW < 0 || cx - halfBoxW > conv.plotW) continue;

    const candlePxHeight = Math.max(6, Math.abs(yLow - yHigh));
    const targetRows = isClusterMode
      ? Math.max(3, Math.min(12, Math.floor(candlePxHeight / 13)))
      : 7;

    const profile = buildCandleOrderflowProfile(c, targetRows);

    if (isClusterMode) {
      // Crisp semi-opaque ladder directly inside the candle
      const bodyTop = Math.min(yOpen, yClose);
      const bodyBot = Math.max(yOpen, yClose);
      const isBull = c.close >= c.open;
      const bodyColor = isBull ? '#26A69A' : '#EF5350';

      // Thin left candle direction spine so direction remains instant at a glance
      ctx.fillStyle = bodyColor;
      ctx.fillRect(cx - halfBoxW - 3, bodyTop, 2.5, Math.max(2, bodyBot - bodyTop));

      const maxCellVol = Math.max(
        1,
        ...profile.levels.map((lvl) => Math.max(lvl.bidVol, lvl.askVol))
      );

      ctx.font = '600 9.5px JetBrains Mono, monospace';
      ctx.textBaseline = 'middle';

      for (const lvl of profile.levels) {
        const rowTop = conv.priceToY(lvl.priceTop);
        const rowBot = conv.priceToY(lvl.priceBottom);
        if (rowTop === null || rowBot === null) continue;

        const y0 = Math.min(rowTop, rowBot);
        const h = Math.max(10, Math.abs(rowBot - rowTop));
        if (y0 + h < 0 || y0 > conv.plotH - (showDeltaStrip ? 24 : 0)) continue;

        // Cell backdrop
        ctx.fillStyle = isLightCanvas
          ? 'rgba(248, 250, 252, 0.94)'
          : 'rgba(13, 17, 25, 0.86)';
        ctx.fillRect(cx - halfBoxW, y0 + 0.5, cellBoxW, h - 1);

        // Bid (left) histogram bar growing leftwards from center divider
        const bidRatio = Math.min(1, lvl.bidVol / maxCellVol);
        const bidBarW = (halfBoxW - 2) * bidRatio;
        ctx.fillStyle =
          lvl.imbalance === 'sell'
            ? 'rgba(239, 83, 80, 0.45)'
            : 'rgba(239, 83, 80, 0.22)';
        ctx.fillRect(cx - bidBarW, y0 + 1, bidBarW, h - 2);

        // Ask (right) histogram bar growing rightwards from center divider
        const askRatio = Math.min(1, lvl.askVol / maxCellVol);
        const askBarW = (halfBoxW - 2) * askRatio;
        ctx.fillStyle =
          lvl.imbalance === 'buy'
            ? 'rgba(38, 166, 154, 0.45)'
            : 'rgba(38, 166, 154, 0.22)';
        ctx.fillRect(cx, y0 + 1, askBarW, h - 2);

        // Center Bid|Ask separator
        ctx.fillStyle = isLightCanvas
          ? 'rgba(100, 116, 139, 0.35)'
          : 'rgba(148, 163, 184, 0.26)';
        ctx.fillRect(cx - 0.5, y0 + 1, 1, h - 2);

        // Bid & Ask numbers
        const midY = y0 + h / 2;
        if (h >= 11 && cellBoxW >= 34) {
          const bidStr = formatOrderflowCompact(lvl.bidVol);
          const askStr = formatOrderflowCompact(lvl.askVol);

          ctx.textAlign = 'right';
          ctx.fillStyle =
            lvl.imbalance === 'sell'
              ? isWhiteCanvas
                ? '#000000'
                : isLightCanvas
                ? '#991B1B'
                : '#FF8A80'
              : isWhiteCanvas
              ? '#000000'
              : isLightCanvas
              ? '#0F172A'
              : '#E2E8F0';
          ctx.fillText(bidStr, cx - 3, midY);

          ctx.textAlign = 'left';
          ctx.fillStyle =
            lvl.imbalance === 'buy'
              ? isWhiteCanvas
                ? '#000000'
                : isLightCanvas
                ? '#065F46'
                : '#4ADE80'
              : isWhiteCanvas
              ? '#000000'
              : isLightCanvas
              ? '#0F172A'
              : '#E2E8F0';
          ctx.fillText(askStr, cx + 3, midY);
        }

        // POC (Point of Control) gold highlight border
        if (lvl.isPoc) {
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 1.25;
          ctx.strokeRect(cx - halfBoxW, y0 + 0.5, cellBoxW, h - 1);
        } else if (isWhiteCanvas) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
          ctx.lineWidth = 0.5;
          ctx.strokeRect(cx - halfBoxW, y0 + 0.5, cellBoxW, h - 1);
        }
      }
    } else {
      // Compact zoom: draw subtle gold POC tick line & side imbalance dots
      const pocY = conv.priceToY(profile.pocPrice);
      if (pocY !== null) {
        const markerW = Math.min(14, Math.max(4, barSpacingPx * 0.42));
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.moveTo(cx - markerW, pocY);
        ctx.lineTo(cx + markerW, pocY);
        ctx.stroke();
      }
    }

    // Bottom Orderflow Delta strip per candle
    if (showDeltaStrip) {
      const stripY = conv.plotH - 20;
      const deltaW = Math.min(68, Math.max(18, barSpacingPx * 0.78));
      const isPositiveDelta = profile.delta >= 0;
      ctx.fillStyle = isPositiveDelta
        ? `rgba(38, 166, 154, ${deltaFillAlpha})`
        : `rgba(239, 83, 80, ${deltaFillAlpha})`;
      ctx.fillRect(cx - deltaW / 2, stripY, deltaW, 16);

      ctx.strokeStyle = isPositiveDelta
        ? isLightCanvas
          ? 'rgba(13, 148, 136, 0.7)'
          : 'rgba(38, 166, 154, 0.5)'
        : isLightCanvas
        ? 'rgba(220, 38, 38, 0.7)'
        : 'rgba(239, 83, 80, 0.5)';
      ctx.lineWidth = 0.75;
      ctx.strokeRect(cx - deltaW / 2, stripY, deltaW, 16);

      if (deltaW >= 24) {
        ctx.font = '600 9.5px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isPositiveDelta ? posDeltaTextColor : negDeltaTextColor;
        const sign = profile.delta >= 0 ? '+' : '';
        ctx.fillText(
          `${sign}${formatOrderflowCompact(profile.delta)}`,
          cx,
          stripY + 8
        );
      }
    }
  }

  ctx.restore();
}
