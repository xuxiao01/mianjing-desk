import { minuteMs, type FocusRecord, type TomatoGrade } from './focusModel';

export type FocusCalendarPeriod = 'week' | 'month' | 'year';
export type FocusGranularity = 'day' | 'month';

export interface FocusRange {
  start: number;
  end: number;
}

export interface FocusTotals {
  elapsedMs: number;
  count: number;
  counts: Record<TomatoGrade, number>;
}

export interface FocusBucket extends FocusTotals {
  start: number;
}

export function localDay(timestamp: number): number {
  const date = new Date(timestamp);
  return date.setHours(0, 0, 0, 0);
}

export function shiftLocalDay(timestamp: number, days: number): number {
  const date = new Date(timestamp);
  date.setDate(date.getDate() + days);
  return localDay(date.getTime());
}

function startOfMonth(timestamp: number, offset = 0): number {
  const date = new Date(timestamp);
  return localDay(date.setMonth(date.getMonth() + offset, 1));
}

export function calendarFocusRange(
  timestamp: number,
  period: FocusCalendarPeriod,
  offset = 0,
): FocusRange {
  const date = new Date(timestamp);
  if (period === 'week') {
    const daysSinceMonday = (date.getDay() + 6) % 7;
    const start = shiftLocalDay(timestamp, offset * 7 - daysSinceMonday);
    return { start, end: shiftLocalDay(start, 7) };
  }
  if (period === 'month') {
    return { start: startOfMonth(timestamp, offset), end: startOfMonth(timestamp, offset + 1) };
  }
  const year = date.getFullYear() + offset;
  return {
    start: localDay(date.setFullYear(year, 0, 1)),
    end: localDay(date.setFullYear(year + 1, 0, 1)),
  };
}

export function dateFocusRange(from: number, to = from): FocusRange {
  return { start: localDay(Math.min(from, to)), end: shiftLocalDay(Math.max(from, to), 1) };
}

export function dateFocusGranularity(range: FocusRange): FocusGranularity {
  return range.end > shiftLocalDay(range.start, 31) ? 'month' : 'day';
}

function emptyTotals(): FocusTotals {
  return { elapsedMs: 0, count: 0, counts: { regular: 0, silver: 0, gold: 0 } };
}

function addRecord(totals: FocusTotals, record: FocusRecord) {
  totals.elapsedMs += record.elapsedMs;
  if (record.reward) {
    totals.count += record.reward.count;
    totals.counts[record.reward.grade] += record.reward.count;
  }
}

// Attribute the whole session to its start, even if it was saved days later.
export function focusRecordTime(record: FocusRecord, timeZone?: string): number {
  const timestamp = record.openedAt ?? record.endedAt;
  return timeZone ? focusCalendarDay(timestamp, timeZone) : timestamp;
}

interface FocusDay extends FocusBucket {
  records: FocusRecord[];
}

export function groupFocusDays(records: readonly FocusRecord[], timeZone?: string): FocusDay[] {
  const days = new Map<number, FocusDay>();
  for (const record of records) {
    const start = focusCalendarDay(record.openedAt ?? record.endedAt, timeZone);
    let day = days.get(start);
    if (!day) {
      day = { start, records: [], ...emptyTotals() };
      days.set(start, day);
    }
    day.records.push(record);
    addRecord(day, record);
  }
  for (const day of days.values()) {
    day.records.sort((a, b) => focusRecordTime(b) - focusRecordTime(a) || b.endedAt - a.endedAt);
  }
  return [...days.values()].sort((a, b) => b.start - a.start);
}

export function summarizeFocus(
  records: readonly FocusRecord[],
  range: FocusRange,
  timeZone?: string,
): FocusTotals {
  const totals = emptyTotals();
  for (const record of records) {
    const time = focusRecordTime(record, timeZone);
    if (time >= range.start && time < range.end) addRecord(totals, record);
  }
  return totals;
}

export function focusTrend(
  records: readonly FocusRecord[],
  range: FocusRange,
  granularity: FocusGranularity,
  timeZone?: string,
): FocusBucket[] {
  const monthly = granularity === 'month';
  const buckets = new Map<number, FocusBucket>();
  const first = monthly ? startOfMonth(range.start) : range.start;
  for (
    let start = first;
    start < range.end;
    start = monthly ? startOfMonth(start, 1) : shiftLocalDay(start, 1)
  ) {
    buckets.set(start, { start, ...emptyTotals() });
  }
  for (const record of records) {
    const time = focusRecordTime(record, timeZone);
    if (time < range.start || time >= range.end) continue;
    const start = monthly ? startOfMonth(time) : localDay(time);
    const bucket = buckets.get(start);
    if (bucket) addRecord(bucket, record);
  }
  return [...buckets.values()];
}

// Convert the account's calendar date to a local calendar value for the date picker and chart.
export function focusCalendarDay(timestamp: number, timeZone?: string): number {
  if (!timeZone) return localDay(timestamp);
  if (timeZone === 'Asia/Shanghai') {
    // All account focus records are contemporary. UTC+08:00 is constant for this range.
    const shifted = new Date(timestamp + 8 * 60 * minuteMs);
    return new Date(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ).getTime();
  }
  return localDay(timestamp);
}
