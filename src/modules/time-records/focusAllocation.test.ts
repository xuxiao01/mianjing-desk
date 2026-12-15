import { expect, it } from 'vitest';
import {
  averageFocusShares,
  removeFocusShare,
  changeFocusShare,
  remainingFocusShare,
  splitByWeight,
  allocationRows,
  minuteShares,
} from './focusAllocation';

it('按选择顺序处理同余数，分配后的毫秒数始终等于实际用时', () => {
  expect(splitByWeight(100, [1, 1])).toEqual([50, 50]);
  expect(splitByWeight(100, [1, 1, 1])).toEqual([34, 33, 33]);
  expect(splitByWeight(1001, [34, 33, 33])).toEqual([341, 330, 330]);
  expect(splitByWeight(1001, [0, 100, 0])).toEqual([0, 1001, 0]);
  expect(splitByWeight(1001, [])).toEqual([]);

  const total = Number.MAX_SAFE_INTEGER;
  expect(splitByWeight(total, [34, 33, 33]).reduce((sum, value) => sum + value, 0)).toBe(total);
});

it('按最大余数分配整分钟，合计只取整一次', () => {
  expect(minuteShares([20_000, 20_000, 20_000])).toEqual([1, 0, 0]);
  expect(minuteShares([59_999, 0])).toEqual([0, 0]);
  expect(minuteShares([29_999, 60_001])).toEqual([1, 1]);
  expect(minuteShares([2_000_000, 2_000_000, 2_000_000])).toEqual([34, 33, 33]);
});

it('调整后按剩余任务的旧比例重分配，旧比例全为零时重新均分', () => {
  expect(changeFocusShare([34, 33, 33], 0, 60)).toEqual([60, 20, 20]);
  expect(changeFocusShare([60, 20, 20], 1, 40)).toEqual([45, 40, 15]);
  expect(changeFocusShare([45, 40, 15], 1, 100)).toEqual([0, 100, 0]);
  expect(changeFocusShare([0, 100, 0], 1, 33)).toEqual([34, 33, 33]);
  expect(changeFocusShare([0, 100], 1, 0)).toEqual([100, 0]);
});

it('固定份额不参与调整或均分，其他任务只能分配剩余比例', () => {
  const fixed = new Set([0]);
  expect(remainingFocusShare([30, 30, 40], fixed)).toBe(70);
  expect(changeFocusShare([30, 30, 40], 1, 50, fixed)).toEqual([30, 50, 20]);
  expect(changeFocusShare([30, 30, 40], 1, 80, fixed)).toEqual([30, 70, 0]);
  expect(changeFocusShare([30, 30, 40], 0, 60, fixed)).toEqual([30, 30, 40]);
  expect(changeFocusShare([30, 50, 20], 2, 10, new Set([0, 1]))).toEqual([30, 50, 20]);
  expect(averageFocusShares([30, 30, 40], fixed)).toEqual([30, 35, 35]);
  expect(changeFocusShare([70, 0, 30], 2, 20, new Set([0]))).toEqual([70, 10, 20]);
  expect(averageFocusShares([100, 0, 0], fixed)).toEqual([100, 0, 0]);
  expect(averageFocusShares([0, 70, 30], fixed)).toEqual([0, 50, 50]);
});

it('单次拖动使用起始权重，拉回时避免累积取整误差', () => {
  const fixed = new Set([0]);
  const initial = [30, 30, 25, 15];
  const atMax = changeFocusShare(initial, 1, 70, fixed, initial);
  expect(atMax).toEqual([30, 70, 0, 0]);
  expect(changeFocusShare(atMax, 1, 30, fixed, initial)).toEqual(initial);
});

it('撤销补选按未锁定权重退还份额，没有可接收的任务时拒绝撤销', () => {
  const rows = [40, 20, 10, 30].map((percent, i) => ({ id: String(i), title: String(i), percent }));
  expect(removeFocusShare(rows, '3', ['0', '3'])?.map((row) => row.percent)).toEqual([40, 40, 20]);
  expect(removeFocusShare(rows, '3', ['0', '1', '2'])).toBeNull();
});

it('结算时按同一个总时长分配分钟，零占比和非零短时分开显示', () => {
  const record = {
    id: 'round',
    mode: 'count-up' as const,
    openedAt: 0,
    endedAt: 6944000,
    elapsedMs: 6944000,
    status: 'completed' as const,
    reward: null,
    allocations: [50, 30, 20, 0].map((percent, i) => ({
      id: String(i),
      title: '任务' + i,
      percent,
    })),
  };
  expect(allocationRows(record).map((row) => row.duration)).toEqual([
    '58 分钟',
    '35 分钟',
    '23 分钟',
    '0 分钟',
  ]);
  expect(allocationRows({ ...record, elapsedMs: 60000 }).map((row) => row.duration)).toEqual([
    '1 分钟',
    '不足 1 分钟',
    '不足 1 分钟',
    '0 分钟',
  ]);
});
