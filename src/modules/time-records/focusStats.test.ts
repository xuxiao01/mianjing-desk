import { describe, expect, it } from 'vitest';
import { minuteMs, tomatoFor, type FocusRecord } from './focusModel';
import {
  calendarFocusRange,
  dateFocusGranularity,
  dateFocusRange,
  focusTrend,
  formatFocusDuration,
  summarizeFocus,
} from './focusStats';
import { createDemoFocusRecords } from './focusStatsDemo';

function day(year: number, month: number, date: number, hour = 0): number {
  return new Date(year, month - 1, date, hour).getTime();
}

function session(endedAt: number, minutes: number, endedEarly = false): FocusRecord {
  return {
    id: 'test-' + endedAt,
    mode: 'countdown',
    openedAt: endedAt - minutes * minuteMs,
    endedAt,
    elapsedMs: minutes * minuteMs,
    status: endedEarly ? 'ended-early' : 'completed',
    reward: endedEarly ? null : tomatoFor(minutes * minuteMs),
  };
}

describe('统计日期口径', () => {
  it('按本地周一切周，跨年周仍然有七天', () => {
    const current = calendarFocusRange(day(2027, 1, 3, 23), 'week');
    expect(current).toEqual({ start: day(2026, 12, 28), end: day(2027, 1, 4) });
    expect(calendarFocusRange(day(2027, 1, 4), 'week').start).toBe(current.end);
    expect(calendarFocusRange(day(2027, 1, 4), 'week', -1)).toEqual(current);
    expect(focusTrend([], current, 'day')).toHaveLength(7);
  });

  it('按实际月、年长度聚合，支持闰日与上月跨年', () => {
    const range = calendarFocusRange(day(2028, 3, 25), 'month', -1);
    expect(range).toEqual({ start: day(2028, 2, 1), end: day(2028, 3, 1) });
    expect(focusTrend([], range, 'day')).toHaveLength(29);
    expect(calendarFocusRange(day(2028, 1, 31), 'month', -1).start).toBe(day(2027, 12, 1));
    const year = calendarFocusRange(day(2028, 2, 29), 'year');
    const months = focusTrend([session(day(2028, 2, 29), 35)], year, 'month');
    expect(months).toHaveLength(12);
    expect(months[1]).toMatchObject({ start: day(2028, 2, 1), count: 1 });
    expect(months[11]?.start).toBe(day(2028, 12, 1));
  });

  it('按结束日归属并包含首尾日，提前结束只加时长，半枚参与累加', () => {
    const rows = [
      session(day(2026, 12, 29, 23), 25),
      session(day(2026, 12, 30), 12),
      session(day(2026, 12, 31, 9), 27, true),
      session(day(2027, 1, 1, 18), 35),
      session(day(2027, 1, 2), 50),
    ];
    const range = dateFocusRange(day(2026, 12, 30, 12), day(2027, 1, 1, 8));
    expect(summarizeFocus(rows, range)).toEqual({
      elapsedMs: 74 * minuteMs,
      count: 1.5,
      counts: { regular: 0.5, silver: 1, gold: 0 },
    });
    expect(focusTrend(rows, range, 'day').map(({ count }) => count)).toEqual([0.5, 0, 1]);
    expect(formatFocusDuration(74 * minuteMs)).toBe('1 小时 14 分钟');
    expect(formatFocusDuration(7_000)).toBe('7 秒');
  });

  it('超过 31 天按月，首尾月只统计所选日期', () => {
    expect(dateFocusGranularity(dateFocusRange(day(2027, 1, 1), day(2027, 1, 31)))).toBe('day');
    const range = dateFocusRange(day(2026, 12, 20), day(2027, 1, 20));
    expect(dateFocusGranularity(range)).toBe('month');
    const buckets = focusTrend(
      [session(day(2026, 12, 19), 53), session(day(2027, 1, 20, 23), 53)],
      range,
      'month',
    );
    expect(buckets.map(({ start, count }) => [start, count])).toEqual([
      [day(2026, 12, 1), 0],
      [day(2027, 1, 1), 1],
    ]);
  });
});

it('示例覆盖近 14 个月、半枚、三个等级和提前结束，且存在空白日期', () => {
  const today = day(2026, 12, 5);
  const records = createDemoFocusRecords(today);
  for (let offset = -13; offset <= 0; offset++) {
    expect(
      summarizeFocus(records, calendarFocusRange(today, 'month', offset)).count,
    ).toBeGreaterThan(0);
  }
  expect(new Set(records.map((record) => record.reward?.grade))).toEqual(
    new Set(['regular', 'silver', 'gold', undefined]),
  );
  expect(records.some((record) => record.reward?.count === 0.5)).toBe(true);
  expect(focusTrend(records, calendarFocusRange(today, 'week'), 'day')).toEqual(
    expect.arrayContaining([expect.objectContaining({ elapsedMs: 0 })]),
  );
});
