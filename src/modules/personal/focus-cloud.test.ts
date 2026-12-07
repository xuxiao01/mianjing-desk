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
import type { FocusRecord } from '@/modules/time-records/focusModel';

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
  timer.setReviewDuration({ minutes: '2', seconds: '0' });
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
    { action: 'save', roundId: 'round', elapsedMs: 120_000, shares: undefined },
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
