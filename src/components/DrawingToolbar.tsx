import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Eraser,
  Minus,
  MousePointer2,
  Palette,
  PenTool,
  Redo2,
  Ruler,
  SeparatorVertical,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { DrawingToolId } from '../types/market';

interface DrawingToolbarProps {
  activeTool: DrawingToolId;
  drawingColor: string;
  hasSelection: boolean;
  drawingCount: number;
  canUndo?: boolean;
  canRedo?: boolean;
  isLightTheme?: boolean;
  onSelectTool: (tool: DrawingToolId) => void;
  onSelectColor: (color: string) => void;
  onDeleteSelected: () => void;
  onUndoLast: () => void;
  onRedo?: () => void;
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

const LongPositionIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="4" y="4" width="16" height="9" rx="1" fill="#26A69A" fillOpacity="0.24" stroke="#26A69A" />
    <rect x="4" y="13" width="16" height="6" rx="1" fill="#EF5350" fillOpacity="0.22" stroke="#EF5350" />
    <line x1="3" y1="13" x2="21" y2="13" stroke="currentColor" strokeWidth="1.7" />
    <path d="M12 10V6.5M12 6.5l-2 2M12 6.5l2 2" stroke="#26A69A" strokeWidth="1.6" />
  </svg>
);

const ShortPositionIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="4" y="5" width="16" height="6" rx="1" fill="#EF5350" fillOpacity="0.22" stroke="#EF5350" />
    <rect x="4" y="11" width="16" height="9" rx="1" fill="#26A69A" fillOpacity="0.24" stroke="#26A69A" />
    <line x1="3" y1="11" x2="21" y2="11" stroke="currentColor" strokeWidth="1.7" />
    <path d="M12 14v3.5M12 17.5l-2-2M12 17.5l2-2" stroke="#EF5350" strokeWidth="1.6" />
  </svg>
);

const RotatedRectangleIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <polygon points="4 13 13 4 20 11 11 20" />
    <circle cx="4" cy="13" r="1.5" fill="currentColor" />
    <circle cx="13" cy="4" r="1.5" fill="currentColor" />
    <circle cx="20" cy="11" r="1.5" fill="currentColor" />
    <circle cx="11" cy="20" r="1.5" fill="currentColor" />
  </svg>
);

const CircleToolIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    className={className}
    aria-hidden="true"
  >
    <circle cx="11.5" cy="12" r="7.2" />
    <circle cx="11.5" cy="12" r="1.6" />
    <circle cx="18.7" cy="12" r="1.6" fill="currentColor" />
  </svg>
);

interface ToolOption {
  id: DrawingToolId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const LINE_GROUP_TOOLS: ToolOption[] = [
  {
    id: 'hsegment',
    label: 'Horizontal Line A → B (bounded, not whole chart)',
    shortLabel: 'Horizontal Line A → B',
    icon: HorizontalSegmentIcon,
  },
  {
    id: 'hline',
    label: 'Full Horizontal Line (spans whole chart)',
    shortLabel: 'Full Horizontal Line',
    icon: Minus,
  },
  {
    id: 'vline',
    label: 'Vertical Line (click)',
    shortLabel: 'Vertical Line',
    icon: SeparatorVertical,
  },
];

const WAVE_GROUP_TOOLS: ToolOption[] = [
  {
    id: 'elliott',
    label: 'Elliott Impulse Wave (0)-(1)-(2)-(3)-(4)-(5)',
    shortLabel: 'Elliott Wave (0-5)',
    icon: ElliottWaveIcon,
  },
  {
    id: 'polyline',
    label: 'Multi-Point Path (click vertices, double-click/Enter to finish)',
    shortLabel: 'Multi-Point Wave / Path',
    icon: PolylinePathIcon,
  },
];

const STANDALONE_TOP_TOOLS: ToolOption[] = [
  {
    id: 'cursor',
    label: 'Cursor / Select & Edit (Esc)',
    shortLabel: 'Cursor',
    icon: MousePointer2,
  },
  {
    id: 'measure',
    label: 'Measure Pips & Price Range (A → B)',
    shortLabel: 'Measure Pips',
    icon: Ruler,
  },
];

const POSITION_TOOLS: ToolOption[] = [
  {
    id: 'long',
    label: 'Long Position (click to place R:R target & stop)',
    shortLabel: 'Long Position',
    icon: LongPositionIcon,
  },
  {
    id: 'short',
    label: 'Short Position (click to place R:R target & stop)',
    shortLabel: 'Short Position',
    icon: ShortPositionIcon,
  },
];

const SHAPE_GROUP_TOOLS: ToolOption[] = [
  {
    id: 'rect',
    label: 'Rectangle Zone (drag or 2 clicks)',
    shortLabel: 'Rectangle',
    icon: Square,
  },
  {
    id: 'rotated_rect',
    label: 'Rotated Rectangle (draw baseline A → B, then width C)',
    shortLabel: 'Rotated rectangle',
    icon: RotatedRectangleIcon,
  },
  {
    id: 'circle',
    label: 'Circle (click center & drag radius)',
    shortLabel: 'Circle',
    icon: CircleToolIcon,
  },
];

const STANDALONE_BOTTOM_TOOLS: ToolOption[] = [
  {
    id: 'fib',
    label: 'Fibonacci Retracement (drag or 2 clicks)',
    shortLabel: 'Fibonacci',
    icon: SlidersHorizontal,
  },
  {
    id: 'brush',
    label: 'Freehand Brush (drag)',
    shortLabel: 'Brush',
    icon: PenTool,
  },
  {
    id: 'text',
    label: 'Text Note (double-click to edit)',
    shortLabel: 'Text Note',
    icon: Type,
  },
];

const PALETTE_COLORS: { hex: string; name: string }[] = [
  { hex: '#26A69A', name: 'Teal' },
  { hex: '#10B981', name: 'Emerald' },
  { hex: '#38BDF8', name: 'Sky Blue' },
  { hex: '#2563EB', name: 'Royal Blue' },
  { hex: '#8B5CF6', name: 'Violet' },
  { hex: '#F59E0B', name: 'Amber' },
  { hex: '#F97316', name: 'Orange' },
  { hex: '#EF5350', name: 'Coral Red' },
  { hex: '#EC4899', name: 'Pink' },
  { hex: '#EAB308', name: 'Gold' },
  { hex: '#FFFFFF', name: 'White' },
  { hex: '#E2E8F0', name: 'Light Slate' },
  { hex: '#94A3B8', name: 'Steel Gray' },
  { hex: '#334155', name: 'Charcoal' },
  { hex: '#000000', name: 'Black' },
];

function isLightSwatch(hex: string): boolean {
  const clean = hex.trim().replace('#', '');
  if (clean.length !== 6) return false;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.68;
}

type FlyoutGroupId = 'lines' | 'waves' | 'shapes' | 'palette';

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  drawingColor,
  hasSelection,
  drawingCount,
  canUndo,
  canRedo = false,
  isLightTheme = false,
  onSelectTool,
  onSelectColor,
  onDeleteSelected,
  onUndoLast,
  onRedo,
  onClearAll,
}) => {
  const asideRef = useRef<HTMLElement>(null);
  const linesRowRef = useRef<HTMLDivElement>(null);
  const wavesRowRef = useRef<HTMLDivElement>(null);
  const shapesRowRef = useRef<HTMLDivElement>(null);
  const paletteBtnRef = useRef<HTMLButtonElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);

  const [lastLineTool, setLastLineTool] = useState<DrawingToolId>('hsegment');
  const [lastWaveTool, setLastWaveTool] = useState<DrawingToolId>('elliott');
  const [lastShapeTool, setLastShapeTool] = useState<DrawingToolId>('rect');
  const [openFlyout, setOpenFlyout] = useState<{
    group: FlyoutGroupId;
    top: number;
  } | null>(null);

  useEffect(() => {
    if (LINE_GROUP_TOOLS.some((t) => t.id === activeTool)) {
      setLastLineTool(activeTool);
    } else if (WAVE_GROUP_TOOLS.some((t) => t.id === activeTool)) {
      setLastWaveTool(activeTool);
    } else if (SHAPE_GROUP_TOOLS.some((t) => t.id === activeTool)) {
      setLastShapeTool(activeTool);
    }
  }, [activeTool]);

  useEffect(() => {
    if (!openFlyout) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        flyoutRef.current?.contains(target) ||
        linesRowRef.current?.contains(target) ||
        wavesRowRef.current?.contains(target) ||
        shapesRowRef.current?.contains(target) ||
        paletteBtnRef.current?.contains(target)
      ) {
        return;
      }
      setOpenFlyout(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenFlyout(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openFlyout]);

  const toggleFlyout = (group: FlyoutGroupId, anchorEl: HTMLElement | null) => {
    if (openFlyout?.group === group) {
      setOpenFlyout(null);
      return;
    }
    const asideRect = asideRef.current?.getBoundingClientRect();
    const anchorRect = anchorEl?.getBoundingClientRect();
    const rawTop = asideRect && anchorRect ? anchorRect.top - asideRect.top : 64;
    const maxTop = asideRect ? Math.max(8, asideRect.height - (group === 'palette' ? 210 : 150)) : rawTop;
    const top = Math.max(4, Math.min(rawTop, maxTop));
    setOpenFlyout({ group, top });
  };

  const renderGroupedButton = (
    group: 'lines' | 'waves' | 'shapes',
    tools: ToolOption[],
    lastSelectedId: DrawingToolId,
    rowRef: React.RefObject<HTMLDivElement | null>,
    groupTitle: string
  ) => {
    const currentTool = tools.find((t) => t.id === lastSelectedId) ?? tools[0];
    const CurrentIcon = currentTool.icon;
    const isGroupActive = tools.some((t) => t.id === activeTool);
    const isMenuOpen = openFlyout?.group === group;

    return (
      <div
        ref={rowRef}
        className={`flex h-7.5 w-9.5 shrink-0 items-stretch overflow-hidden rounded-md border transition-colors ${
          isGroupActive
            ? isLightTheme
              ? 'border-teal-500 bg-teal-50 text-teal-700'
              : 'border-teal-500/60 bg-teal-500/20 text-teal-300'
            : isMenuOpen
            ? isLightTheme
              ? 'border-slate-300 bg-slate-200/80 text-slate-900'
              : 'border-slate-600 bg-[#1E222D] text-white'
            : isLightTheme
            ? 'border-transparent text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            : 'border-transparent text-slate-400 hover:bg-[#1E222D] hover:text-slate-100'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            onSelectTool(currentTool.id);
            setOpenFlyout(null);
          }}
          title={currentTool.label}
          aria-label={currentTool.label}
          className="flex flex-1 items-center justify-center focus:outline-none"
        >
          <CurrentIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleFlyout(group, rowRef.current);
          }}
          title={groupTitle}
          aria-label={groupTitle}
          aria-expanded={isMenuOpen}
          aria-haspopup="menu"
          className={`flex w-3 shrink-0 items-center justify-center border-l transition-colors ${
            isGroupActive
              ? isLightTheme
                ? 'border-teal-500/30 hover:bg-teal-100'
                : 'border-teal-500/30 hover:bg-teal-500/25'
              : isLightTheme
              ? 'border-slate-200/70 hover:bg-slate-300/70'
              : 'border-[#2A2E39]/80 hover:bg-[#2A2E39]'
          }`}
        >
          <ChevronRight
            className={`h-2.5 w-2.5 transition-transform ${
              isMenuOpen ? 'rotate-90' : ''
            }`}
          />
        </button>
      </div>
    );
  };

  const flyoutTools =
    openFlyout?.group === 'lines'
      ? LINE_GROUP_TOOLS
      : openFlyout?.group === 'waves'
      ? WAVE_GROUP_TOOLS
      : openFlyout?.group === 'shapes'
      ? SHAPE_GROUP_TOOLS
      : [];

  const activeColorDisplay =
    isLightTheme && drawingColor.toUpperCase() === '#E2E8F0' ? '#0F172A' : drawingColor;

  return (
    <aside
      ref={asideRef}
      aria-label="Chart drawing tools"
      className={`relative flex w-11.5 shrink-0 flex-col border-r select-none ${
        isLightTheme
          ? 'border-slate-200 bg-slate-50'
          : 'border-[#2A2E39] bg-[#131722]'
      }`}
    >
      <div className="toolbar-scroll flex flex-1 flex-col items-center gap-0.5 overflow-x-hidden overflow-y-auto py-2">
        {STANDALONE_TOP_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                onSelectTool(tool.id);
                setOpenFlyout(null);
              }}
              title={tool.label}
              aria-label={tool.label}
              className={`flex h-7.5 w-9.5 shrink-0 items-center justify-center rounded-md border transition-colors ${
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

        {/* Lines Group (side dropdown) */}
        {renderGroupedButton(
          'lines',
          LINE_GROUP_TOOLS,
          lastLineTool,
          linesRowRef,
          'Open all line drawing tools'
        )}

        {/* Waves Group (side dropdown) */}
        {renderGroupedButton(
          'waves',
          WAVE_GROUP_TOOLS,
          lastWaveTool,
          wavesRowRef,
          'Open all wave drawing tools'
        )}

        {/* Long & Short Position Tools */}
        {POSITION_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                onSelectTool(tool.id);
                setOpenFlyout(null);
              }}
              title={tool.label}
              aria-label={tool.label}
              className={`flex h-7.5 w-9.5 shrink-0 items-center justify-center rounded-md border transition-colors ${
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

        {/* Shapes Group (Rectangle, Rotated Rectangle, Circle) */}
        {renderGroupedButton(
          'shapes',
          SHAPE_GROUP_TOOLS,
          lastShapeTool,
          shapesRowRef,
          'Open all shape tools'
        )}

        {STANDALONE_BOTTOM_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                onSelectTool(tool.id);
                setOpenFlyout(null);
              }}
              title={tool.label}
              aria-label={tool.label}
              className={`flex h-7.5 w-9.5 shrink-0 items-center justify-center rounded-md border transition-colors ${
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

        {/* Compact Drawing Color Palette Button */}
        <button
          ref={paletteBtnRef}
          type="button"
          onClick={() => toggleFlyout('palette', paletteBtnRef.current)}
          title={`Drawing Color Palette (${drawingColor.toUpperCase()})`}
          aria-label="Open drawing color palette"
          aria-expanded={openFlyout?.group === 'palette'}
          aria-haspopup="menu"
          className={`flex h-8.5 w-9.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border transition-colors ${
            openFlyout?.group === 'palette'
              ? isLightTheme
                ? 'border-teal-500 bg-teal-50 text-teal-700'
                : 'border-teal-500/60 bg-teal-500/20 text-teal-300'
              : isLightTheme
              ? 'border-transparent text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
              : 'border-transparent text-slate-300 hover:bg-[#1E222D] hover:text-white'
          }`}
        >
          <Palette className="h-3.5 w-3.5" />
          <span
            className={`h-1.5 w-5 rounded-full border ${
              isLightTheme ? 'border-slate-300' : 'border-white/25'
            }`}
            style={{ backgroundColor: activeColorDisplay }}
          />
        </button>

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
            className={`flex h-7.5 w-9.5 items-center justify-center rounded-md transition-colors ${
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
            disabled={!(canUndo ?? drawingCount > 0)}
            title="Undo (Ctrl+Z)"
            aria-label="Undo drawing action"
            className={`flex h-7.5 w-9.5 items-center justify-center rounded-md transition-colors ${
              canUndo ?? drawingCount > 0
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
          {onRedo && (
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
              aria-label="Redo drawing action"
              className={`flex h-7.5 w-9.5 items-center justify-center rounded-md transition-colors ${
                canRedo
                  ? isLightTheme
                    ? 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                    : 'text-slate-400 hover:bg-[#1E222D] hover:text-slate-100'
                  : isLightTheme
                  ? 'cursor-not-allowed text-slate-300'
                  : 'cursor-not-allowed text-slate-600'
              }`}
            >
              <Redo2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClearAll}
            disabled={drawingCount === 0}
            title="Clear all drawings on this symbol"
            aria-label="Clear all drawings on this symbol"
            className={`flex h-7.5 w-9.5 items-center justify-center rounded-md transition-colors ${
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
      </div>

      {/* Side Flyout for Lines / Waves / Color Palette */}
      {openFlyout && (
        <div
          ref={flyoutRef}
          role="menu"
          aria-label={
            openFlyout.group === 'lines'
              ? 'Line Drawing Tools'
              : openFlyout.group === 'waves'
              ? 'Wave Drawing Tools'
              : openFlyout.group === 'shapes'
              ? 'Shape Drawing Tools'
              : 'Drawing Color Palette'
          }
          style={{ top: `${openFlyout.top}px` }}
          className={`absolute left-full z-40 ml-1.5 rounded-lg border p-2 shadow-2xl backdrop-blur-sm ${
            openFlyout.group === 'palette' ? 'w-52' : 'w-56 p-1.5'
          } ${
            isLightTheme
              ? 'border-slate-200 bg-white text-slate-800'
              : 'border-[#2A2E39] bg-[#131722] text-slate-100'
          }`}
        >
          {openFlyout.group === 'palette' ? (
            <div>
              <div
                className={`mb-2 flex items-center justify-between px-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                  isLightTheme ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                <span>Color Palette</span>
                <span className="font-mono">{drawingColor.toUpperCase()}</span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {PALETTE_COLORS.map((c) => {
                  const selected = drawingColor.toUpperCase() === c.hex.toUpperCase();
                  const lightSwatch = isLightSwatch(c.hex);
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => {
                        onSelectColor(c.hex);
                        setOpenFlyout(null);
                      }}
                      title={c.name}
                      aria-label={`Select ${c.name} color`}
                      className={`flex h-7 w-7 items-center justify-center rounded-md border transition-transform hover:scale-105 ${
                        selected
                          ? 'ring-2 ring-teal-500 ring-offset-1 ' +
                            (isLightTheme ? 'ring-offset-white' : 'ring-offset-[#131722]')
                          : isLightTheme
                          ? 'border-slate-300'
                          : 'border-white/20'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    >
                      {selected && (
                        <Check
                          className={`h-3.5 w-3.5 ${
                            lightSwatch ? 'text-slate-900' : 'text-white'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <div
                className={`mt-2.5 flex items-center justify-between border-t pt-2 text-[11px] ${
                  isLightTheme
                    ? 'border-slate-200 text-slate-600'
                    : 'border-[#2A2E39] text-slate-300'
                }`}
              >
                <span>Custom color</span>
                <label
                  className={`flex cursor-pointer items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                    isLightTheme
                      ? 'border-slate-200 bg-slate-50 hover:border-slate-300'
                      : 'border-[#2A2E39] bg-[#0B0E14] hover:border-slate-500'
                  }`}
                >
                  <input
                    type="color"
                    value={/^#[0-9A-Fa-f]{6}$/.test(drawingColor) ? drawingColor : '#26A69A'}
                    onChange={(e) => onSelectColor(e.target.value.toUpperCase())}
                    aria-label="Pick custom drawing color"
                    className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span>Pick</span>
                </label>
              </div>
            </div>
          ) : (
            <>
              <div
                className={`mb-1 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                  isLightTheme ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {openFlyout.group === 'lines'
                  ? 'Line Tools'
                  : openFlyout.group === 'waves'
                  ? 'Wave Tools'
                  : 'Shape Tools'}
              </div>
              <div className="space-y-0.5">
                {flyoutTools.map((tool) => {
                  const Icon = tool.icon;
                  const selected = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        if (openFlyout.group === 'lines') {
                          setLastLineTool(tool.id);
                        } else if (openFlyout.group === 'waves') {
                          setLastWaveTool(tool.id);
                        } else if (openFlyout.group === 'shapes') {
                          setLastShapeTool(tool.id);
                        }
                        onSelectTool(tool.id);
                        setOpenFlyout(null);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                        selected
                          ? isLightTheme
                            ? 'bg-teal-50 text-teal-700'
                            : 'bg-teal-500/15 text-teal-300'
                          : isLightTheme
                          ? 'text-slate-700 hover:bg-slate-100'
                          : 'text-slate-300 hover:bg-[#1E222D] hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{tool.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
