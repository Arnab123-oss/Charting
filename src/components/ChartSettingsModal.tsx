import React, { useEffect, useState } from 'react';
import { CandlestickChart, Clock, Palette, RotateCcw, Settings, X } from 'lucide-react';
import { ChartSettings, LayoutThemeId } from '../types/market';
import {
  CANDLE_COLOR_PRESETS,
  DEFAULT_CHART_SETTINGS,
  LAYOUT_THEME_PRESETS,
  TIMEZONE_OPTIONS,
} from '../utils/chartSettings';

interface ChartSettingsModalProps {
  isOpen: boolean;
  settings: ChartSettings;
  onChange: (next: ChartSettings) => void;
  onReset: () => void;
  onClose: () => void;
}

type SettingsTab = 'layout' | 'candles' | 'timezone';

const BG_SWATCHES = ['#0F131A', '#070B12', '#131722', '#18181B', '#FFFFFF', '#F8FAFC'];
const GRID_SWATCHES = ['#1A202C', '#141D2E', '#262B38', '#E2E8F0', '#EEF2F6', '#CBD5E1'];
const LEGEND_TEXT_SWATCHES = ['#FFFFFF', '#CBD5E1', '#26A69A', '#F59E0B', '#0F172A'];

function formatLiveClockInTz(tz: string, nowMs: number): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(nowMs));
  } catch {
    return '--:--:--';
  }
}

export const ChartSettingsModal: React.FC<ChartSettingsModalProps> = ({
  isOpen,
  settings,
  onChange,
  onReset,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('layout');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isLight = settings.theme === 'light';

  const applyThemePreset = (themeId: LayoutThemeId) => {
    const preset = LAYOUT_THEME_PRESETS[themeId];
    onChange({
      ...settings,
      theme: themeId,
      chartBgColor: preset.chartBgColor,
      gridColor: preset.gridColor,
      axisTextColor: preset.axisTextColor,
      crosshairColor: preset.crosshairColor,
      legendTextColor: preset.legendTextColor,
      upCandleColor: preset.upCandleColor,
      downCandleColor: preset.downCandleColor,
      borderUpColor: preset.borderUpColor,
      borderDownColor: preset.borderDownColor,
      wickUpColor: preset.wickUpColor,
      wickDownColor: preset.wickDownColor,
    });
  };

  const applyCandlePreset = (
    up: string,
    down: string,
    opts?: {
      borderUp?: string;
      borderDown?: string;
      wickUp?: string;
      wickDown?: string;
    }
  ) => {
    onChange({
      ...settings,
      upCandleColor: up,
      downCandleColor: down,
      borderUpColor: opts?.borderUp ?? up,
      borderDownColor: opts?.borderDown ?? down,
      wickUpColor: opts?.wickUp ?? up,
      wickDownColor: opts?.wickDown ?? down,
    });
  };

  const modalBg = isLight
    ? 'border-slate-200 bg-white text-slate-900'
    : 'border-[#2A2E39] bg-[#131722] text-slate-100';
  const sidebarBg = isLight
    ? 'border-slate-200 bg-slate-50'
    : 'border-[#2A2E39] bg-[#0F131A]';
  const borderMuted = isLight ? 'border-slate-200' : 'border-[#2A2E39]';
  const subText = isLight ? 'text-slate-500' : 'text-slate-400';
  const cardSurface = isLight
    ? 'border-slate-200 bg-slate-50/70'
    : 'border-[#2A2E39] bg-[#0F131A]';

  const tabs: { id: SettingsTab; label: string; icon: typeof Palette }[] = [
    { id: 'layout', label: 'Layout & Theme', icon: Palette },
    { id: 'candles', label: 'Candles & Price', icon: CandlestickChart },
    { id: 'timezone', label: 'Time Zone', icon: Clock },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="chart-settings-title"
        className={`flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border shadow-2xl ${modalBg}`}
      >
        {/* Header */}
        <div className={`flex items-center justify-between border-b px-5 py-3.5 ${borderMuted}`}>
          <div className="flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-teal-500" />
            <h2 id="chart-settings-title" className="font-display text-sm font-semibold">
              Chart Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chart settings"
            className={`rounded-md p-1 transition-colors ${
              isLight ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900' : 'text-slate-400 hover:bg-[#1E222D] hover:text-white'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Navigation Sidebar */}
          <nav
            aria-label="Settings categories"
            className={`flex shrink-0 gap-1 overflow-x-auto border-b p-2 sm:w-48 sm:flex-col sm:border-r sm:border-b-0 sm:p-3 ${sidebarBg}`}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    active
                      ? isLight
                        ? 'bg-teal-50 text-teal-700'
                        : 'bg-teal-500/15 text-teal-300'
                      : isLight
                      ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      : 'text-slate-400 hover:bg-[#1E222D] hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Active Tab Content */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {activeTab === 'layout' && (
              <>
                <div>
                  <h3 className="font-display text-xs font-semibold">Layout Theme</h3>
                  <p className={`mt-0.5 text-[11px] ${subText}`}>
                    Switch workspace surface and default chart colors
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {(['dark', 'midnight', 'light', 'monochrome'] as LayoutThemeId[]).map((id) => {
                      const preset = LAYOUT_THEME_PRESETS[id];
                      const active = settings.theme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => applyThemePreset(id)}
                          className={`rounded-lg border p-2.5 text-left transition-all ${
                            active
                              ? 'border-teal-500 ring-1 ring-teal-500/50'
                              : isLight
                              ? 'border-slate-200 hover:border-slate-300'
                              : 'border-[#2A2E39] hover:border-slate-500'
                          }`}
                        >
                          <div
                            className="mb-2 flex h-9 items-end justify-between rounded border px-2 py-1.5"
                            style={{
                              backgroundColor: preset.chartBgColor,
                              borderColor: preset.gridColor,
                            }}
                          >
                            <div className="flex items-end gap-1">
                              <span
                                className="h-3 w-1.5 rounded-[1px]"
                                style={{
                                  backgroundColor: preset.upCandleColor,
                                  border: `1px solid ${preset.borderUpColor}`,
                                }}
                              />
                              <span
                                className="h-5 w-1.5 rounded-[1px]"
                                style={{
                                  backgroundColor: preset.upCandleColor,
                                  border: `1px solid ${preset.borderUpColor}`,
                                }}
                              />
                              <span
                                className="h-2.5 w-1.5 rounded-[1px]"
                                style={{
                                  backgroundColor: preset.downCandleColor,
                                  border: `1px solid ${preset.borderDownColor}`,
                                }}
                              />
                            </div>
                            <span
                              className="font-mono text-[9px]"
                              style={{ color: preset.axisTextColor }}
                            >
                              Aa
                            </span>
                          </div>
                          <div className="text-xs font-semibold">{preset.label}</div>
                          <div className={`text-[10px] ${subText}`}>{preset.description}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={`border-t pt-4 ${borderMuted}`}>
                  <h3 className="font-display text-xs font-semibold">Canvas & Grid</h3>
                  <div className="mt-3 space-y-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium">Chart Background Color</div>
                        <div className={`text-[11px] ${subText}`}>
                          Main plotting surface behind candles
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {BG_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => onChange({ ...settings, chartBgColor: hex })}
                            title={hex}
                            aria-label={`Background color ${hex}`}
                            className={`h-5 w-5 rounded border ${
                              settings.chartBgColor.toUpperCase() === hex
                                ? 'ring-2 ring-teal-500'
                                : 'border-slate-500/40'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          value={settings.chartBgColor}
                          onChange={(e) =>
                            onChange({ ...settings, chartBgColor: e.target.value })
                          }
                          aria-label="Custom chart background color"
                          className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium">Show Grid Lines</div>
                        <div className={`text-[11px] ${subText}`}>
                          Vertical and horizontal reference lines
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.gridVisible}
                        onClick={() =>
                          onChange({ ...settings, gridVisible: !settings.gridVisible })
                        }
                        className={`relative h-5 w-9 rounded-full transition-colors ${
                          settings.gridVisible ? 'bg-teal-600' : 'bg-slate-600'
                        }`}
                      >
                        <span
                          className={`block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                            settings.gridVisible ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {settings.gridVisible && (
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-xs font-medium">Grid Line Color</div>
                        <div className="flex items-center gap-1.5">
                          {GRID_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => onChange({ ...settings, gridColor: hex })}
                              title={hex}
                              aria-label={`Grid color ${hex}`}
                              className={`h-5 w-5 rounded border ${
                                settings.gridColor.toUpperCase() === hex
                                  ? 'ring-2 ring-teal-500'
                                  : 'border-slate-500/40'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          <input
                            type="color"
                            value={settings.gridColor}
                            onChange={(e) => onChange({ ...settings, gridColor: e.target.value })}
                            aria-label="Custom grid color"
                            className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium">Scale Text & Crosshair</div>
                        <div className={`text-[11px] ${subText}`}>
                          Price/time labels and cursor lines
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-1.5 text-[11px]">
                          <span className={subText}>Text</span>
                          <input
                            type="color"
                            value={settings.axisTextColor}
                            onChange={(e) =>
                              onChange({ ...settings, axisTextColor: e.target.value })
                            }
                            aria-label="Axis text color"
                            className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 text-[11px]">
                          <span className={subText}>Crosshair</span>
                          <input
                            type="color"
                            value={settings.crosshairColor}
                            onChange={(e) =>
                              onChange({ ...settings, crosshairColor: e.target.value })
                            }
                            aria-label="Crosshair color"
                            className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium">OHLC Bar Text Color</div>
                        <div className={`text-[11px] ${subText}`}>
                          Symbol, OHLC values, volume &amp; bid/ask bar
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {LEGEND_TEXT_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => onChange({ ...settings, legendTextColor: hex })}
                            title={hex}
                            aria-label={`OHLC bar text color ${hex}`}
                            className={`h-5 w-5 rounded border ${
                              settings.legendTextColor.toUpperCase() === hex
                                ? 'ring-2 ring-teal-500'
                                : 'border-slate-500/40'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          value={settings.legendTextColor}
                          onChange={(e) =>
                            onChange({ ...settings, legendTextColor: e.target.value })
                          }
                          aria-label="Custom OHLC bar text color"
                          className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium">Color OHLC by Candle</div>
                        <div className={`text-[11px] ${subText}`}>
                          Use bullish/bearish candle colors instead of fixed text color
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.legendUseCandleColors}
                        onClick={() =>
                          onChange({
                            ...settings,
                            legendUseCandleColors: !settings.legendUseCandleColors,
                          })
                        }
                        className={`relative h-5 w-9 rounded-full transition-colors ${
                          settings.legendUseCandleColors ? 'bg-teal-600' : 'bg-slate-600'
                        }`}
                      >
                        <span
                          className={`block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                            settings.legendUseCandleColors ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'candles' && (
              <>
                <div>
                  <h3 className="font-display text-xs font-semibold">Quick Candle Palettes</h3>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {CANDLE_COLOR_PRESETS.map((p) => {
                      const active =
                        settings.upCandleColor.toUpperCase() === p.up &&
                        settings.downCandleColor.toUpperCase() === p.down;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            applyCandlePreset(p.up, p.down, {
                              borderUp: p.borderUp,
                              borderDown: p.borderDown,
                              wickUp: p.wickUp,
                              wickDown: p.wickDown,
                            })
                          }
                          className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'border-teal-500 bg-teal-500/15 text-teal-400'
                              : isLight
                              ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                              : 'border-[#2A2E39] text-slate-300 hover:bg-[#1E222D]'
                          }`}
                        >
                          <span className="flex items-center gap-0.5">
                            <span
                              className="h-3 w-1.5 rounded-[1px]"
                              style={{
                                backgroundColor: p.up,
                                border: p.borderUp ? `1px solid ${p.borderUp}` : undefined,
                              }}
                            />
                            <span
                              className="h-3 w-1.5 rounded-[1px]"
                              style={{
                                backgroundColor: p.down,
                                border: p.borderDown ? `1px solid ${p.borderDown}` : undefined,
                              }}
                            />
                          </span>
                          <span>{p.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={`border-t pt-4 ${borderMuted}`}>
                  <h3 className="font-display text-xs font-semibold">
                    Custom Body, Border &amp; Wick Colors
                  </h3>
                  <div className={`mt-3 grid grid-cols-1 gap-3 rounded-lg border p-3.5 sm:grid-cols-2 ${cardSurface}`}>
                    <label className="flex items-center justify-between gap-2 text-xs">
                      <span>Bullish (Up) Body</span>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className={subText}>{settings.upCandleColor.toUpperCase()}</span>
                        <input
                          type="color"
                          value={settings.upCandleColor}
                          onChange={(e) =>
                            onChange({ ...settings, upCandleColor: e.target.value })
                          }
                          aria-label="Bullish candle body color"
                          className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                        />
                      </div>
                    </label>

                    <label className="flex items-center justify-between gap-2 text-xs">
                      <span>Bearish (Down) Body</span>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className={subText}>{settings.downCandleColor.toUpperCase()}</span>
                        <input
                          type="color"
                          value={settings.downCandleColor}
                          onChange={(e) =>
                            onChange({ ...settings, downCandleColor: e.target.value })
                          }
                          aria-label="Bearish candle body color"
                          className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                        />
                      </div>
                    </label>

                    <label className="flex items-center justify-between gap-2 text-xs">
                      <span>Bullish Border</span>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className={subText}>{settings.borderUpColor.toUpperCase()}</span>
                        <input
                          type="color"
                          value={settings.borderUpColor}
                          onChange={(e) =>
                            onChange({ ...settings, borderUpColor: e.target.value })
                          }
                          aria-label="Bullish candle border color"
                          className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                        />
                      </div>
                    </label>

                    <label className="flex items-center justify-between gap-2 text-xs">
                      <span>Bearish Border</span>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className={subText}>{settings.borderDownColor.toUpperCase()}</span>
                        <input
                          type="color"
                          value={settings.borderDownColor}
                          onChange={(e) =>
                            onChange({ ...settings, borderDownColor: e.target.value })
                          }
                          aria-label="Bearish candle border color"
                          className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                        />
                      </div>
                    </label>

                    <label className="flex items-center justify-between gap-2 text-xs">
                      <span>Bullish Wick</span>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className={subText}>{settings.wickUpColor.toUpperCase()}</span>
                        <input
                          type="color"
                          value={settings.wickUpColor}
                          onChange={(e) =>
                            onChange({ ...settings, wickUpColor: e.target.value })
                          }
                          aria-label="Bullish wick color"
                          className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                        />
                      </div>
                    </label>

                    <label className="flex items-center justify-between gap-2 text-xs">
                      <span>Bearish Wick</span>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className={subText}>{settings.wickDownColor.toUpperCase()}</span>
                        <input
                          type="color"
                          value={settings.wickDownColor}
                          onChange={(e) =>
                            onChange({ ...settings, wickDownColor: e.target.value })
                          }
                          aria-label="Bearish wick color"
                          className="h-6 w-8 cursor-pointer rounded border border-[#2A2E39] bg-transparent p-0"
                        />
                      </div>
                    </label>
                  </div>
                </div>

                <div className={`space-y-3 border-t pt-4 ${borderMuted}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-medium">Show Candle Borders</div>
                      <div className={`text-[11px] ${subText}`}>
                        Outline candle bodies with border colors
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.showBorders}
                      onClick={() => onChange({ ...settings, showBorders: !settings.showBorders })}
                      className={`relative h-5 w-9 rounded-full transition-colors ${
                        settings.showBorders ? 'bg-teal-600' : 'bg-slate-600'
                      }`}
                    >
                      <span
                        className={`block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                          settings.showBorders ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-medium">Show Candle Wicks</div>
                      <div className={`text-[11px] ${subText}`}>Display high/low shadows</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.showWicks}
                      onClick={() => onChange({ ...settings, showWicks: !settings.showWicks })}
                      className={`relative h-5 w-9 rounded-full transition-colors ${
                        settings.showWicks ? 'bg-teal-600' : 'bg-slate-600'
                      }`}
                    >
                      <span
                        className={`block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                          settings.showWicks ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-medium">Live Last-Price Line</div>
                      <div className={`text-[11px] ${subText}`}>
                        Dotted horizontal line at current market price
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.showPriceLine}
                      onClick={() =>
                        onChange({ ...settings, showPriceLine: !settings.showPriceLine })
                      }
                      className={`relative h-5 w-9 rounded-full transition-colors ${
                        settings.showPriceLine ? 'bg-teal-600' : 'bg-slate-600'
                      }`}
                    >
                      <span
                        className={`block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                          settings.showPriceLine ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-medium">Candle Close Countdown</div>
                      <div className={`text-[11px] ${subText}`}>
                        Show remaining time inside price-axis tag & legend
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.showCountdown}
                      onClick={() =>
                        onChange({ ...settings, showCountdown: !settings.showCountdown })
                      }
                      className={`relative h-5 w-9 rounded-full transition-colors ${
                        settings.showCountdown ? 'bg-teal-600' : 'bg-slate-600'
                      }`}
                    >
                      <span
                        className={`block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                          settings.showCountdown ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'timezone' && (
              <div>
                <h3 className="font-display text-xs font-semibold">Chart Time Zone</h3>
                <p className={`mt-0.5 text-[11px] ${subText}`}>
                  Applies to X-axis time ticks, crosshair timestamps, and drawing logs
                </p>

                <div className="mt-3 grid grid-cols-1 gap-1.5">
                  {TIMEZONE_OPTIONS.map((tz) => {
                    const active = settings.timezone === tz.id;
                    return (
                      <button
                        key={tz.id}
                        type="button"
                        onClick={() => onChange({ ...settings, timezone: tz.id })}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          active
                            ? isLight
                              ? 'border-teal-500 bg-teal-50 text-teal-900'
                              : 'border-teal-500/70 bg-teal-500/15 text-white'
                            : isLight
                            ? 'border-slate-200 hover:bg-slate-50'
                            : 'border-[#2A2E39] bg-[#0F131A] hover:border-slate-600'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-medium">{tz.label}</div>
                          <div className={`font-mono text-[10px] ${subText}`}>
                            {tz.offsetLabel}
                          </div>
                        </div>
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            active ? 'text-teal-500' : subText
                          }`}
                        >
                          {formatLiveClockInTz(tz.id, nowMs)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className={`flex items-center justify-between border-t px-5 py-3 ${borderMuted}`}
        >
          <button
            type="button"
            onClick={onReset}
            disabled={
              JSON.stringify(settings) === JSON.stringify(DEFAULT_CHART_SETTINGS)
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              isLight
                ? 'border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                : 'border-[#2A2E39] text-slate-300 hover:bg-[#1E222D] hover:text-white'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-teal-600 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-teal-500"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
