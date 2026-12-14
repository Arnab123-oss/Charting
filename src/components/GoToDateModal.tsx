import React, { useEffect, useState } from 'react';
import { Calendar, Clock, Loader2, X } from 'lucide-react';
import { ChartInterval } from '../types/market';
import {
  formatUnixToZonedDateTime,
  getTimezoneOption,
  zonedDateTimeToUnixSec,
} from '../utils/chartSettings';

interface GoToDateModalProps {
  isOpen: boolean;
  onClose: () => void;
  timezone: string;
  interval: ChartInterval;
  displaySymbol: string;
  isLightTheme?: boolean;
  defaultTimeSec?: number | null;
  onSubmitDate: (targetSec: number) => Promise<string | null>;
}

const PRESET_OFFSETS: { label: string; days: number }[] = [
  { label: '1W ago', days: 7 },
  { label: '1M ago', days: 30 },
  { label: '3M ago', days: 90 },
  { label: '6M ago', days: 180 },
  { label: '1Y ago', days: 365 },
  { label: '2Y ago', days: 730 },
  { label: '5Y ago', days: 1825 },
];

export const GoToDateModal: React.FC<GoToDateModalProps> = ({
  isOpen,
  onClose,
  timezone,
  interval,
  displaySymbol,
  isLightTheme = false,
  defaultTimeSec,
  onSubmitDate,
}) => {
  const [dateStr, setDateStr] = useState('');
  const [timeStr, setTimeStr] = useState('09:15');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const tzOption = getTimezoneOption(timezone);

  useEffect(() => {
    if (!isOpen) return;
    const baseSec =
      defaultTimeSec && Number.isFinite(defaultTimeSec)
        ? defaultTimeSec
        : Math.floor(Date.now() / 1000) - 7 * 86400;
    const formatted = formatUnixToZonedDateTime(baseSec, timezone);
    setDateStr(formatted.date);
    setTimeStr(formatted.time);
    setErrorMsg(null);
    setSubmitting(false);
  }, [isOpen, defaultTimeSec, timezone]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const todayFormatted = formatUnixToZonedDateTime(Math.floor(Date.now() / 1000), timezone);

  const applyPreset = (daysAgo: number) => {
    const target = Math.floor(Date.now() / 1000) - daysAgo * 86400;
    const formatted = formatUnixToZonedDateTime(target, timezone);
    setDateStr(formatted.date);
    setTimeStr(formatted.time);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const targetSec = zonedDateTimeToUnixSec(
      dateStr,
      interval === '1D' || interval === '1W' ? '12:00' : timeStr,
      timezone
    );
    if (targetSec === null || !Number.isFinite(targetSec)) {
      setErrorMsg('Please select a valid date and time.');
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (targetSec > nowSec + 300) {
      setErrorMsg('Target date cannot be in the future.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const err = await onSubmitDate(targetSec);
      if (err) {
        setErrorMsg(err);
      } else {
        onClose();
      }
    } catch {
      setErrorMsg('Unable to jump to the selected date.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="go-to-date-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className={`w-full max-w-md overflow-hidden rounded-xl border shadow-2xl ${
          isLightTheme
            ? 'border-slate-200 bg-white text-slate-900'
            : 'border-[#2A2E39] bg-[#131722] text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between border-b px-4 py-3 ${
            isLightTheme ? 'border-slate-200' : 'border-[#2A2E39]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Calendar className="h-4 w-4 text-teal-500" />
            <div>
              <h2 id="go-to-date-title" className="text-sm font-semibold leading-tight">
                Go to Date
              </h2>
              <p
                className={`font-mono text-[11px] ${
                  isLightTheme ? 'text-slate-500' : 'text-slate-400'
                }`}
              >
                {displaySymbol} · {interval} · {tzOption.shortLabel} ({tzOption.offsetLabel || tzOption.id})
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close Go to Date"
            className={`rounded-md p-1.5 transition-colors disabled:opacity-40 ${
              isLightTheme
                ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                : 'text-slate-400 hover:bg-[#1E222D] hover:text-white'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="goto-date-input"
                className={`mb-1.5 block text-[11px] font-medium ${
                  isLightTheme ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                Date
              </label>
              <input
                id="goto-date-input"
                type="date"
                required
                max={todayFormatted.date}
                value={dateStr}
                onChange={(e) => {
                  setDateStr(e.target.value);
                  setErrorMsg(null);
                }}
                autoFocus
                className={`w-full rounded-lg border px-3 py-2 font-mono text-xs focus:border-teal-500 focus:outline-none ${
                  isLightTheme
                    ? 'border-slate-200 bg-slate-50 text-slate-900'
                    : 'border-[#2A2E39] bg-[#0B0E14] text-white'
                }`}
              />
            </div>

            <div>
              <label
                htmlFor="goto-time-input"
                className={`mb-1.5 flex items-center justify-between text-[11px] font-medium ${
                  isLightTheme ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                <span>Time ({tzOption.shortLabel})</span>
                <Clock className="h-3 w-3 opacity-60" />
              </label>
              <input
                id="goto-time-input"
                type="time"
                value={timeStr}
                disabled={interval === '1D' || interval === '1W'}
                onChange={(e) => {
                  setTimeStr(e.target.value);
                  setErrorMsg(null);
                }}
                className={`w-full rounded-lg border px-3 py-2 font-mono text-xs focus:border-teal-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                  isLightTheme
                    ? 'border-slate-200 bg-slate-50 text-slate-900'
                    : 'border-[#2A2E39] bg-[#0B0E14] text-white'
                }`}
              />
            </div>
          </div>

          <div>
            <div
              className={`mb-1.5 text-[10px] font-semibold uppercase tracking-wider ${
                isLightTheme ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              Quick Jump Presets
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_OFFSETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset.days)}
                  className={`whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                    isLightTheme
                      ? 'border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-700'
                      : 'border-[#2A2E39] bg-[#0B0E14] text-slate-300 hover:border-teal-500/60 hover:bg-teal-500/15 hover:text-teal-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className={`rounded-lg border px-3 py-2 text-xs ${
                isLightTheme
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
              }`}
            >
              {errorMsg}
            </div>
          )}
        </div>

        <div
          className={`flex items-center justify-end gap-2 border-t px-4 py-3 ${
            isLightTheme ? 'border-slate-200 bg-slate-50/70' : 'border-[#2A2E39] bg-[#0F131A]'
          }`}
        >
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className={`whitespace-nowrap rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${
              isLightTheme
                ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                : 'border-[#2A2E39] bg-[#131722] text-slate-300 hover:bg-[#1E222D] hover:text-white'
            }`}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !dateStr}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{submitting ? 'Loading History...' : 'Go to Date'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
