import React from 'react';
import {
  ArrowUpRight,
  Eraser,
  Minus,
  MousePointer2,
  PenTool,
  Ruler,
  SeparatorVertical,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingUp,
  Type,
  Undo2,
} from 'lucide-react';
import { DrawingToolId } from '../types/market';

interface DrawingToolbarProps {
  activeTool: DrawingToolId;
  drawingColor: string;
  hasSelection: boolean;
  drawingCount: number;
  isLightTheme?: boolean;
  onSelectTool: (tool: DrawingToolId) => void;
  onSelectColor: (color: string) => void;
  onDeleteSelected: () => void;
  onUndoLast: () => void;
  onClearAll: () => void;
}

const HorizontalSegmentIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    className={className}
    aria-hidden="true"
  >
    <circle cx="5" cy="12" r="2.2" />
    <line x1="7.2" y1="12" x2="16.8" y2="12" />
    <circle cx="19" cy="12" r="2.2" />
  </svg>
);

const ElliottWaveIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <polyline points="3 18 7 8 11 15 15.5 5 18.5 13 21.5 7" />
  </svg>
);

const PolylinePathIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <polyline points="4 17 9 9 15 14 20 6" />
    <circle cx="4" cy="17" r="1.5" fill="currentColor" />
    <circle cx="9" cy="9" r="1.5" fill="currentColor" />
    <circle cx="15" cy="14" r="1.5" fill="currentColor" />
    <circle cx="20" cy="6" r="1.5" fill="currentColor" />
  </svg>
);

const TOOLS: {
  id: DrawingToolId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'cursor', label: 'Cursor / Select & Edit (Esc)', icon: MousePointer2 },
  { id: 'measure', label: 'Measure Pips & Price Range (A → B)', icon: Ruler },
  { id: 'trendline', label: 'Line A → B (drag or 2 clicks)', icon: TrendingUp },
  {
    id: 'hsegment',
    label: 'Horizontal Line A → B (bounded, not whole chart)',
    icon: HorizontalSegmentIcon,
  },
  { id: 'ray', label: 'Extended Ray (drag or 2 clicks)', icon: ArrowUpRight },
  { id: 'hline', label: 'Full Horizontal Line (spans whole chart)', icon: Minus },
  { id: 'vline', label: 'Vertical Line (click)', icon: SeparatorVertical },
  {
    id: 'elliott',
    label: 'Elliott Impulse Wave (0)-(1)-(2)-(3)-(4)-(5)',
    icon: ElliottWaveIcon,
  },
  {
    id: 'polyline',
    label: 'Multi-Point Path (click vertices, double-click/Enter to finish)',
    icon: PolylinePathIcon,
  },
  { id: 'fib', label: 'Fibonacci Retracement (drag or 2 clicks)', icon: SlidersHorizontal },
  { id: 'rect', label: 'Rectangle Zone (drag or 2 clicks)', icon: Square },
  { id: 'brush', label: 'Freehand Brush (drag)', icon: PenTool },
  { id: 'text', label: 'Text Note (double-click to edit)', icon: Type },
];

const COLORS: { hex: string; name: string }[] = [
  { hex: '#26A69A', name: 'Teal' },
  { hex: '#2563EB', name: 'TradingView Blue' },
  { hex: '#F59E0B', name: 'Amber' },
  { hex: '#EF5350', name: 'Coral Red' },
  { hex: '#E2E8F0', name: 'Slate / Contrast' },
];

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  drawingColor,
  hasSelection,
  drawingCount,
  isLightTheme = false,
  onSelectTool,
  onSelectColor,
  onDeleteSelected,
  onUndoLast,
  onClearAll,
}) => {
  return (
    <aside
      aria-label="Chart drawing tools"
      className={`flex w-11 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r py-2 select-none ${
        isLightTheme
          ? 'border-slate-200 bg-slate-50'
          : 'border-[#2A2E39] bg-[#131722]'
      }`}
    >
      {TOOLS.map((tool) => {
        const Icon = tool.icon;
        const active = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            onClick={() => onSelectTool(tool.id)}
            title={tool.label}
            aria-label={tool.label}
            className={`flex h-7.5 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
              active
                ? isLightTheme
                  ? 'border-teal-500 bg-teal-50 text-teal-700'
                  : 'border-teal-500/60 bg-teal-500/20 text-teal-300'
                : isLightTheme
                ? 'border-transparent text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                : 'border-transparent text-slate-400 hover:bg-[#1E222D] hover:text-slate-100'
            }`}
          >
            <Icon className="h-4 w-4" />
          </button>
        );
      })}

      <div
        className={`my-1 h-px w-6 shrink-0 ${
          isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'
        }`}
      />

      {/* Stroke Color Swatches */}
      <div className="flex flex-col items-center gap-1.5 py-0.5">
        {COLORS.map((c) => {
          const active = drawingColor === c.hex;
          const swatchBg = isLightTheme && c.hex === '#E2E8F0' ? '#0F172A' : c.hex;
          return (
            <button
              key={c.hex}
              type="button"
              onClick={() => onSelectColor(c.hex)}
              title={`Stroke: ${c.name}`}
              aria-label={`Select ${c.name} color`}
              className={`h-3.5 w-3.5 rounded-full transition-transform ${
                active
                  ? isLightTheme
                    ? 'scale-125 ring-2 ring-slate-900 ring-offset-1 ring-offset-slate-50'
                    : 'scale-125 ring-2 ring-white ring-offset-1 ring-offset-[#131722]'
                  : 'opacity-80 hover:opacity-100'
              }`}
              style={{ backgroundColor: swatchBg }}
            />
          );
        })}
      </div>

      {/* Bottom Editing Actions */}
      <div className="mt-auto flex flex-col items-center gap-0.5 pt-2">
        <div
          className={`mb-1 h-px w-6 ${
            isLightTheme ? 'bg-slate-200' : 'bg-[#2A2E39]'
          }`}
        />
        <button
          type="button"
          onClick={onDeleteSelected}
          disabled={!hasSelection}
          title="Delete selected drawing (Del)"
          aria-label="Delete selected drawing"
          className={`flex h-7.5 w-8 items-center justify-center rounded-md transition-colors ${
            hasSelection
              ? 'text-red-500 hover:bg-red-500/15'
              : isLightTheme
              ? 'cursor-not-allowed text-slate-300'
              : 'cursor-not-allowed text-slate-600'
          }`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onUndoLast}
          disabled={drawingCount === 0}
          title="Undo last drawing"
          aria-label="Undo last drawing"
          className={`flex h-7.5 w-8 items-center justify-center rounded-md transition-colors ${
            drawingCount > 0
              ? isLightTheme
                ? 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                : 'text-slate-400 hover:bg-[#1E222D] hover:text-slate-100'
              : isLightTheme
              ? 'cursor-not-allowed text-slate-300'
              : 'cursor-not-allowed text-slate-600'
          }`}
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onClearAll}
          disabled={drawingCount === 0}
          title="Clear all drawings on this symbol"
          aria-label="Clear all drawings on this symbol"
          className={`flex h-7.5 w-8 items-center justify-center rounded-md transition-colors ${
            drawingCount > 0
              ? isLightTheme
                ? 'text-slate-600 hover:bg-red-500/10 hover:text-red-600'
                : 'text-slate-400 hover:bg-red-500/15 hover:text-red-300'
              : isLightTheme
              ? 'cursor-not-allowed text-slate-300'
              : 'cursor-not-allowed text-slate-600'
          }`}
        >
          <Eraser className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
};
