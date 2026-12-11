import { ChartSettings, LayoutThemeId } from '../types/market';

export interface TimezoneOption {
  id: string;
  shortLabel: string;
  label: string;
  offsetLabel: string;
}

export const TIMEZONE_OPTIONS: TimezoneOption[] = [
  {
    id: 'Asia/Kolkata',
    shortLabel: 'IST',
    label: 'Kolkata / Mumbai (IST)',
    offsetLabel: 'UTC+5:30',
  },
  {
    id: 'UTC',
    shortLabel: 'UTC',
    label: 'UTC (Coordinated Universal Time)',
    offsetLabel: 'UTC+0:00',
  },
  {
    id: 'America/New_York',
    shortLabel: 'NY',
    label: 'New York (EST / EDT)',
    offsetLabel: 'UTC-5 / -4',
  },
  {
    id: 'Europe/London',
    shortLabel: 'LDN',
    label: 'London (GMT / BST)',
    offsetLabel: 'UTC+0 / +1',
  },
  {
    id: 'Europe/Frankfurt',
    shortLabel: 'FRA',
    label: 'Frankfurt / Berlin (CET)',
    offsetLabel: 'UTC+1 / +2',
  },
  {
    id: 'Asia/Dubai',
    shortLabel: 'DXB',
    label: 'Dubai (GST)',
    offsetLabel: 'UTC+4:00',
  },
  {
    id: 'Asia/Singapore',
    shortLabel: 'SGT',
    label: 'Singapore (SGT)',
    offsetLabel: 'UTC+8:00',
  },
  {
    id: 'Asia/Tokyo',
    shortLabel: 'TYO',
    label: 'Tokyo (JST)',
    offsetLabel: 'UTC+9:00',
  },
  {
    id: 'Australia/Sydney',
    shortLabel: 'SYD',
    label: 'Sydney (AEST / AEDT)',
    offsetLabel: 'UTC+10 / +11',
  },
];

export const LAYOUT_THEME_PRESETS: Record<
  LayoutThemeId,
  {
    label: string;
    description: string;
    chartBgColor: string;
    gridColor: string;
    axisTextColor: string;
    crosshairColor: string;
    upCandleColor: string;
    downCandleColor: string;
    wickUpColor: string;
    wickDownColor: string;
  }
> = {
  dark: {
    label: 'Obsidian Dark',
    description: 'Deep trading slate',
    chartBgColor: '#0F131A',
    gridColor: '#1A202C',
    axisTextColor: '#94A3B8',
    crosshairColor: '#475569',
    upCandleColor: '#26A69A',
    downCandleColor: '#EF5350',
    wickUpColor: '#26A69A',
    wickDownColor: '#EF5350',
  },
  midnight: {
    label: 'Midnight Blue',
    description: 'High-contrast OLED navy',
    chartBgColor: '#070B12',
    gridColor: '#141D2E',
    axisTextColor: '#8B9BB4',
    crosshairColor: '#3B4C66',
    upCandleColor: '#22C55E',
    downCandleColor: '#F43F5E',
    wickUpColor: '#22C55E',
    wickDownColor: '#F43F5E',
  },
  light: {
    label: 'Classic Light',
    description: 'Crisp TradingView white',
    chartBgColor: '#FFFFFF',
    gridColor: '#EEF2F6',
    axisTextColor: '#475569',
    crosshairColor: '#64748B',
    upCandleColor: '#089981',
    downCandleColor: '#F23645',
    wickUpColor: '#089981',
    wickDownColor: '#F23645',
  },
};

export const CANDLE_COLOR_PRESETS: {
  id: string;
  label: string;
  up: string;
  down: string;
}[] = [
  { id: 'classic', label: 'Teal / Coral', up: '#26A69A', down: '#EF5350' },
  { id: 'tv', label: 'TradingView', up: '#089981', down: '#F23645' },
  { id: 'emerald', label: 'Emerald / Rose', up: '#10B981', down: '#F43F5E' },
  { id: 'sky', label: 'Blue / Amber', up: '#2563EB', down: '#F59E0B' },
  { id: 'mono', label: 'Slate / Crimson', up: '#CBD5E1', down: '#EF4444' },
];

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  theme: 'dark',
  chartBgColor: LAYOUT_THEME_PRESETS.dark.chartBgColor,
  gridVisible: true,
  gridColor: LAYOUT_THEME_PRESETS.dark.gridColor,
  axisTextColor: LAYOUT_THEME_PRESETS.dark.axisTextColor,
  upCandleColor: LAYOUT_THEME_PRESETS.dark.upCandleColor,
  downCandleColor: LAYOUT_THEME_PRESETS.dark.downCandleColor,
  wickUpColor: LAYOUT_THEME_PRESETS.dark.wickUpColor,
  wickDownColor: LAYOUT_THEME_PRESETS.dark.wickDownColor,
  showWicks: true,
  showPriceLine: true,
  showCountdown: true,
  timezone: 'Asia/Kolkata',
  crosshairColor: LAYOUT_THEME_PRESETS.dark.crosshairColor,
};

export const CHART_SETTINGS_STORAGE_KEY = 'ledgerline_settings_v1';

export function loadSavedChartSettings(): ChartSettings {
  try {
    const raw = localStorage.getItem(CHART_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_CHART_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ChartSettings>;
    return {
      ...DEFAULT_CHART_SETTINGS,
      ...parsed,
      theme:
        parsed.theme === 'light' || parsed.theme === 'midnight' || parsed.theme === 'dark'
          ? parsed.theme
          : DEFAULT_CHART_SETTINGS.theme,
    };
  } catch {
    return DEFAULT_CHART_SETTINGS;
  }
}

export function getTimezoneOption(tz: string): TimezoneOption {
  return (
    TIMEZONE_OPTIONS.find((opt) => opt.id === tz) ?? {
      id: tz || 'Asia/Kolkata',
      shortLabel: tz === 'UTC' ? 'UTC' : tz.split('/').pop()?.slice(0, 3).toUpperCase() || 'TZ',
      label: tz || 'IST',
      offsetLabel: '',
    }
  );
}

export interface ChartTimeFormatters {
  year: Intl.DateTimeFormat;
  month: Intl.DateTimeFormat;
  day: Intl.DateTimeFormat;
  time: Intl.DateTimeFormat;
  timeSec: Intl.DateTimeFormat;
  crosshairDate: Intl.DateTimeFormat;
  crosshairDateTime: Intl.DateTimeFormat;
  sinceDate: Intl.DateTimeFormat;
  shortTag: string;
  badgeText: string;
}

export function createChartTimeFormatters(timezone: string): ChartTimeFormatters {
  const opt = getTimezoneOption(timezone);
  const safeTz = opt.id;
  return {
    year: new Intl.DateTimeFormat('en-IN', { timeZone: safeTz, year: 'numeric' }),
    month: new Intl.DateTimeFormat('en-IN', { timeZone: safeTz, month: 'short' }),
    day: new Intl.DateTimeFormat('en-IN', { timeZone: safeTz, day: 'numeric', month: 'short' }),
    time: new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }),
    timeSec: new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }),
    crosshairDate: new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      day: '2-digit',
      month: 'short',
      year: '2-digit',
    }),
    crosshairDateTime: new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }),
    sinceDate: new Intl.DateTimeFormat('en-IN', {
      timeZone: safeTz,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    shortTag: opt.shortLabel,
    badgeText: opt.offsetLabel ? `${opt.shortLabel} (${opt.offsetLabel})` : opt.shortLabel,
  };
}
