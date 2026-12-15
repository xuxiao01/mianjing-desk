import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { minuteMs, tomatoFor } from './focusModel';

const sessionKey = 'mianjing.focus-session.v1';
const legacyKey = 'mianjing.stopwatch.v1';
let root: VueWrapper | undefined;

async function openClock() {
  const { identity } = await import('@/modules/auth/session');
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
  const { useFocusClock, useFocusTimer } = await import('./useFocusTimer');
  let timer!: ReturnType<typeof useFocusTimer>;
  root = mount({
    setup() {
      useFocusClock();
      timer = useFocusTimer();
      return () => h('div');
    },
  });
  return timer;
}

async function reloadClock() {
  root?.unmount();
  vi.resetModules();
  return openClock();
}

function advance(ms: number) {
  vi.setSystemTime(Date.now() + ms);
  window.dispatchEvent(new Event('pageshow'));
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(2026, 11, 5, 10));
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  root?.unmount();
  root = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('番茄结算边界', () => {
  it.each([
    [24, 59, 'regular', 0.5],
    [25, 0, 'regular', 1],
    [25, 30, 'regular', 1],
    [26, 0, 'silver', 1],
    [45, 0, 'silver', 1],
    [45, 30, 'silver', 1],
    [46, 0, 'gold', 1],
  ])('%i 分 %i 秒获得 %s × %d', (minutes, seconds, grade, count) => {
    expect(tomatoFor(minutes * minuteMs + seconds * 1000)).toEqual({ grade, count });
  });
});

describe('专注计时与学习记录', () => {
  it('默认正向计时，暂停期间的时间不计入记录', async () => {
    const timer = await openClock();
    expect(timer.session.value.mode).toBe('count-up');
    expect(timer.time.value).toBe('00:00:00');
    const openedAt = Date.now();
    timer.toggle();
    timer.setMode('countdown');
    expect(timer.session.value.mode).toBe('count-up');
    advance(12 * minuteMs + 30_000);
    timer.toggle();
    advance(10 * minuteMs);
    expect(timer.time.value).toBe('00:12:30');
    timer.toggle();
    advance(13 * minuteMs);
    timer.endRound();
    timer.endRound();
    expect(timer.records.value).toHaveLength(0);
    await timer.retrySave();
    expect(timer.records.value).toHaveLength(1);
    expect(timer.records.value[0]).toMatchObject({
      mode: 'count-up',
      status: 'completed',
      openedAt,
      endedAt: Date.now(),
      elapsedMs: 25 * minuteMs + 30_000,
      reward: { grade: 'regular', count: 1 },
    });
  });

  it('倒计时刷新后保持暂停，后台恢复时按原定到点时间结算一次', async () => {
    let timer = await openClock();
    const task = { id: 'graphs', title: '复习图论' };
    timer.setMode('countdown');
    timer.setMinutes(35);
    expect(timer.time.value).toBe('35:00');
    timer.toggle(task);
    advance(5 * minuteMs);
    timer.toggle();
    timer.setMinutes(50);
    expect(timer.session.value.minutes).toBe(35);
    advance(12 * minuteMs);
    timer = await reloadClock();
    expect(timer.time.value).toBe('30:00');
    expect(timer.running.value).toBe(false);
    expect(timer.roundTask.value).toEqual(task);
    timer.toggle();
    const dueAt = Date.now() + 30 * minuteMs;
    advance(36 * minuteMs);
    expect(timer.locked.value).toBe(false);
    expect(timer.records.value[0]).toMatchObject({
      mode: 'countdown',
      status: 'completed',
      endedAt: dueAt,
      elapsedMs: 35 * minuteMs,
      reward: { grade: 'silver', count: 1 },
      task,
    });
    const saved = timer.records.value[0];
    timer = await reloadClock();
    timer.reloadRecords();
    expect(timer.records.value).toEqual([saved]);
  });

  it('提前结束倒计时确认用时后保存，不补发番茄', async () => {
    const timer = await openClock();
    timer.setMode('countdown');
    timer.setMinutes(50);
    timer.toggle();
    advance(28 * minuteMs + 25_000);
    timer.endRound();
    await timer.retrySave();
    expect(timer.records.value[0]).toMatchObject({
      elapsedMs: 28 * minuteMs + 25_000,
      status: 'ended-early',
      reward: null,
    });
  });

  it('目标分钟到点后，短时完整专注获得半枚普通番茄', async () => {
    const timer = await openClock();
    timer.setMode('countdown');
    timer.setMinutes(12);
    timer.toggle();
    advance(12 * minuteMs);
    expect(timer.records.value[0]?.reward).toEqual({ grade: 'regular', count: 0.5 });
  });

  it('延续旧版计时并在结束后生成一条记录', async () => {
    sessionStorage.setItem(
      legacyKey,
      JSON.stringify({ elapsedMs: 75_000, startedAt: Date.now() - 12_000 }),
    );
    let timer = await openClock();
    expect(timer.time.value).toBe('00:01:27');
    const id = timer.session.value.round?.id;
    advance(12_000);
    timer = await reloadClock();
    expect(timer.session.value.round?.id).toBe(id);
    timer.endRound();
    await timer.retrySave();
    expect(timer.records.value[0]).toMatchObject({ id, openedAt: null, elapsedMs: 99_000 });
    timer = await reloadClock();
    expect(timer.session.value.round).toBeNull();
    expect(timer.time.value).toBe('00:00:00');
  });

  it('保存失败后保留本轮结果，刷新后重试不会新增重复记录', async () => {
    const timer = await openClock();
    const task = { id: 'review', title: '整理错题' };
    timer.selectTask(task.id);
    const setItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (this === localStorage) throw new DOMException('Full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
    timer.toggle(task);
    advance(25 * minuteMs);
    timer.endRound();
    await timer.retrySave();
    const pending = timer.session.value.pending;
    expect(pending?.reward).toEqual({ grade: 'regular', count: 1 });
    expect(pending?.task).toEqual(task);
    expect(timer.records.value).toHaveLength(0);
    write.mockRestore();
    const restored = await reloadClock();
    expect(restored.session.value.pending).toEqual(pending);
    expect(restored.session.value.selectedTaskId).toBe(task.id);
    expect(restored.roundTask.value).toEqual(task);
    restored.retrySave();
    restored.retrySave();
    expect(restored.records.value).toEqual([pending]);
    expect(restored.locked.value).toBe(false);
  });

  it('刷新识别已经保存的同一轮结果', async () => {
    const timer = await openClock();
    timer.toggle();
    advance(25 * minuteMs);
    const beforeSave = sessionStorage.getItem(sessionKey)!;
    timer.endRound();
    await timer.retrySave();
    sessionStorage.setItem(sessionKey, beforeSave);

    const restored = await reloadClock();
    expect(restored.session.value.round).toBeNull();
    expect(restored.records.value).toHaveLength(1);
  });

  it('删除已保存结果后，主动重试和恢复旧会话都不会重新保存同一轮', async () => {
    const timer = await openClock();
    timer.toggle();
    advance(25 * minuteMs);
    const activeSession = sessionStorage.getItem(sessionKey)!;
    timer.endRound();
    await timer.retrySave();
    const record = timer.records.value[0]!;
    const pendingSession = JSON.stringify({ ...timer.session.value, pending: record });

    timer.removeRecord(record.id);
    expect(timer.records.value).toEqual([]);
    expect(timer.lastRecord.value).toBeNull();

    for (const savedSession of [activeSession, pendingSession]) {
      sessionStorage.setItem(sessionKey, savedSession);
      const restored = await reloadClock();
      restored.reloadRecords();
      restored.retrySave();
      restored.endRound();
      expect(restored.locked.value).toBe(false);
      expect(restored.records.value).toEqual([]);
      expect(restored.lastRecord.value).toBeNull();
    }

    const { deletedFocusRecord, saveFocusRecord } = await import('./focusStorage');
    expect(saveFocusRecord(record)).toBe(deletedFocusRecord);
  });

  it('同步另一标签页删除的记录，同时保留当前计时', async () => {
    const timer = await openClock();
    timer.toggle();
    advance(25 * minuteMs);
    timer.endRound();
    await timer.retrySave();
    const record = timer.records.value[0]!;
    timer.toggle();
    const round = timer.session.value.round;
    const { deleteFocusRecord, focusRecordPrefix } = await import('./focusStorage');

    deleteFocusRecord(record.id);
    window.dispatchEvent(new StorageEvent('storage', { key: focusRecordPrefix + record.id }));
    expect(timer.records.value).toEqual([]);
    expect(timer.running.value).toBe(true);
    expect(timer.session.value.round).toEqual(round);
  });
});

it('旧版游客草稿中的秒数与本轮相同时仍保留原始毫秒', async () => {
  const timer = await openClock();
  timer.toggle();
  advance(119999);
  timer.endRound();
  const saved = JSON.parse(sessionStorage.getItem(sessionKey)!);
  sessionStorage.setItem(
    sessionKey,
    JSON.stringify({ ...saved, durationDraft: { minutes: '1', seconds: '59', open: false } }),
  );
  const restored = await reloadClock();
  expect(restored.durationDraft.value).toEqual({ hours: '0', minutes: '2', open: false });
  await restored.retrySave();
  expect(restored.records.value[0]?.elapsedMs).toBe(119999);
});
