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
    legendTextColor: string;
    upCandleColor: string;
    downCandleColor: string;
    borderUpColor: string;
    borderDownColor: string;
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
    legendTextColor: '#FFFFFF',
    upCandleColor: '#26A69A',
    downCandleColor: '#EF5350',
    borderUpColor: '#26A69A',
    borderDownColor: '#EF5350',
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
    legendTextColor: '#FFFFFF',
    upCandleColor: '#22C55E',
    downCandleColor: '#F43F5E',
    borderUpColor: '#22C55E',
    borderDownColor: '#F43F5E',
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
    legendTextColor: '#0F172A',
    upCandleColor: '#089981',
    downCandleColor: '#F23645',
    borderUpColor: '#089981',
    borderDownColor: '#F23645',
    wickUpColor: '#089981',
    wickDownColor: '#F23645',
  },
  monochrome: {
    label: 'Classic B&W',
    description: 'Light chart · B&W candles',
    chartBgColor: '#E2E8F0',
    gridColor: '#CBD5E1',
    axisTextColor: '#1E293B',
    crosshairColor: '#475569',
    legendTextColor: '#FFFFFF',
    upCandleColor: '#FFFFFF',
    downCandleColor: '#000000',
    borderUpColor: '#000000',
    borderDownColor: '#000000',
    wickUpColor: '#000000',
    wickDownColor: '#000000',
  },
};

export const CANDLE_COLOR_PRESETS: {
  id: string;
  label: string;
  up: string;
  down: string;
  borderUp?: string;
  borderDown?: string;
  wickUp?: string;
  wickDown?: string;
}[] = [
  { id: 'classic', label: 'Teal / Coral', up: '#26A69A', down: '#EF5350' },
  { id: 'tv', label: 'TradingView', up: '#089981', down: '#F23645' },
  { id: 'emerald', label: 'Emerald / Rose', up: '#10B981', down: '#F43F5E' },
  { id: 'sky', label: 'Blue / Amber', up: '#2563EB', down: '#F59E0B' },
  { id: 'mono', label: 'Slate / Crimson', up: '#CBD5E1', down: '#EF4444' },
  {
    id: 'bw',
    label: 'Black & White',
    up: '#FFFFFF',
    down: '#000000',
    borderUp: '#000000',
    borderDown: '#000000',
    wickUp: '#000000',
    wickDown: '#000000',
  },
];

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  theme: 'dark',
  chartBgColor: LAYOUT_THEME_PRESETS.dark.chartBgColor,
  gridVisible: true,
  gridColor: LAYOUT_THEME_PRESETS.dark.gridColor,
  axisTextColor: LAYOUT_THEME_PRESETS.dark.axisTextColor,
  upCandleColor: LAYOUT_THEME_PRESETS.dark.upCandleColor,
  downCandleColor: LAYOUT_THEME_PRESETS.dark.downCandleColor,
  borderUpColor: LAYOUT_THEME_PRESETS.dark.borderUpColor,
  borderDownColor: LAYOUT_THEME_PRESETS.dark.borderDownColor,
  wickUpColor: LAYOUT_THEME_PRESETS.dark.wickUpColor,
  wickDownColor: LAYOUT_THEME_PRESETS.dark.wickDownColor,
  showBorders: true,
  showWicks: true,
  showPriceLine: true,
  showCountdown: true,
  legendTextColor: LAYOUT_THEME_PRESETS.dark.legendTextColor,
  legendUseCandleColors: false,
  timezone: 'Asia/Kolkata',
  crosshairColor: LAYOUT_THEME_PRESETS.dark.crosshairColor,
};

export const CHART_SETTINGS_STORAGE_KEY = 'ledgerline_settings_v1';

export function loadSavedChartSettings(): ChartSettings {
  try {
    const raw = localStorage.getItem(CHART_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_CHART_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ChartSettings>;
    const theme: LayoutThemeId =
      parsed.theme === 'light' ||
      parsed.theme === 'midnight' ||
      parsed.theme === 'dark' ||
      parsed.theme === 'monochrome'
        ? parsed.theme
        : DEFAULT_CHART_SETTINGS.theme;
    return {
      ...DEFAULT_CHART_SETTINGS,
      ...parsed,
      borderUpColor:
        parsed.borderUpColor ??
        parsed.upCandleColor ??
        DEFAULT_CHART_SETTINGS.borderUpColor,
      borderDownColor:
        parsed.borderDownColor ??
        parsed.downCandleColor ??
        DEFAULT_CHART_SETTINGS.borderDownColor,
      showBorders:
        typeof parsed.showBorders === 'boolean'
          ? parsed.showBorders
          : DEFAULT_CHART_SETTINGS.showBorders,
      legendTextColor:
        parsed.legendTextColor ?? LAYOUT_THEME_PRESETS[theme].legendTextColor,
      legendUseCandleColors:
        typeof parsed.legendUseCandleColors === 'boolean'
          ? parsed.legendUseCandleColors
          : DEFAULT_CHART_SETTINGS.legendUseCandleColors,
      theme,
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

function getZonedDateParts(
  ms: number,
  timezone: string
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const safeTz = getTimezoneOption(timezone).id;
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(new Date(ms));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  return {
    year: map.year ?? 1970,
    month: map.month ?? 1,
    day: map.day ?? 1,
    hour: (map.hour ?? 0) === 24 ? 0 : map.hour ?? 0,
    minute: map.minute ?? 0,
    second: map.second ?? 0,
  };
}

export function zonedDateTimeToUnixSec(
  dateStr: string,
  timeStr: string,
  timezone: string
): number | null {
  const dateParts = dateStr.trim().split('-').map(Number);
  if (dateParts.length !== 3 || dateParts.some((n) => !Number.isFinite(n))) return null;
  const [year, month, day] = dateParts;

  const cleanTime = (timeStr || '00:00').trim();
  const timeParts = cleanTime.split(':').map(Number);
  const hour = Number.isFinite(timeParts[0]) ? timeParts[0] : 0;
  const minute = Number.isFinite(timeParts[1]) ? timeParts[1] : 0;
  const second = Number.isFinite(timeParts[2]) ? timeParts[2] : 0;

  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!Number.isFinite(targetUtc)) return null;

  let guess = targetUtc;
  for (let i = 0; i < 2; i++) {
    const z = getZonedDateParts(guess, timezone);
    const zonedAsUtc = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute, z.second);
    const diff = zonedAsUtc - targetUtc;
    guess -= diff;
  }

  return Math.floor(guess / 1000);
}

export function formatUnixToZonedDateTime(
  unixSec: number,
  timezone: string
): { date: string; time: string } {
  const z = getZonedDateParts(unixSec * 1000, timezone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${z.year}-${pad(z.month)}-${pad(z.day)}`,
    time: `${pad(z.hour)}:${pad(z.minute)}`,
  };
}

