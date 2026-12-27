import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { queryClient } from '@/app/query-client';
import { identity } from '@/modules/auth/session';
import { ApiError } from '@/shared/api/http';
import { personalApi } from './api';
import { focusAccountApi, type AccountFocusSnapshot } from '@/modules/time-records/focusAccount';
import { saveFocusRecord } from '@/modules/time-records/focusStorage';
import { useFocusClock, useFocusTimer } from '@/modules/time-records/useFocusTimer';
import { minuteMs, type FocusRecord } from '@/modules/time-records/focusModel';

const admin = {
  role: 'admin',
  user: { id: 2, email: 'admin@example.test', username: '本地测试' },
  isAdmin: true,
  canEdit: true,
} as const;
const guest = { role: 'guest', user: null, isAdmin: false, canEdit: false } as const;

let wrapper: VueWrapper | undefined;
function openClock() {
  let timer!: ReturnType<typeof useFocusTimer>;
  wrapper = mount({
    setup() {
      useFocusClock();
      timer = useFocusTimer();
      return () => h('div');
    },
  });
  return timer;
}

const start = Date.UTC(2026, 11, 6, 2);
const idle: AccountFocusSnapshot = {
  revision: 0,
  serverNow: start,
  statsTimeZone: 'Asia/Shanghai',
  phase: 'idle',
  mode: 'count-up',
  minutes: 25,
  selectedTaskId: null,
  excludedSubtaskIds: [],
  round: null,
  pending: null,
  editableDuration: false,
};
const pause: AccountFocusSnapshot = {
  ...idle,
  revision: 2,
  phase: 'paused',
  serverNow: start + 3000,
  round: { id: 'round', openedAt: start, elapsedMs: 3000, runningSince: null },
};
const record: FocusRecord = {
  id: 'round',
  openedAt: start,
  endedAt: start + 10_000,
  elapsedMs: 3000,
  mode: 'count-up',
  status: 'completed',
  reward: { grade: 'regular', count: 0.5 },
};
const review: AccountFocusSnapshot = {
  ...idle,
  revision: 3,
  phase: 'review',
  round: null,
  pending: record,
  editableDuration: true,
};

beforeEach(() => {
  queryClient.clear();
  localStorage.clear();
  sessionStorage.clear();
  identity.value = admin;
  vi.spyOn(personalApi, 'records').mockResolvedValue([]);
});

afterEach(() => {
  wrapper?.unmount();
  identity.value = null;
  queryClient.clear();
  vi.restoreAllMocks();
});

it('读取服务器暂停状态，旧标签页尚未保存的计时不导入云端', async () => {
  const localKey = 'mianjing.focus-session.cloud.v1.2';
  sessionStorage.setItem(localKey, JSON.stringify({ ...idle, round: { id: 'old-local' } }));
  const read = vi
    .spyOn(focusAccountApi, 'status')
    .mockResolvedValueOnce(pause)
    .mockResolvedValue(review);
  const timer = openClock();
  await flushPromises();
  expect(timer.time.value).toBe('00:00:03');
  expect(timer.session.value.round?.id).toBe('round');
  expect(read).toHaveBeenCalledTimes(1);
  await timer.refreshAccount();
  expect(timer.session.value.pending?.id).toBe('round');
  expect(timer.durationDraft.value?.open).toBe(false);
  expect(JSON.parse(sessionStorage.getItem(localKey)!).round.id).toBe('old-local');
});

it('根据版本提交确认，网络失败保留正在编辑的时长并可重试', async () => {
  vi.spyOn(focusAccountApi, 'status').mockResolvedValue(review);
  const save = vi.spyOn(focusAccountApi, 'send').mockRejectedValueOnce(new ApiError('网络失败', 0));
  const timer = openClock();
  await flushPromises();
  timer.setReviewDuration({ hours: '0', minutes: '2' });
  await timer.retrySave();
  await flushPromises();
  expect(timer.saveError.value).toContain('网络失败');
  expect(timer.durationDraft.value?.minutes).toBe('2');
  save.mockResolvedValueOnce({
    session: { ...idle, revision: 4 },
    record: { ...record, elapsedMs: 120_000 },
  });
  await timer.retrySave();
  expect(save).toHaveBeenCalledWith(
    {
      action: 'save',
      roundId: 'round',
      elapsedMs: 120_000,
      fromMs: start,
      toMs: start + 120_000,
      shares: undefined,
    },
    3,
  );
  expect(timer.session.value.pending).toBeNull();
  expect(timer.lastRecord.value?.elapsedMs).toBe(120_000);
});

it('切换游客后忽略迟到的云端响应，保留游客记录', async () => {
  vi.spyOn(focusAccountApi, 'status').mockResolvedValue(review);
  saveFocusRecord({ ...record, id: 'guest-local' });
  let resolveSave!: (result: { session: AccountFocusSnapshot; record: FocusRecord }) => void;
  vi.spyOn(focusAccountApi, 'send').mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
  );
  const timer = openClock();
  await flushPromises();
  const saved = timer.retrySave();
  identity.value = guest;
  resolveSave({ session: { ...idle, revision: 4 }, record });
  await saved;
  expect(timer.records.value.map(({ id }) => id)).toEqual(['guest-local']);
  expect(timer.lastRecord.value).toBeNull();
});

it('账号刷新后仅恢复相同轮次的补选与锁定，保存按原任务加补选顺序提交', async () => {
  const parentTask = { id: 'parent', title: '项目' };
  const task = { id: 'a', title: '原任务' };
  const pending = { ...record, task, parentTask };
  const added = {
    id: 'b',
    title: '补选任务',
    parentId: parentTask.id,
    createdAt: start,
    completedAt: null,
  };
  vi.spyOn(focusAccountApi, 'status').mockResolvedValue({ ...review, pending });
  const send = vi
    .spyOn(focusAccountApi, 'send')
    .mockRejectedValueOnce(new ApiError('补选的子任务已不可用', 409));
  let timer = openClock();
  await flushPromises();
  timer.setReviewOpen(true);
  timer.addReviewTask(added);
  timer.addReviewTask(added);
  timer.addReviewTask({ ...added, id: 'c', parentId: 'other' });
  timer.setReviewDuration({ hours: '1', minutes: '5' });
  timer.changePercent(1, 30);
  timer.fixShare(1);
  timer.setReviewOpen(false);
  wrapper!.unmount();
  timer = openClock();
  await flushPromises();
  expect(timer.reviewOpen.value).toBe(false);
  expect(timer.reviewRecord.value?.elapsedMs).toBe(65 * minuteMs);
  expect(timer.reviewRecord.value?.allocations?.map((row) => row.percent)).toEqual([70, 30]);
  expect(timer.allocationDraft.value).toMatchObject({ addedTaskIds: ['b'], fixedTaskIds: ['b'] });
  timer.setReviewOpen(true);
  await timer.retrySave();
  expect(send).toHaveBeenCalledWith(
    {
      action: 'save',
      roundId: 'round',
      elapsedMs: 65 * minuteMs,
      fromMs: start,
      toMs: start + 65 * minuteMs,
      shares: [70, 30],
      additionalTaskIds: ['b'],
    },
    3,
  );
  expect(timer.saveError.value).toContain('不可用');
  expect(timer.reviewOpen.value).toBe(true);
  timer.removeReviewTask('b');
  expect(timer.reviewRecord.value?.task).toEqual(task);
  send.mockResolvedValueOnce({ session: { ...idle, revision: 4 }, record: pending });
  await timer.retrySave();
  expect(send.mock.lastCall?.[0]).not.toHaveProperty('additionalTaskIds');
  expect(sessionStorage.getItem('mianjing.focus-review.v1.2')).toBeNull();
});

it('服务器已有另一轮待确认记录时丢弃上一轮草稿', async () => {
  const status = vi.spyOn(focusAccountApi, 'status').mockResolvedValue(review);
  let timer = openClock();
  await flushPromises();
  timer.setReviewDuration({ hours: '99', minutes: '1' });
  wrapper!.unmount();
  status.mockResolvedValue({ ...review, pending: { ...record, id: 'another-round' } });
  timer = openClock();
  await flushPromises();
  expect(timer.reviewRecord.value?.elapsedMs).toBe(record.elapsedMs);
});

it('账号恢复旧版已编辑草稿时保留原秒数，刷新后仍能精确提交', async () => {
  vi.spyOn(focusAccountApi, 'status').mockResolvedValue(review);
  sessionStorage.setItem(
    'mianjing.focus-review.v1.2',
    JSON.stringify({
      roundId: 'round',
      revision: 3,
      durationDraft: { minutes: '115', seconds: '44' },
    }),
  );
  let timer = openClock();
  await flushPromises();
  expect(timer.durationDraft.value).toMatchObject({ hours: '1', minutes: '56' });
  expect(timer.reviewRecord.value?.elapsedMs).toBe(6944000);
  timer.setReviewOpen(false);
  wrapper!.unmount();
  timer = openClock();
  await flushPromises();
  const save = vi
    .spyOn(focusAccountApi, 'send')
    .mockResolvedValue({ session: { ...idle, revision: 4 }, record });
  await timer.retrySave();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ elapsedMs: 6944000 }), 3);
});

it('校正时间跨刷新保留，重新分配与撤销都仅修改当前草稿', async () => {
  const allocations = ['a', 'b', 'c'].map((id, i) => ({ id, title: id, percent: [20, 40, 40][i] }));
  vi.spyOn(focusAccountApi, 'status').mockResolvedValue({
    ...review,
    pending: { ...record, allocations },
  });
  const send = vi.spyOn(focusAccountApi, 'send');
  let timer = openClock();
  await flushPromises();
  timer.setRange(start - 30 * minuteMs, start + 60 * minuteMs);
  timer.fixShare(0);
  timer.applyShares([20, 60, 20]);
  expect(timer.reviewRecord.value?.elapsedMs).toBe(90 * minuteMs);
  expect(timer.fixedShares.value.has(0)).toBe(true);
  wrapper!.unmount();
  timer = openClock();
  await flushPromises();
  expect(timer.reviewRange.value).toEqual({
    changed: true,
    fromMs: start - 30 * minuteMs,
    toMs: start + 60 * minuteMs,
  });
  expect(timer.reviewRecord.value?.allocations?.map((r) => r.percent)).toEqual([20, 60, 20]);
  timer.applyShares([20, 40, 40], ['a']);
  expect(timer.reviewRecord.value?.allocations?.map((r) => r.percent)).toEqual([20, 40, 40]);
  expect(send).not.toHaveBeenCalled();
});

it('历史独立于计时版本，更新失败时下次重试，同一版本不重读，降级兼容旧端', async () => {
  const status = vi
    .spyOn(focusAccountApi, 'status')
    .mockResolvedValue({ ...idle, recordsRevision: '0' });
  const list = vi
    .mocked(personalApi.records)
    .mockResolvedValue({ recordsRevision: '0', records: [record] });
  const timer = openClock();
  await flushPromises();
  await timer.refreshAccount();
  expect(list).toHaveBeenCalledTimes(1);
  expect(timer.records.value).toHaveLength(1);
  status.mockResolvedValue({ ...idle, recordsRevision: '1' });
  list
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ recordsRevision: '1', records: [] });
  await timer.refreshAccount();
  await flushPromises();
  expect(timer.records.value).toHaveLength(1);
  await timer.refreshAccount();
  await flushPromises();
  expect(timer.records.value).toHaveLength(0);
  await timer.refreshAccount();
  expect(list).toHaveBeenCalledTimes(3);
  status.mockResolvedValue(idle);
  list.mockResolvedValue([record]);
  await timer.refreshAccount();
  await flushPromises();
  expect(timer.records.value).toEqual([record]);
});

it('前台空闲十秒同步，切换到活跃会话后每三秒同步', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const status = vi
      .spyOn(focusAccountApi, 'status')
      .mockResolvedValue({ ...idle, recordsRevision: '0' });
    vi.mocked(personalApi.records).mockResolvedValue({ recordsRevision: '0', records: [] });
    openClock();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(9999);
    expect(status).toHaveBeenCalledTimes(1);
    status.mockResolvedValue({ ...pause, recordsRevision: '0' });
    await vi.advanceTimersByTimeAsync(1);
    expect(status).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3000);
    expect(status).toHaveBeenCalledTimes(3);
    expect(personalApi.records).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
