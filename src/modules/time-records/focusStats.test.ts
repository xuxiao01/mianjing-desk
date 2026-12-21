import { describe, expect, it } from 'vitest';
import { formatStudyTime, minuteMs, tomatoFor, type FocusRecord } from './focusModel';
import {
  calendarFocusRange,
  dateFocusGranularity,
  dateFocusRange,
  focusCalendarDay,
  focusTrend,
  groupFocusDays,
  summarizeFocus,
} from './focusStats';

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
  it('每日时间线保留精确时长和各等级奖励，与统计页一致', () => {
    const midnight = Date.UTC(2026, 11, 8, 16);
    const records = [
      session(midnight + 10 * minuteMs, 50),
      session(midnight - 60 * minuteMs, 35),
      session(midnight - 120 * minuteMs, 12),
      session(midnight - 140 * minuteMs, 1.4, true),
      session(midnight - 150 * minuteMs, 1.4, true),
      { ...session(midnight, 25), openedAt: null },
    ];
    const grouped = groupFocusDays(records, 'Asia/Shanghai');
    expect(grouped.map((d) => d.start)).toEqual([day(2026, 12, 9), day(2026, 12, 8)]);
    expect(grouped[0]!.records).toEqual([records[5]]);
    const earlier = grouped[1]!;
    expect(earlier.records).toEqual(records.slice(0, 5));
    expect(earlier).toMatchObject(
      summarizeFocus(records, dateFocusRange(day(2026, 12, 8)), 'Asia/Shanghai'),
    );
    expect(earlier.counts).toEqual({ regular: 0.5, silver: 1, gold: 1 });
    expect(formatStudyTime(earlier.elapsedMs)).toBe('1 小时 40 分钟');
  });

  it('账号统计在北京时间午夜切日', () => {
    const midnight = Date.UTC(2026, 11, 6, 16);
    expect(focusCalendarDay(midnight - 1, 'Asia/Shanghai')).toBe(day(2026, 12, 6));
    expect(focusCalendarDay(midnight, 'Asia/Shanghai')).toBe(day(2026, 12, 7));
  });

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

  it('按开始日归属并包含首尾日，提前结束只加时长，半枚参与累加', () => {
    const rows = [
      session(day(2026, 12, 29, 23), 25),
      session(day(2026, 12, 30), 25),
      session(day(2026, 12, 30) + 12 * minuteMs, 12),
      session(day(2026, 12, 31, 9), 27, true),
      session(day(2027, 1, 1, 18), 35),
      session(day(2027, 1, 2), 50),
      session(day(2027, 1, 2, 1), 60),
    ];
    const range = dateFocusRange(day(2026, 12, 30, 12), day(2027, 1, 1, 8));
    expect(summarizeFocus(rows, range)).toEqual({
      elapsedMs: 124 * minuteMs,
      count: 2.5,
      counts: { regular: 0.5, silver: 1, gold: 1 },
    });
    expect(focusTrend(rows, range, 'day').map(({ count }) => count)).toEqual([0.5, 0, 2]);
    expect(formatStudyTime(74 * minuteMs)).toBe('1 小时 14 分钟');
    expect(formatStudyTime(7_000)).toBe('不足 1 分钟');
  });

  it('跨年记录归入开始月份，缺少开始时间的旧记录按结束日归属', () => {
    const midnight = day(2027, 1, 1);
    const rows = [
      session(midnight + 10 * minuteMs, 35),
      { ...session(midnight, 25), openedAt: null },
    ];
    const range = dateFocusRange(day(2026, 12, 31), midnight);
    expect(focusTrend(rows, range, 'month').map(({ elapsedMs }) => elapsedMs)).toEqual([
      35 * minuteMs,
      25 * minuteMs,
    ]);
    expect(summarizeFocus(rows, dateFocusRange(midnight)).elapsedMs).toBe(25 * minuteMs);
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

it.each([
  [0, '0 分钟'],
  [15_000, '不足 1 分钟'],
  [59_999, '不足 1 分钟'],
  [60_000, '1 分钟'],
  [89_999, '1 分钟'],
  [90_000, '2 分钟'],
  [3599999, '1 小时'],
  [3570000, '1 小时'],
  [3615000, '1 小时'],
  [6330000, '1 小时 46 分钟'],
  [6944000, '1 小时 56 分钟'],
])('显示 %i 毫秒为 %s', (ms, text) => {
  expect(formatStudyTime(ms)).toBe(text);
});
