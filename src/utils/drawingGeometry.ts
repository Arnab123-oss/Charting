import { AssetClass, ChartDrawing, DrawingPoint } from '../types/market';
import { formatDurationCompact, formatMarketPrice, getPipConfig } from './indicators';

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

export type HandleKind =
  | `p${number}`
  | 'center'
  | 'tl'
  | 'tr'
  | 'bl'
  | 'br'
  | 't'
  | 'b'
  | 'l'
  | 'r';

export interface DrawingHandle {
  id: HandleKind;
  x: number;
  y: number;
  cursor: string;
}

export interface CoordConverter {
  timeToX: (timeSec: number) => number | null;
  priceToY: (price: number) => number | null;
  timeToLogical: (timeSec: number) => number | null;
  logicalToTime: (logical: number) => number | null;
  plotW: number;
  plotH: number;
}

export interface HitResult {
  drawing: ChartDrawing;
  kind: 'handle' | 'body';
  handleId?: HandleKind;
  cursor: string;
  isInteriorArea?: boolean;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(38, 166, 154, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function getDrawingTypeLabel(type: ChartDrawing['type']): string {
  switch (type) {
    case 'trendline':
      return 'Trend Line';
    case 'hsegment':
      return 'Horizontal A → B';
    case 'ray':
      return 'Extended Ray';
    case 'hline':
      return 'Full Horizontal Line';
    case 'vline':
      return 'Vertical Line';
    case 'elliott':
      return 'Elliott Wave (0-5)';
    case 'polyline':
      return 'Multi-Point Path';
    case 'long':
      return 'Long Position';
    case 'short':
      return 'Short Position';
    case 'measure':
      return 'Measure Scale';
    case 'fib':
      return 'Fibonacci';
    case 'rect':
      return 'Rectangle';
    case 'brush':
      return 'Brush';
    case 'text':
      return 'Text Note';
  }
}

export function getTextBoxDimensions(
  ctx: CanvasRenderingContext2D | null,
  text: string
): { width: number; height: number } {
  const height = 22;
  if (!ctx) {
    return { width: Math.max(48, text.length * 7.5 + 16), height };
  }
  ctx.save();
  ctx.font = '600 12px Plus Jakarta Sans, DM Sans, sans-serif';
  const metrics = ctx.measureText(text);
  ctx.restore();
  return { width: Math.max(36, metrics.width + 14), height };
}

function getSegmentEndpointCursor(x0: number, y0: number, x1: number, y1: number): string {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < 1 && ay < 1) return 'nwse-resize';
  if (ay <= ax * 0.4) return 'ew-resize';
  if (ax <= ay * 0.4) return 'ns-resize';
  return dx * dy >= 0 ? 'nwse-resize' : 'nesw-resize';
}

function buildBoxHandles(minX: number, maxX: number, minY: number, maxY: number): DrawingHandle[] {
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const handles: DrawingHandle[] = [
    { id: 'tl', x: minX, y: minY, cursor: 'nwse-resize' },
    { id: 'tr', x: maxX, y: minY, cursor: 'nesw-resize' },
    { id: 'bl', x: minX, y: maxY, cursor: 'nesw-resize' },
    { id: 'br', x: maxX, y: maxY, cursor: 'nwse-resize' },
  ];
  if (maxX - minX >= 24) {
    handles.push({ id: 't', x: midX, y: minY, cursor: 'ns-resize' });
    handles.push({ id: 'b', x: midX, y: maxY, cursor: 'ns-resize' });
  }
  if (maxY - minY >= 24) {
    handles.push({ id: 'l', x: minX, y: midY, cursor: 'ew-resize' });
    handles.push({ id: 'r', x: maxX, y: midY, cursor: 'ew-resize' });
  }
  return handles;
}

function hitTestBoxEdgeOrCorner(
  px: number,
  py: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): { handleId: HandleKind; cursor: string } | null {
  const outTol = 8;
  const cornerTol = 10;
  const inPadX = Math.min(7, Math.max(2, (maxX - minX) * 0.25));
  const inPadY = Math.min(7, Math.max(2, (maxY - minY) * 0.25));

  if (Math.hypot(px - minX, py - minY) <= cornerTol) return { handleId: 'tl', cursor: 'nwse-resize' };
  if (Math.hypot(px - maxX, py - minY) <= cornerTol) return { handleId: 'tr', cursor: 'nesw-resize' };
  if (Math.hypot(px - minX, py - maxY) <= cornerTol) return { handleId: 'bl', cursor: 'nesw-resize' };
  if (Math.hypot(px - maxX, py - maxY) <= cornerTol) return { handleId: 'br', cursor: 'nwse-resize' };

  const withinX = px >= minX - outTol && px <= maxX + outTol;
  const withinY = py >= minY - outTol && py <= maxY + outTol;

  const onTop = withinX && py >= minY - outTol && py <= minY + inPadY;
  const onBottom = withinX && py >= maxY - inPadY && py <= maxY + outTol;
  const onLeft = withinY && px >= minX - outTol && px <= minX + inPadX;
  const onRight = withinY && px >= maxX - inPadX && px <= maxX + outTol;

  if (onTop && onLeft) return { handleId: 'tl', cursor: 'nwse-resize' };
  if (onTop && onRight) return { handleId: 'tr', cursor: 'nesw-resize' };
  if (onBottom && onLeft) return { handleId: 'bl', cursor: 'nesw-resize' };
  if (onBottom && onRight) return { handleId: 'br', cursor: 'nwse-resize' };

  if (onTop) return { handleId: 't', cursor: 'ns-resize' };
  if (onBottom) return { handleId: 'b', cursor: 'ns-resize' };
  if (onLeft) return { handleId: 'l', cursor: 'ew-resize' };
  if (onRight) return { handleId: 'r', cursor: 'ew-resize' };

  return null;
}

export function getDrawingHandles(
  drawing: ChartDrawing,
  conv: CoordConverter
): DrawingHandle[] {
  const { timeToX, priceToY, plotW, plotH } = conv;

  if (drawing.type === 'hline' && drawing.points[0]) {
    const y = priceToY(drawing.points[0].price);
    if (y === null) return [];
    return [{ id: 'center', x: Math.max(40, plotW * 0.5), y, cursor: 'ns-resize' }];
  }

  if (drawing.type === 'vline' && drawing.points[0]) {
    const x = timeToX(drawing.points[0].time);
    if (x === null) return [];
    return [{ id: 'center', x, y: Math.max(40, plotH * 0.5), cursor: 'ew-resize' }];
  }

  if (drawing.type === 'hsegment' && drawing.points.length >= 2) {
    const x0 = timeToX(drawing.points[0].time);
    const x1 = timeToX(drawing.points[1].time);
    const y = priceToY(drawing.points[0].price);
    const out: DrawingHandle[] = [];
    if (x0 !== null && y !== null) out.push({ id: 'p0', x: x0, y, cursor: 'ew-resize' });
    if (x1 !== null && y !== null) out.push({ id: 'p1', x: x1, y, cursor: 'ew-resize' });
    return out;
  }

  if (
    (drawing.type === 'trendline' || drawing.type === 'ray') &&
    drawing.points.length >= 2
  ) {
    const x0 = timeToX(drawing.points[0].time);
    const y0 = priceToY(drawing.points[0].price);
    const x1 = timeToX(drawing.points[1].time);
    const y1 = priceToY(drawing.points[1].price);
    const cursor =
      x0 !== null && y0 !== null && x1 !== null && y1 !== null
        ? getSegmentEndpointCursor(x0, y0, x1, y1)
        : 'nwse-resize';
    const out: DrawingHandle[] = [];
    if (x0 !== null && y0 !== null) out.push({ id: 'p0', x: x0, y: y0, cursor });
    if (x1 !== null && y1 !== null) out.push({ id: 'p1', x: x1, y: y1, cursor });
    return out;
  }

  if ((drawing.type === 'elliott' || drawing.type === 'polyline') && drawing.points.length >= 2) {
    const coords = drawing.points.map((pt) => ({
      x: timeToX(pt.time),
      y: priceToY(pt.price),
    }));
    const out: DrawingHandle[] = [];
    coords.forEach((c, idx) => {
      if (c.x === null || c.y === null) return;
      const neighbor =
        idx < coords.length - 1 && coords[idx + 1].x !== null && coords[idx + 1].y !== null
          ? coords[idx + 1]
          : idx > 0 && coords[idx - 1].x !== null && coords[idx - 1].y !== null
          ? coords[idx - 1]
          : null;
      const cursor =
        neighbor && neighbor.x !== null && neighbor.y !== null
          ? getSegmentEndpointCursor(c.x, c.y, neighbor.x, neighbor.y)
          : 'nwse-resize';
      out.push({ id: `p${idx}`, x: c.x, y: c.y, cursor });
    });
    return out;
  }

  if ((drawing.type === 'rect' || drawing.type === 'measure') && drawing.points.length >= 2) {
    const x0 = timeToX(drawing.points[0].time);
    const y0 = priceToY(drawing.points[0].price);
    const x1 = timeToX(drawing.points[1].time);
    const y1 = priceToY(drawing.points[1].price);
    if (x0 === null || y0 === null || x1 === null || y1 === null) return [];
    return buildBoxHandles(
      Math.min(x0, x1),
      Math.max(x0, x1),
      Math.min(y0, y1),
      Math.max(y0, y1)
    );
  }

  if (drawing.type === 'fib' && drawing.points.length >= 2) {
    const x0 = timeToX(drawing.points[0].time);
    const y0 = priceToY(drawing.points[0].price);
    const x1 = timeToX(drawing.points[1].time);
    const y1 = priceToY(drawing.points[1].price);
    if (x0 === null || y0 === null || x1 === null || y1 === null) return [];

    const leftX = Math.min(x0, x1);
    const rightX = Math.max(Math.max(x0, x1), leftX + 90);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    return buildBoxHandles(leftX, rightX, minY, maxY);
  }

  if (drawing.type === 'brush' && drawing.points.length >= 2) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of drawing.points) {
      const x = timeToX(p.time);
      const y = priceToY(p.price);
      if (x === null || y === null) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (!Number.isFinite(minX)) return [];
    return buildBoxHandles(minX, maxX, minY, maxY);
  }

  if ((drawing.type === 'long' || drawing.type === 'short') && drawing.points.length >= 3) {
    const x0 = timeToX(drawing.points[0].time);
    const yEntry = priceToY(drawing.points[0].price);
    const x1 = timeToX(drawing.points[1].time);
    const yTp = priceToY(drawing.points[1].price);
    const ySl = priceToY(drawing.points[2].price);
    if (x0 === null || yEntry === null || x1 === null || yTp === null || ySl === null) return [];
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(yEntry, yTp, ySl);
    const maxY = Math.max(yEntry, yTp, ySl);
    const midX = (minX + maxX) / 2;
    return [
      ...buildBoxHandles(minX, maxX, minY, maxY),
      { id: 'p0', x: midX, y: yEntry, cursor: 'ns-resize' },
    ];
  }

  return [];
}

function hitTestDrawingEdgeOrHandle(
  px: number,
  py: number,
  d: ChartDrawing,
  conv: CoordConverter,
  isSelected: boolean
): HitResult | null {
  const { timeToX, priceToY } = conv;
  const endpointRadius = 11;

  if (d.type === 'hsegment' && d.points.length >= 2) {
    const x0 = timeToX(d.points[0].time);
    const x1 = timeToX(d.points[1].time);
    const y = priceToY(d.points[0].price);
    if (y !== null) {
      if (x0 !== null && Math.hypot(px - x0, py - y) <= endpointRadius) {
        return { drawing: d, kind: 'handle', handleId: 'p0', cursor: 'ew-resize' };
      }
      if (x1 !== null && Math.hypot(px - x1, py - y) <= endpointRadius) {
        return { drawing: d, kind: 'handle', handleId: 'p1', cursor: 'ew-resize' };
      }
    }
    return null;
  }

  if ((d.type === 'trendline' || d.type === 'ray') && d.points.length >= 2) {
    const x0 = timeToX(d.points[0].time);
    const y0 = priceToY(d.points[0].price);
    const x1 = timeToX(d.points[1].time);
    const y1 = priceToY(d.points[1].price);
    const cursor =
      x0 !== null && y0 !== null && x1 !== null && y1 !== null
        ? getSegmentEndpointCursor(x0, y0, x1, y1)
        : 'nwse-resize';
    if (x0 !== null && y0 !== null && Math.hypot(px - x0, py - y0) <= endpointRadius) {
      return { drawing: d, kind: 'handle', handleId: 'p0', cursor };
    }
    if (x1 !== null && y1 !== null && Math.hypot(px - x1, py - y1) <= endpointRadius) {
      return { drawing: d, kind: 'handle', handleId: 'p1', cursor };
    }
    return null;
  }

  if ((d.type === 'elliott' || d.type === 'polyline') && d.points.length >= 2) {
    const coords = d.points.map((pt) => ({
      x: timeToX(pt.time),
      y: priceToY(pt.price),
    }));
    for (let idx = 0; idx < coords.length; idx++) {
      const c = coords[idx];
      if (c.x === null || c.y === null) continue;
      if (Math.hypot(px - c.x, py - c.y) <= endpointRadius) {
        const neighbor =
          idx < coords.length - 1 && coords[idx + 1].x !== null && coords[idx + 1].y !== null
            ? coords[idx + 1]
            : idx > 0 && coords[idx - 1].x !== null && coords[idx - 1].y !== null
            ? coords[idx - 1]
            : null;
        const cursor =
          neighbor && neighbor.x !== null && neighbor.y !== null
            ? getSegmentEndpointCursor(c.x, c.y, neighbor.x, neighbor.y)
            : 'nwse-resize';
        return { drawing: d, kind: 'handle', handleId: `p${idx}`, cursor };
      }
    }
    return null;
  }

  if ((d.type === 'rect' || d.type === 'measure') && d.points.length >= 2) {
    const x0 = timeToX(d.points[0].time);
    const y0 = priceToY(d.points[0].price);
    const x1 = timeToX(d.points[1].time);
    const y1 = priceToY(d.points[1].price);
    if (x0 === null || y0 === null || x1 === null || y1 === null) return null;
    const edgeHit = hitTestBoxEdgeOrCorner(
      px,
      py,
      Math.min(x0, x1),
      Math.max(x0, x1),
      Math.min(y0, y1),
      Math.max(y0, y1)
    );
    if (edgeHit) {
      return {
        drawing: d,
        kind: 'handle',
        handleId: edgeHit.handleId,
        cursor: edgeHit.cursor,
      };
    }
    return null;
  }

  if (d.type === 'fib' && d.points.length >= 2) {
    const x0 = timeToX(d.points[0].time);
    const y0 = priceToY(d.points[0].price);
    const x1 = timeToX(d.points[1].time);
    const y1 = priceToY(d.points[1].price);
    if (x0 === null || y0 === null || x1 === null || y1 === null) return null;
    const leftX = Math.min(x0, x1);
    const rightX = Math.max(Math.max(x0, x1), leftX + 90);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const edgeHit = hitTestBoxEdgeOrCorner(px, py, leftX, rightX, minY, maxY);
    if (edgeHit) {
      return {
        drawing: d,
        kind: 'handle',
        handleId: edgeHit.handleId,
        cursor: edgeHit.cursor,
      };
    }
    return null;
  }

  if ((d.type === 'long' || d.type === 'short') && d.points.length >= 3) {
    const x0 = timeToX(d.points[0].time);
    const yEntry = priceToY(d.points[0].price);
    const x1 = timeToX(d.points[1].time);
    const yTp = priceToY(d.points[1].price);
    const ySl = priceToY(d.points[2].price);
    if (x0 === null || yEntry === null || x1 === null || yTp === null || ySl === null) return null;
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(yEntry, yTp, ySl);
    const maxY = Math.max(yEntry, yTp, ySl);
    const edgeHit = hitTestBoxEdgeOrCorner(px, py, minX, maxX, minY, maxY);
    if (edgeHit) {
      return {
        drawing: d,
        kind: 'handle',
        handleId: edgeHit.handleId,
        cursor: edgeHit.cursor,
      };
    }
    const midX = (minX + maxX) / 2;
    if (Math.hypot(px - midX, py - yEntry) <= 9) {
      return { drawing: d, kind: 'handle', handleId: 'p0', cursor: 'ns-resize' };
    }
    return null;
  }

  if (d.type === 'brush' && d.points.length >= 2 && isSelected) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of d.points) {
      const x = timeToX(p.time);
      const y = priceToY(p.price);
      if (x === null || y === null) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (Number.isFinite(minX)) {
      const edgeHit = hitTestBoxEdgeOrCorner(px, py, minX, maxX, minY, maxY);
      if (edgeHit) {
        return {
          drawing: d,
          kind: 'handle',
          handleId: edgeHit.handleId,
          cursor: edgeHit.cursor,
        };
      }
    }
  }

  return null;
}

export function hitTestDrawings(
  px: number,
  py: number,
  drawings: ChartDrawing[],
  selectedDrawingId: string | null,
  conv: CoordConverter,
  ctx: CanvasRenderingContext2D | null
): HitResult | null {
  const { timeToX, priceToY, plotW, plotH } = conv;
  if (px < 0 || py < 0 || px > plotW || py > plotH) return null;

  // 1. Selected drawing's edges/handles always take priority for resizing
  if (selectedDrawingId) {
    const selected = drawings.find((d) => d.id === selectedDrawingId);
    if (selected) {
      const edgeHit = hitTestDrawingEdgeOrHandle(px, py, selected, conv, true);
      if (edgeHit) return edgeHit;
    }
  }

  const threshold = 9;

  // 2. Hit-test top-most to bottom-most: edges/endpoints -> resize, interior/body -> move
  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i];

    const edgeHit = hitTestDrawingEdgeOrHandle(px, py, d, conv, d.id === selectedDrawingId);
    if (edgeHit) return edgeHit;

    if (d.type === 'hline' && d.points[0]) {
      const y = priceToY(d.points[0].price);
      if (y !== null && Math.abs(py - y) <= threshold) {
        return { drawing: d, kind: 'body', cursor: 'ns-resize' };
      }
    } else if (d.type === 'vline' && d.points[0]) {
      const x = timeToX(d.points[0].time);
      if (x !== null && Math.abs(px - x) <= threshold) {
        return { drawing: d, kind: 'body', cursor: 'ew-resize' };
      }
    } else if (d.type === 'hsegment' && d.points.length >= 2) {
      const x1 = timeToX(d.points[0].time);
      const x2 = timeToX(d.points[1].time);
      const y = priceToY(d.points[0].price);
      if (x1 !== null && x2 !== null && y !== null) {
        if (distToSegment(px, py, x1, y, x2, y) <= threshold) {
          return { drawing: d, kind: 'body', cursor: 'move' };
        }
      }
    } else if ((d.type === 'elliott' || d.type === 'polyline') && d.points.length >= 2) {
      for (let j = 1; j < d.points.length; j++) {
        const x1 = timeToX(d.points[j - 1].time);
        const y1 = priceToY(d.points[j - 1].price);
        const x2 = timeToX(d.points[j].time);
        const y2 = priceToY(d.points[j].price);
        if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
          if (distToSegment(px, py, x1, y1, x2, y2) <= threshold) {
            return { drawing: d, kind: 'body', cursor: 'move' };
          }
        }
      }
    } else if (d.type === 'trendline' && d.points.length >= 2) {
      const x1 = timeToX(d.points[0].time);
      const y1 = priceToY(d.points[0].price);
      const x2 = timeToX(d.points[1].time);
      const y2 = priceToY(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        if (d.extendRight) {
          const dx = x2 - x1;
          const dy = y2 - y1;
          const len = Math.hypot(dx, dy);
          if (len > 0.5) {
            const scale = (plotW + plotH) / len;
            if (distToSegment(px, py, x1, y1, x1 + dx * scale, y1 + dy * scale) <= threshold) {
              return { drawing: d, kind: 'body', cursor: 'move' };
            }
          }
        } else if (distToSegment(px, py, x1, y1, x2, y2) <= threshold) {
          return { drawing: d, kind: 'body', cursor: 'move' };
        }
      }
    } else if (d.type === 'ray' && d.points.length >= 2) {
      const x1 = timeToX(d.points[0].time);
      const y1 = priceToY(d.points[0].price);
      const x2 = timeToX(d.points[1].time);
      const y2 = priceToY(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len > 0.5) {
          const scale = (plotW + plotH) / len;
          if (distToSegment(px, py, x1, y1, x1 + dx * scale, y1 + dy * scale) <= threshold) {
            return { drawing: d, kind: 'body', cursor: 'move' };
          }
        }
      }
    } else if ((d.type === 'rect' || d.type === 'measure') && d.points.length >= 2) {
      const x1 = timeToX(d.points[0].time);
      const y1 = priceToY(d.points[0].price);
      const x2 = timeToX(d.points[1].time);
      const y2 = priceToY(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const minX = Math.min(x1, x2);
        const maxX = Math.max(x1, x2);
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
          return { drawing: d, kind: 'body', cursor: 'move', isInteriorArea: true };
        }
      }
    } else if (d.type === 'fib' && d.points.length >= 2) {
      const x1 = timeToX(d.points[0].time);
      const y1 = priceToY(d.points[0].price);
      const x2 = timeToX(d.points[1].time);
      const y2 = priceToY(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const leftX = Math.min(x1, x2);
        const rightX = Math.max(Math.max(x1, x2), leftX + 90);
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        if (px >= leftX && px <= rightX && py >= minY && py <= maxY) {
          return { drawing: d, kind: 'body', cursor: 'move', isInteriorArea: true };
        }
      }
    } else if (d.type === 'brush' && d.points.length >= 2) {
      for (let j = 1; j < d.points.length; j++) {
        const x1 = timeToX(d.points[j - 1].time);
        const y1 = priceToY(d.points[j - 1].price);
        const x2 = timeToX(d.points[j].time);
        const y2 = priceToY(d.points[j].price);
        if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
          if (distToSegment(px, py, x1, y1, x2, y2) <= threshold) {
            return { drawing: d, kind: 'body', cursor: 'move' };
          }
        }
      }
    } else if ((d.type === 'long' || d.type === 'short') && d.points.length >= 3) {
      const x0 = timeToX(d.points[0].time);
      const yEntry = priceToY(d.points[0].price);
      const x1 = timeToX(d.points[1].time);
      const yTp = priceToY(d.points[1].price);
      const ySl = priceToY(d.points[2].price);
      if (x0 !== null && yEntry !== null && x1 !== null && yTp !== null && ySl !== null) {
        const minX = Math.min(x0, x1);
        const maxX = Math.max(x0, x1);
        const minY = Math.min(yEntry, yTp, ySl);
        const maxY = Math.max(yEntry, yTp, ySl);
        if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
          return { drawing: d, kind: 'body', cursor: 'move', isInteriorArea: true };
        }
      }
    } else if (d.type === 'text' && d.points[0]) {
      const x1 = timeToX(d.points[0].time);
      const y1 = priceToY(d.points[0].price);
      if (x1 !== null && y1 !== null) {
        const { width, height } = getTextBoxDimensions(ctx, d.text ?? '');
        if (
          px >= x1 - 4 &&
          px <= x1 + width + 4 &&
          py >= y1 - height / 2 - 4 &&
          py <= y1 + height / 2 + 4
        ) {
          return { drawing: d, kind: 'body', cursor: 'move' };
        }
      }
    }
  }

  return null;
}

export interface DragSession {
  drawingId: string;
  mode: 'move' | 'handle';
  handleId?: HandleKind;
  originalDrawing: ChartDrawing;
  startPoint: DrawingPoint;
  startLogical: number | null;
  startPx: { x: number; y: number };
  hasMoved: boolean;
}

export function applyDrawingDrag(
  session: DragSession,
  curPoint: DrawingPoint,
  curLogical: number | null,
  conv: CoordConverter,
  shiftKey: boolean
): ChartDrawing {
  const orig = session.originalDrawing;

  if (session.mode === 'move') {
    const dp = curPoint.price - session.startPoint.price;
    const dLogical =
      curLogical !== null && session.startLogical !== null
        ? curLogical - session.startLogical
        : null;
    const dtFallback = curPoint.time - session.startPoint.time;

    const shiftTime = (t: number): number => {
      if (dLogical !== null) {
        const l = conv.timeToLogical(t);
        if (l !== null) {
          const shifted = conv.logicalToTime(l + dLogical);
          if (shifted !== null) return shifted;
        }
      }
      return t + dtFallback;
    };

    if (orig.type === 'hline') {
      return {
        ...orig,
        points: [{ time: orig.points[0].time, price: orig.points[0].price + dp }],
      };
    }
    if (orig.type === 'vline') {
      return {
        ...orig,
        points: [{ time: shiftTime(orig.points[0].time), price: orig.points[0].price }],
      };
    }

    return {
      ...orig,
      points: orig.points.map((pt) => ({
        time: shiftTime(pt.time),
        price: pt.price + dp,
      })),
    };
  }

  // Handle drag (extend / resize / reshape)
  const h = session.handleId;
  if (!h) return orig;

  if (orig.type === 'hline') {
    return {
      ...orig,
      points: [{ time: orig.points[0].time, price: curPoint.price }],
    };
  }

  if (orig.type === 'vline') {
    return {
      ...orig,
      points: [{ time: curPoint.time, price: orig.points[0].price }],
    };
  }

  if (orig.type === 'hsegment' && orig.points.length >= 2) {
    const linePrice = orig.points[0].price;
    const nextPts = [
      { time: orig.points[0].time, price: linePrice },
      { time: orig.points[1].time, price: linePrice },
    ];
    if (h === 'p0') {
      nextPts[0] = { time: curPoint.time, price: linePrice };
    } else if (h === 'p1') {
      nextPts[1] = { time: curPoint.time, price: linePrice };
    }
    return { ...orig, points: nextPts };
  }

  if ((orig.type === 'elliott' || orig.type === 'polyline') && h.startsWith('p')) {
    const idx = Number.parseInt(h.slice(1), 10);
    if (Number.isFinite(idx) && idx >= 0 && idx < orig.points.length) {
      const nextPts = orig.points.map((pt, i) => (i === idx ? curPoint : pt));
      return { ...orig, points: nextPts };
    }
  }

  if ((orig.type === 'trendline' || orig.type === 'ray') && orig.points.length >= 2) {
    const nextPts = [...orig.points];
    if (h === 'p0') {
      const anchor = orig.points[1];
      nextPts[0] = shiftKey ? { time: curPoint.time, price: anchor.price } : curPoint;
    } else if (h === 'p1') {
      const anchor = orig.points[0];
      nextPts[1] = shiftKey ? { time: curPoint.time, price: anchor.price } : curPoint;
    }
    return { ...orig, points: nextPts };
  }

  if (orig.type === 'measure' && orig.points.length >= 2) {
    const p0 = { ...orig.points[0] };
    const p1 = { ...orig.points[1] };
    if (h === 'p0') {
      return {
        ...orig,
        points: [shiftKey ? { time: curPoint.time, price: p1.price } : curPoint, p1],
      };
    }
    if (h === 'p1') {
      return {
        ...orig,
        points: [p0, shiftKey ? { time: curPoint.time, price: p0.price } : curPoint],
      };
    }
    const p0IsLeft = orig.points[0].time <= orig.points[1].time;
    const p0IsTop = orig.points[0].price >= orig.points[1].price;
    if (h === 'tl' || h === 'bl' || h === 'l') {
      if (p0IsLeft) p0.time = curPoint.time;
      else p1.time = curPoint.time;
    }
    if (h === 'tr' || h === 'br' || h === 'r') {
      if (p0IsLeft) p1.time = curPoint.time;
      else p0.time = curPoint.time;
    }
    if (h === 'tl' || h === 'tr' || h === 't') {
      if (p0IsTop) p0.price = curPoint.price;
      else p1.price = curPoint.price;
    }
    if (h === 'bl' || h === 'br' || h === 'b') {
      if (p0IsTop) p1.price = curPoint.price;
      else p0.price = curPoint.price;
    }
    return { ...orig, points: [p0, p1] };
  }

  if (orig.type === 'rect' && orig.points.length >= 2) {
    let leftTime = Math.min(orig.points[0].time, orig.points[1].time);
    let rightTime = Math.max(orig.points[0].time, orig.points[1].time);
    let topPrice = Math.max(orig.points[0].price, orig.points[1].price);
    let bottomPrice = Math.min(orig.points[0].price, orig.points[1].price);

    if (h === 'tl' || h === 'bl' || h === 'l') leftTime = curPoint.time;
    if (h === 'tr' || h === 'br' || h === 'r') rightTime = curPoint.time;
    if (h === 'tl' || h === 'tr' || h === 't') topPrice = curPoint.price;
    if (h === 'bl' || h === 'br' || h === 'b') bottomPrice = curPoint.price;

    return {
      ...orig,
      points: [
        { time: leftTime, price: topPrice },
        { time: rightTime, price: bottomPrice },
      ],
    };
  }

  if (orig.type === 'fib' && orig.points.length >= 2) {
    const p0 = { ...orig.points[0] };
    const p1 = { ...orig.points[1] };

    if (h === 'p0') return { ...orig, points: [curPoint, p1] };
    if (h === 'p1') return { ...orig, points: [p0, curPoint] };

    const p0IsLeft = orig.points[0].time <= orig.points[1].time;
    const p0IsTop = orig.points[0].price >= orig.points[1].price;
    if (h === 'tl' || h === 'bl' || h === 'l') {
      if (p0IsLeft) p0.time = curPoint.time;
      else p1.time = curPoint.time;
    }
    if (h === 'tr' || h === 'br' || h === 'r') {
      if (p0IsLeft) p1.time = curPoint.time;
      else p0.time = curPoint.time;
    }
    if (h === 'tl' || h === 'tr' || h === 't') {
      if (p0IsTop) p0.price = curPoint.price;
      else p1.price = curPoint.price;
    }
    if (h === 'bl' || h === 'br' || h === 'b') {
      if (p0IsTop) p1.price = curPoint.price;
      else p0.price = curPoint.price;
    }
    return { ...orig, points: [p0, p1] };
  }

  if (orig.type === 'brush' && orig.points.length >= 2) {
    const origLogicals = orig.points.map((pt) => conv.timeToLogical(pt.time));
    const validLogicals = origLogicals.filter((l): l is number => l !== null);
    if (validLogicals.length !== orig.points.length) return orig;

    const minL = Math.min(...validLogicals);
    const maxL = Math.max(...validLogicals);
    const minP = Math.min(...orig.points.map((p) => p.price));
    const maxP = Math.max(...orig.points.map((p) => p.price));
    const targetL = curLogical ?? conv.timeToLogical(curPoint.time) ?? maxL;

    let newMinL = minL;
    let newMaxL = maxL;
    let newMinP = minP;
    let newMaxP = maxP;

    if (h === 'tl' || h === 'bl' || h === 'l') newMinL = targetL;
    if (h === 'tr' || h === 'br' || h === 'r') newMaxL = targetL;
    if (h === 'tl' || h === 'tr' || h === 't') newMaxP = curPoint.price;
    if (h === 'bl' || h === 'br' || h === 'b') newMinP = curPoint.price;

    const spanL = maxL - minL;
    const spanP = maxP - minP;

    const scaledPoints: DrawingPoint[] = orig.points.map((pt, idx) => {
      const l = origLogicals[idx]!;
      const normL = spanL > 1e-6 ? (l - minL) / spanL : 0.5;
      const normP = spanP > 1e-9 ? (pt.price - minP) / spanP : 0.5;
      const nextL = newMinL + normL * (newMaxL - newMinL);
      const nextP = newMinP + normP * (newMaxP - newMinP);
      const nextTime = conv.logicalToTime(nextL) ?? pt.time;
      return { time: nextTime, price: nextP };
    });

    return { ...orig, points: scaledPoints };
  }

  if ((orig.type === 'long' || orig.type === 'short') && orig.points.length >= 3) {
    const pEntry = { ...orig.points[0] };
    const pTp = { ...orig.points[1] };
    const pSl = { ...orig.points[2] };
    const isLong = orig.type === 'long';
    const entryIsLeft = orig.points[0].time <= orig.points[1].time;

    if (h === 'p0') {
      if (isLong) {
        pEntry.price = Math.max(pSl.price, Math.min(pTp.price, curPoint.price));
      } else {
        pEntry.price = Math.max(pTp.price, Math.min(pSl.price, curPoint.price));
      }
      return { ...orig, points: [pEntry, pTp, pSl] };
    }
    if (h === 'p1') {
      pTp.price = isLong
        ? Math.max(pEntry.price, curPoint.price)
        : Math.min(pEntry.price, curPoint.price);
      return { ...orig, points: [pEntry, pTp, pSl] };
    }
    if (h === 'p2') {
      pSl.price = isLong
        ? Math.min(pEntry.price, curPoint.price)
        : Math.max(pEntry.price, curPoint.price);
      return { ...orig, points: [pEntry, pTp, pSl] };
    }

    if (h === 'l' || h === 'tl' || h === 'bl') {
      if (entryIsLeft) {
        pEntry.time = curPoint.time;
      } else {
        pTp.time = curPoint.time;
        pSl.time = curPoint.time;
      }
    }
    if (h === 'r' || h === 'tr' || h === 'br') {
      if (entryIsLeft) {
        pTp.time = curPoint.time;
        pSl.time = curPoint.time;
      } else {
        pEntry.time = curPoint.time;
      }
    }
    if (h === 't' || h === 'tl' || h === 'tr') {
      if (isLong) {
        pTp.price = Math.max(pEntry.price, curPoint.price);
      } else {
        pSl.price = Math.max(pEntry.price, curPoint.price);
      }
    }
    if (h === 'b' || h === 'bl' || h === 'br') {
      if (isLong) {
        pSl.price = Math.min(pEntry.price, curPoint.price);
      } else {
        pTp.price = Math.min(pEntry.price, curPoint.price);
      }
    }
    return { ...orig, points: [pEntry, pTp, pSl] };
  }

  return orig;
}

export function renderChartDrawing(
  ctx: CanvasRenderingContext2D,
  item: Pick<
    ChartDrawing,
    'type' | 'points' | 'color' | 'text' | 'lineWidth' | 'lineStyle' | 'extendRight'
  > & { id?: string },
  conv: CoordConverter,
  assetClass: AssetClass,
  symbol: string,
  options: { isSelected: boolean; isHovered: boolean; isPreview: boolean; isLightTheme?: boolean }
) {
  const { timeToX, priceToY, plotW, plotH } = conv;
  const { isSelected, isHovered, isPreview, isLightTheme = false } = options;

  const drawColor =
    isLightTheme && item.color.toUpperCase() === '#E2E8F0' ? '#0F172A' : item.color;

  ctx.save();
  ctx.strokeStyle = drawColor;
  ctx.fillStyle = drawColor;
  const baseWidth = item.lineWidth ?? 1.75;
  ctx.lineWidth = isSelected ? Math.max(baseWidth + 0.5, 2.25) : isHovered ? baseWidth + 0.4 : baseWidth;

  if (isPreview || item.lineStyle === 'dashed') {
    ctx.setLineDash([6, 4]);
  }

  const pts = item.points
    .map((p) => {
      const x = timeToX(p.time);
      const y = priceToY(p.price);
      return { x, y, raw: p };
    })
    .filter((p): p is { x: number; y: number; raw: DrawingPoint } => p.x !== null && p.y !== null);

  if (item.type === 'hline' && item.points[0]) {
    const y = priceToY(item.points[0].price);
    if (y !== null) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
      ctx.stroke();

      const label = formatMarketPrice(item.points[0].price, assetClass, symbol);
      ctx.font = '600 10px JetBrains Mono, monospace';
      const tw = ctx.measureText(label).width + 10;
      ctx.fillStyle = drawColor;
      ctx.fillRect(plotW - tw - 4, y - 9, tw, 17);
      ctx.fillStyle = isLightTheme ? '#FFFFFF' : '#0B0E14';
      ctx.fillText(label, plotW - tw + 1, y + 3);
    }
  } else if (item.type === 'hsegment' && item.points.length >= 2) {
    const x0 = timeToX(item.points[0].time);
    const x1 = timeToX(item.points[1].time);
    const y = priceToY(item.points[0].price);
    if (x0 !== null && x1 !== null && y !== null) {
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();

      if (isSelected || isHovered || isPreview) {
        const label = formatMarketPrice(item.points[0].price, assetClass, symbol);
        ctx.font = '600 10px JetBrains Mono, monospace';
        const tw = ctx.measureText(label).width + 10;
        const bx = Math.min(plotW - tw - 4, Math.max(4, Math.max(x0, x1) + 6));
        ctx.fillStyle = isLightTheme ? 'rgba(255,255,255,0.94)' : 'rgba(15,19,26,0.92)';
        ctx.fillRect(bx, y - 9, tw, 17);
        ctx.strokeStyle = drawColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, y - 9, tw, 17);
        ctx.fillStyle = drawColor;
        ctx.fillText(label, bx + 5, y + 3);
      }
    }
  } else if (item.type === 'vline' && item.points[0]) {
    const x = timeToX(item.points[0].time);
    if (x !== null) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, plotH);
      ctx.stroke();
    }
  } else if (item.type === 'elliott' && pts.length >= 1) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (pts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
    }

    ctx.save();
    ctx.setLineDash([]);
    ctx.font = '600 13px Plus Jakarta Sans, DM Sans, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = drawColor;

    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = i > 0 ? pts[i - 1] : null;
      const next = i < pts.length - 1 ? pts[i + 1] : null;

      let placeAbove = true;
      if (prev && next) {
        // Screen Y grows downward: smaller Y = higher price peak
        placeAbove = cur.y <= prev.y && cur.y <= next.y ? true : cur.y >= prev.y && cur.y >= next.y ? false : cur.y <= prev.y;
      } else if (next) {
        placeAbove = cur.y <= next.y;
      } else if (prev) {
        placeAbove = cur.y <= prev.y;
      }

      const labelY = placeAbove ? Math.max(14, cur.y - 11) : Math.min(plotH - 6, cur.y + 18);
      ctx.fillText(`(${i})`, cur.x, labelY);
    }
    ctx.restore();
  } else if (item.type === 'polyline' && pts.length >= 2) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
  } else if (item.type === 'trendline' && pts.length >= 2) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    if (item.extendRight) {
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      const len = Math.hypot(dx, dy);
      if (len > 0.5) {
        const scale = (plotW + plotH) / len;
        ctx.lineTo(pts[0].x + dx * scale, pts[0].y + dy * scale);
      } else {
        ctx.lineTo(pts[1].x, pts[1].y);
      }
    } else {
      ctx.lineTo(pts[1].x, pts[1].y);
    }
    ctx.stroke();
  } else if (item.type === 'ray' && pts.length >= 2) {
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    const len = Math.hypot(dx, dy);
    if (len > 0.5) {
      const scale = (plotW + plotH) / len;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[0].x + dx * scale, pts[0].y + dy * scale);
      ctx.stroke();
    }
  } else if (item.type === 'rect' && pts.length >= 2) {
    const rx = Math.min(pts[0].x, pts[1].x);
    const ry = Math.min(pts[0].y, pts[1].y);
    const rw = Math.abs(pts[1].x - pts[0].x);
    const rh = Math.abs(pts[1].y - pts[0].y);
    ctx.fillStyle = hexToRgba(item.color, isSelected ? 0.18 : 0.13);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
  } else if (item.type === 'measure' && item.points.length >= 2 && pts.length >= 2) {
    const pA = item.points[0];
    const pB = item.points[1];
    const priceDiff = pB.price - pA.price;
    const isBull = priceDiff >= 0;
    const accent =
      item.color === '#26A69A' || item.color === '#EF5350'
        ? isBull
          ? '#26A69A'
          : '#EF5350'
        : item.color;

    const rx = Math.min(pts[0].x, pts[1].x);
    const ry = Math.min(pts[0].y, pts[1].y);
    const rw = Math.abs(pts[1].x - pts[0].x);
    const rh = Math.abs(pts[1].y - pts[0].y);

    // Translucent range fill + crisp border
    ctx.fillStyle = hexToRgba(accent, isSelected ? 0.19 : 0.13);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = hexToRgba(accent, isSelected ? 0.95 : 0.75);
    ctx.lineWidth = isSelected ? 1.5 : 1;
    ctx.strokeRect(rx, ry, rw, rh);

    // Dashed A -> B direct diagonal
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = isSelected ? 1.75 : 1.35;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.stroke();
    ctx.restore();

    // Directional axis arrows inside the box when wide/tall enough
    ctx.save();
    ctx.strokeStyle = hexToRgba(accent, 0.85);
    ctx.fillStyle = hexToRgba(accent, 0.9);
    ctx.lineWidth = 1.25;
    if (rh >= 16) {
      const midX = (pts[0].x + pts[1].x) / 2;
      ctx.beginPath();
      ctx.moveTo(midX, pts[0].y);
      ctx.lineTo(midX, pts[1].y);
      ctx.stroke();
      const dirY = pts[1].y >= pts[0].y ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(midX, pts[1].y);
      ctx.lineTo(midX - 4, pts[1].y - dirY * 6);
      ctx.lineTo(midX + 4, pts[1].y - dirY * 6);
      ctx.closePath();
      ctx.fill();
    }
    if (rw >= 16) {
      const midY = (pts[0].y + pts[1].y) / 2;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, midY);
      ctx.lineTo(pts[1].x, midY);
      ctx.stroke();
      const dirX = pts[1].x >= pts[0].x ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(pts[1].x, midY);
      ctx.lineTo(pts[1].x - dirX * 6, midY - 4);
      ctx.lineTo(pts[1].x - dirX * 6, midY + 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Pip / price / % / bar / duration callout card
    const pipCfg = getPipConfig(assetClass, symbol, pA.price);
    const pipsDelta = priceDiff / pipCfg.pipSize;
    const pipSign = pipsDelta >= 0 ? '+' : '-';
    const pctDelta = pA.price > 0 ? (priceDiff / pA.price) * 100 : 0;
    const pctSign = pctDelta >= 0 ? '+' : '-';
    const absPriceStr = formatMarketPrice(Math.abs(priceDiff), assetClass, symbol);

    const logA = conv.timeToLogical(pA.time);
    const logB = conv.timeToLogical(pB.time);
    const barCount =
      logA !== null && logB !== null ? Math.max(1, Math.round(Math.abs(logB - logA))) : null;
    const durStr = formatDurationCompact(pB.time - pA.time);

    const line1 = `${pipSign}${Math.abs(pipsDelta).toFixed(pipCfg.decimals)} ${pipCfg.unit} (${pipSign}${absPriceStr} · ${pctSign}${Math.abs(pctDelta).toFixed(2)}%)`;
    const line2 = barCount !== null ? `${barCount} bars · ${durStr}` : durStr;

    ctx.save();
    ctx.font = '600 11px JetBrains Mono, monospace';
    const w1 = ctx.measureText(line1).width;
    ctx.font = '500 10px JetBrains Mono, monospace';
    const w2 = ctx.measureText(line2).width;
    const boxW = Math.ceil(Math.max(w1, w2) + 18);
    const boxH = 38;

    const desiredX = (pts[0].x + pts[1].x) / 2 - boxW / 2;
    const placeBelow = pts[1].y >= pts[0].y;
    const desiredY = placeBelow ? Math.max(pts[0].y, pts[1].y) + 10 : Math.min(pts[0].y, pts[1].y) - boxH - 10;
    const cardX = Math.max(8, Math.min(desiredX, plotW - boxW - 8));
    const cardY = Math.max(8, Math.min(desiredY, plotH - boxH - 8));

    ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.96)' : 'rgba(15, 19, 26, 0.94)';
    ctx.fillRect(cardX, cardY, boxW, boxH);
    ctx.strokeStyle = isSelected ? (isLightTheme ? '#0F172A' : '#FFFFFF') : accent;
    ctx.lineWidth = isSelected ? 1.5 : 1.1;
    ctx.strokeRect(cardX, cardY, boxW, boxH);

    ctx.fillStyle = accent;
    ctx.font = '600 11px JetBrains Mono, monospace';
    ctx.fillText(line1, cardX + 9, cardY + 15);

    ctx.fillStyle = isLightTheme ? '#475569' : '#CBD5E1';
    ctx.font = '500 10px JetBrains Mono, monospace';
    ctx.fillText(line2, cardX + 9, cardY + 30);
    ctx.restore();
  } else if (item.type === 'fib' && item.points.length >= 2 && pts.length >= 2) {
    const leftX = Math.min(pts[0].x, pts[1].x);
    const rightX = Math.max(Math.max(pts[0].x, pts[1].x), leftX + 90);
    const pStart = item.points[0].price;
    const pEnd = item.points[1].price;
    const diff = pEnd - pStart;

    const y382 = priceToY(pEnd - diff * 0.382);
    const y618 = priceToY(pEnd - diff * 0.618);
    if (y382 !== null && y618 !== null) {
      ctx.fillStyle = hexToRgba(drawColor, 0.08);
      ctx.fillRect(leftX, Math.min(y382, y618), rightX - leftX, Math.abs(y618 - y382));
    }

    ctx.font = '500 10px JetBrains Mono, monospace';
    for (const lvl of FIB_LEVELS) {
      const priceAtLvl = pEnd - diff * lvl;
      const y = priceToY(priceAtLvl);
      if (y === null) continue;
      ctx.beginPath();
      ctx.setLineDash(
        item.lineStyle === 'dashed' || (lvl !== 0 && lvl !== 1 && lvl !== 0.5) ? [4, 3] : []
      );
      ctx.moveTo(leftX, y);
      ctx.lineTo(rightX, y);
      ctx.stroke();

      const lbl = `${(lvl * 100).toFixed(1)}% (${formatMarketPrice(priceAtLvl, assetClass, symbol)})`;
      ctx.fillStyle = drawColor;
      ctx.fillText(lbl, leftX + 4, y - 3);
    }
    ctx.setLineDash([]);
  } else if (item.type === 'brush' && pts.length >= 2) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();

    if (isSelected || isHovered) {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = isLightTheme ? 'rgba(15, 23, 42, 0.45)' : 'rgba(255, 255, 255, 0.45)';
      ctx.strokeRect(minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY));
      ctx.restore();
    }
  } else if ((item.type === 'long' || item.type === 'short') && item.points.length >= 3) {
    const x0 = timeToX(item.points[0].time);
    const yEntry = priceToY(item.points[0].price);
    const x1 = timeToX(item.points[1].time);
    const yTp = priceToY(item.points[1].price);
    const ySl = priceToY(item.points[2].price);

    if (x0 !== null && yEntry !== null && x1 !== null && yTp !== null && ySl !== null) {
      const leftX = Math.min(x0, x1);
      const rightX = Math.max(x0, x1);
      const boxW = Math.max(8, rightX - leftX);
      const isLong = item.type === 'long';

      const entryPrice = item.points[0].price;
      const tpPrice = item.points[1].price;
      const slPrice = item.points[2].price;

      const profitColor = '#26A69A';
      const lossColor = '#EF5350';

      // Profit zone (Entry <-> Target)
      const tpTopY = Math.min(yEntry, yTp);
      const tpH = Math.abs(yTp - yEntry);
      ctx.fillStyle = hexToRgba(profitColor, isPreview ? 0.14 : isSelected ? 0.25 : 0.18);
      ctx.fillRect(leftX, tpTopY, boxW, tpH);
      ctx.strokeStyle = hexToRgba(profitColor, isSelected ? 0.95 : 0.72);
      ctx.lineWidth = isSelected ? 1.4 : 1;
      ctx.strokeRect(leftX, tpTopY, boxW, tpH);

      // Loss zone (Entry <-> Stop)
      const slTopY = Math.min(yEntry, ySl);
      const slH = Math.abs(ySl - yEntry);
      ctx.fillStyle = hexToRgba(lossColor, isPreview ? 0.14 : isSelected ? 0.25 : 0.18);
      ctx.fillRect(leftX, slTopY, boxW, slH);
      ctx.strokeStyle = hexToRgba(lossColor, isSelected ? 0.95 : 0.72);
      ctx.lineWidth = isSelected ? 1.4 : 1;
      ctx.strokeRect(leftX, slTopY, boxW, slH);

      // Crisp Entry Baseline
      ctx.save();
      ctx.setLineDash([]);
      ctx.strokeStyle = isLightTheme ? '#0F172A' : '#E2E8F0';
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(leftX, yEntry);
      ctx.lineTo(rightX, yEntry);
      ctx.stroke();

      const pipCfg = getPipConfig(assetClass, symbol, entryPrice);
      const rewardDiff = Math.abs(tpPrice - entryPrice);
      const riskDiff = Math.abs(entryPrice - slPrice);
      const rrRatio = riskDiff > 1e-12 ? rewardDiff / riskDiff : 0;

      const tpPct = entryPrice > 0 ? (rewardDiff / entryPrice) * 100 : 0;
      const slPct = entryPrice > 0 ? (riskDiff / entryPrice) * 100 : 0;
      const tpPips = rewardDiff / pipCfg.pipSize;
      const slPips = riskDiff / pipCfg.pipSize;

      const tpText = `TP ${formatMarketPrice(tpPrice, assetClass, symbol)} (+${tpPips.toFixed(pipCfg.decimals)} ${pipCfg.unit}, +${tpPct.toFixed(2)}%)`;
      const slText = `SL ${formatMarketPrice(slPrice, assetClass, symbol)} (-${slPips.toFixed(pipCfg.decimals)} ${pipCfg.unit}, -${slPct.toFixed(2)}%)`;
      const midText = `${isLong ? 'Long' : 'Short'} · R:R ${rrRatio.toFixed(2)}`;

      ctx.font = '600 10px JetBrains Mono, monospace';
      const drawBadge = (text: string, centerY: number, bg: string, fg: string, borderCol?: string) => {
        const tw = ctx.measureText(text).width + 12;
        const bh = 16;
        const bx = Math.max(4, Math.min(leftX + (boxW - tw) / 2, plotW - tw - 4));
        const by = Math.max(4, Math.min(centerY - bh / 2, plotH - bh - 4));
        ctx.fillStyle = bg;
        ctx.fillRect(bx, by, tw, bh);
        if (borderCol) {
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1;
          ctx.strokeRect(bx, by, tw, bh);
        }
        ctx.fillStyle = fg;
        ctx.fillText(text, bx + 6, by + 11.5);
      };

      if (boxW >= 42 && !isPreview && isHovered) {
        if (tpH >= 18) {
          const tpLabelY = isLong ? yTp + 12 : yTp - 12;
          drawBadge(tpText, tpLabelY, profitColor, '#FFFFFF');
        }
        if (slH >= 18) {
          const slLabelY = isLong ? ySl - 12 : ySl + 12;
          drawBadge(slText, slLabelY, lossColor, '#FFFFFF');
        }
        drawBadge(
          midText,
          yEntry,
          isLightTheme ? 'rgba(255, 255, 255, 0.96)' : 'rgba(15, 19, 26, 0.94)',
          isLightTheme ? '#0F172A' : '#F8FAFC',
          isSelected ? (isLightTheme ? '#0F172A' : '#FFFFFF') : isLightTheme ? '#CBD5E1' : '#334155'
        );
      }
      ctx.restore();
    }
  } else if (item.type === 'text' && pts.length >= 1 && item.text) {
    ctx.font = '600 12px Plus Jakarta Sans, DM Sans, sans-serif';
    const { width: boxW, height: boxH } = getTextBoxDimensions(ctx, item.text);
    ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.95)' : 'rgba(15, 19, 26, 0.92)';
    ctx.fillRect(pts[0].x, pts[0].y - boxH / 2, boxW, boxH);
    ctx.strokeStyle = isSelected
      ? isLightTheme
        ? '#0F172A'
        : '#FFFFFF'
      : isHovered
      ? isLightTheme
        ? '#64748B'
        : '#CBD5E1'
      : drawColor;
    ctx.lineWidth = isSelected ? 1.5 : 1;
    ctx.strokeRect(pts[0].x, pts[0].y - boxH / 2, boxW, boxH);
    ctx.fillStyle = drawColor;
    ctx.fillText(item.text, pts[0].x + 7, pts[0].y + 4);
  }

  // Draw crisp anchor handles on selected, hovered, or preview diagrams
  if ((isSelected || isHovered || isPreview) && item.type !== 'text') {
    ctx.setLineDash([]);
    const handles: DrawingHandle[] = isPreview
      ? (item.type === 'elliott' || item.type === 'polyline' ? pts : pts.slice(0, 2)).map(
          (p, idx) => ({
            id: `p${idx}` as HandleKind,
            x: p.x,
            y: p.y,
            cursor: 'crosshair',
          })
        )
      : getDrawingHandles(
          {
            id: item.id ?? 'preview',
            symbol,
            type: item.type,
            points: item.points,
            color: item.color,
            text: item.text,
            lineWidth: item.lineWidth,
            lineStyle: item.lineStyle,
            extendRight: item.extendRight,
          },
          conv
        );

    const radius = isSelected ? 5 : 3.5;
    for (const h of handles) {
      ctx.beginPath();
      ctx.arc(h.x, h.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isLightTheme
        ? '#FFFFFF'
        : isSelected
        ? '#0F131A'
        : '#1E293B';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isSelected
        ? isLightTheme
          ? '#0F172A'
          : '#FFFFFF'
        : drawColor;
      ctx.stroke();
    }
  }

  ctx.restore();
}
