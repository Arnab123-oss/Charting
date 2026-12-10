import React from 'react';
import {
  ArrowUpRight,
  Eraser,
  Minus,
  MousePointer2,
  PenTool,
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
  onSelectTool: (tool: DrawingToolId) => void;
  onSelectColor: (color: string) => void;
  onDeleteSelected: () => void;
  onUndoLast: () => void;
  onClearAll: () => void;
}

const TOOLS: { id: DrawingToolId; label: string; icon: typeof MousePointer2 }[] = [
  { id: 'cursor', label: 'Cursor / Select & Edit (Esc)', icon: MousePointer2 },
  { id: 'trendline', label: 'Trend Line (drag or 2 clicks)', icon: TrendingUp },
  { id: 'ray', label: 'Extended Ray (drag or 2 clicks)', icon: ArrowUpRight },
  { id: 'hline', label: 'Horizontal Line (click)', icon: Minus },
  { id: 'vline', label: 'Vertical Line (click)', icon: SeparatorVertical },
  { id: 'fib', label: 'Fibonacci Retracement (drag or 2 clicks)', icon: SlidersHorizontal },
  { id: 'rect', label: 'Rectangle Zone (drag or 2 clicks)', icon: Square },
  { id: 'brush', label: 'Freehand Brush (drag)', icon: PenTool },
  { id: 'text', label: 'Text Note (double-click to edit)', icon: Type },
];

const COLORS: { hex: string; name: string }[] = [
  { hex: '#26A69A', name: 'Teal' },
  { hex: '#F59E0B', name: 'Amber' },
  { hex: '#38BDF8', name: 'Sky' },
  { hex: '#EF5350', name: 'Coral Red' },
  { hex: '#E2E8F0', name: 'White' },
];

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  drawingColor,
  hasSelection,
  drawingCount,
  onSelectTool,
  onSelectColor,
  onDeleteSelected,
  onUndoLast,
  onClearAll,
}) => {
  return (
    <aside
      aria-label="Chart drawing tools"
      className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-[#2A2E39] bg-[#131722] py-2 select-none"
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
            className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
              active
                ? 'border-teal-500/60 bg-teal-500/20 text-teal-300'
                : 'border-transparent text-slate-400 hover:bg-[#1E222D] hover:text-slate-100'
            }`}
          >
            <Icon className="h-4 w-4" />
          </button>
        );
      })}

      <div className="my-1.5 h-px w-6 bg-[#2A2E39]" />

      {/* Stroke Color Swatches */}
      <div className="flex flex-col items-center gap-1.5 py-0.5">
        {COLORS.map((c) => {
          const active = drawingColor === c.hex;
          return (
            <button
              key={c.hex}
              type="button"
              onClick={() => onSelectColor(c.hex)}
              title={`Stroke: ${c.name}`}
              aria-label={`Select ${c.name} color`}
              className={`h-3.5 w-3.5 rounded-full transition-transform ${
                active ? 'scale-125 ring-2 ring-white ring-offset-1 ring-offset-[#131722]' : 'opacity-80 hover:opacity-100'
              }`}
              style={{ backgroundColor: c.hex }}
            />
          );
        })}
      </div>

      {/* Bottom Editing Actions */}
      <div className="mt-auto flex flex-col items-center gap-1 pt-2">
        <div className="mb-1 h-px w-6 bg-[#2A2E39]" />
        <button
          type="button"
          onClick={onDeleteSelected}
          disabled={!hasSelection}
          title="Delete selected drawing (Del)"
          aria-label="Delete selected drawing"
          className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
            hasSelection
              ? 'text-red-400 hover:bg-red-500/15 hover:text-red-300'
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
          className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
            drawingCount > 0
              ? 'text-slate-400 hover:bg-[#1E222D] hover:text-slate-100'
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
          className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
            drawingCount > 0
              ? 'text-slate-400 hover:bg-red-500/15 hover:text-red-300'
              : 'cursor-not-allowed text-slate-600'
          }`}
        >
          <Eraser className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
};
