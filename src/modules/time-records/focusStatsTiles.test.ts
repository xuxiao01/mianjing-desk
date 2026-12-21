import { expect, it } from 'vitest';
import { formatTileShare, layoutFocusTiles } from './focusStatsTiles';

it.each([
  [0, '0%'],
  [0.01, '<0.1%'],
  [0.64, '0.6%'],
  [1, '1%'],
  [6.6, '7%'],
  [39.2, '39%'],
  [100, '100%'],
] as const)('占比 %s 仅在不足 1%% 时保留一位小数', (percent, expected) => {
  expect(formatTileShare(percent)).toBe(expected);
});

function entries(minutes: number[]) {
  return minutes.map((value, i) => ({
    key: String(i),
    title: '任务' + i,
    displayMinutes: Math.round(value),
    elapsedMs: value * 60000,
  }));
}

it.each([254, 324, 489])('宽度 %i 下每个项目单独一行，按实际用时计算行高', (width) => {
  const rows = entries([587, 525, 287, 99]);
  const { bands, chartMs, compact } = layoutFocusTiles(rows, width);
  expect(bands).toEqual(rows.map((item) => ({ items: [item], ms: item.elapsedMs })));
  expect(chartMs).toBe(1498 * 60000);
  expect(compact).toEqual([]);
});

it.each([490, 660, 1200])('宽度 %i 下四个项目分成两排，按实际用时计算行高', (width) => {
  const rows = entries([587, 502, 272, 99]);
  const { bands, compact } = layoutFocusTiles(rows, width);
  expect(bands.map((b) => b.items.length)).toEqual([2, 2]);
  expect(bands.map((b) => b.ms)).toEqual([1089 * 60000, 371 * 60000]);
  expect(compact).toEqual([]);
});

it.each([254, 324, 660, 1200])('宽度 %i 下每条记录只展示一次，过多或过小的项目进明细', (width) => {
  for (const minutes of [
    [],
    [12],
    [999, 0.01],
    [30, 29, 10, 2, 1],
    Array(14).fill(1),
    Array(60).fill(1),
  ]) {
    const rows = entries(minutes);
    const { bands, compact } = layoutFocusTiles(rows, width);
    expect([...bands.flatMap((b) => b.items), ...compact]).toEqual(rows);
    expect(bands.length).toBeLessThanOrEqual(width < 490 ? 6 : 3);
    expect(bands.every((b) => b.ms > 0 && b.items.length * 96 <= width)).toBe(true);
    if (rows.length > 12 || minutes.includes(0.01)) expect(compact.length).toBeGreaterThan(0);
  }
});
