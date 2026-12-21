import type { FocusCalendarPeriod } from './focusStats';

export type FocusStatsShortcut = FocusCalendarPeriod | 'today' | 'lastWeek';
export type FocusStatsSelection =
  { period: FocusStatsShortcut } | { period: 'date'; dates: [number, number] };

export const focusStatsPreferenceKey = 'mianjing.focus-stats-selection.v1';

function dayKey(timestamp: number) {
  const date = new Date(timestamp);
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDay(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const day = Date.parse(value + 'T00:00:00');
  return Number.isFinite(day) && dayKey(day) === value ? day : null;
}

export function readFocusStatsSelection(latest: number): FocusStatsSelection {
  try {
    const saved = JSON.parse(localStorage.getItem(focusStatsPreferenceKey) ?? 'null') as {
      period?: unknown;
      dates?: unknown;
    } | null;
    switch (saved?.period) {
      case 'today':
      case 'week':
      case 'lastWeek':
      case 'month':
      case 'year':
        return { period: saved.period };
      case 'date': {
        if (!Array.isArray(saved.dates) || saved.dates.length !== 2) break;
        const start = parseDay(saved.dates[0]);
        const end = parseDay(saved.dates[1]);
        if (start !== null && end !== null && start <= end && end <= latest) {
          return { period: 'date', dates: [start, end] };
        }
      }
    }
  } catch {
    // Restricted storage or an unreadable preference falls back to the default.
  }
  return { period: 'week' };
}

export function saveFocusStatsSelection(selection: FocusStatsSelection) {
  try {
    const saved =
      selection.period === 'date'
        ? { period: 'date', dates: selection.dates.map(dayKey) }
        : selection;
    localStorage.setItem(focusStatsPreferenceKey, JSON.stringify(saved));
  } catch {
    // The current page can still use the selection when storage is unavailable.
  }
}

type ParentScope = number | 'local' | null;
const parentKeyPrefix = 'mianjing.focus-stats-parent.v1.';

export function readFocusStatsParent(scope: ParentScope) {
  if (scope === null) return;
  try {
    return localStorage.getItem(parentKeyPrefix + scope) ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveFocusStatsParent(scope: ParentScope, key?: string) {
  if (scope === null) return;
  try {
    if (key === undefined) localStorage.removeItem(parentKeyPrefix + scope);
    else localStorage.setItem(parentKeyPrefix + scope, key);
  } catch {
    // The selected parent is still usable in memory.
  }
}
