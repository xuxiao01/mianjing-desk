import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { queryClient } from '@/app/query-client';
import { identity } from '@/modules/auth/session';
import { ApiError } from '@/shared/api/http';
import { personalApi } from './api';
import { saveFocusRecord } from '@/modules/time-records/focusStorage';
import { useFocusClock, useFocusTimer } from '@/modules/time-records/useFocusTimer';
import { minuteMs, type FocusRecord } from '@/modules/time-records/focusModel';

const cloudSessionKey = 'mianjing.focus-session.cloud.v1.2';
const localSessionKey = 'mianjing.focus-session.v1';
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

function advance(ms: number) {
  vi.setSystemTime(Date.now() + ms);
  window.dispatchEvent(new Event('pageshow'));
}

beforeEach(() => {
  queryClient.clear();
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 6, 10));
  identity.value = admin;
});

afterEach(() => {
  wrapper?.unmount();
  identity.value = null;
  queryClient.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('专注记录按身份保存', () => {
  it('确认后才保存子任务，失败刷新后以同一 UUID、用时和父任务快照重试', async () => {
    const read = vi.spyOn(personalApi, 'records').mockResolvedValue([]);
    let rejectSave!: (reason: Error) => void;
    const save = vi.spyOn(personalApi, 'saveRecord').mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectSave = reject;
        }),
    );
    const timer = openClock();
    await flushPromises();

    const parentTask = { id: 'my-project', title: '项目' };
    const task = { id: 'subtask', title: '验证' };
    const openedAt = Date.now();
    timer.toggle(task, undefined, parentTask);
    advance(3000);
    timer.toggle();
    advance(5000);
    expect(save).not.toHaveBeenCalled();
    expect(timer.time.value).toBe('00:00:03');
    timer.endRound();
    timer.setReviewDuration({ minutes: '26', seconds: '0' });
    expect(save).not.toHaveBeenCalled();

    const id = timer.session.value.pending?.id;
    const input = {
      openedAt,
      endedAt: Date.now(),
      elapsedMs: 26 * minuteMs,
      mode: 'count-up',
      status: 'completed',
      task,
      parentTask,
    } as const;
    expect(id).toBeTruthy();
    const submitted = timer.retrySave();
    await timer.retrySave();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenNthCalledWith(1, id, input);
    rejectSave(new ApiError('网络失败', 0));
    await submitted;
    expect(timer.saveError.value).toContain('本轮用时已保留');
    expect(JSON.parse(sessionStorage.getItem(cloudSessionKey)!).pending.id).toBe(id);
    expect(sessionStorage.getItem(localSessionKey)).toBeNull();

    wrapper?.unmount();
    const restored = openClock();
    restored.setReviewDuration({ minutes: '30' });
    expect(restored.durationDraft.value?.minutes).toBe('26');
    const saved: FocusRecord = { id: id!, ...input, reward: { grade: 'silver', count: 1 } };
    read.mockResolvedValue([saved]);
    save.mockResolvedValueOnce(saved);
    await restored.retrySave();
    await flushPromises();
    expect(save).toHaveBeenNthCalledWith(2, id, input);
    expect(restored.records.value).toEqual([saved]);
    expect(restored.session.value.pending).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('切到游客时忽略迟到的云端保存响应并保持本地记录', async () => {
    const local: FocusRecord = {
      id: 'guest-local',
      openedAt: Date.now() - 1500,
      endedAt: Date.now(),
      elapsedMs: 1500,
      mode: 'count-up',
      status: 'completed',
      reward: { grade: 'regular', count: 0.5 },
    };
    saveFocusRecord(local);
    vi.spyOn(personalApi, 'records').mockResolvedValue([]);
    let resolveSave!: (value: FocusRecord) => void;
    vi.spyOn(personalApi, 'saveRecord').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    const timer = openClock();
    await flushPromises();
    expect(timer.records.value).toEqual([]);
    timer.toggle();
    advance(2000);
    timer.endRound();
    const pending = timer.session.value.pending!;
    const submitted = timer.retrySave();
    expect(timer.saving.value).toBe(true);
    identity.value = guest;
    expect(timer.records.value).toEqual([local]);
    expect(timer.session.value.pending).toBeNull();
    resolveSave(pending);
    await submitted;
    expect(timer.records.value).toEqual([local]);
    expect(timer.lastRecord.value).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(cloudSessionKey)!).pending.id).toBe(pending.id);
    expect(sessionStorage.getItem(localSessionKey)).toBeNull();
  });
});
