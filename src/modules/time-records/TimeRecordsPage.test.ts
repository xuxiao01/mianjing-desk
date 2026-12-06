import { identity } from '@/modules/auth/session';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider } from 'naive-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import TimeRecordsPage from './TimeRecordsPage.vue';
import { minuteMs, type FocusRecord } from './focusModel';
import { readFocusRecords, saveFocusRecord } from './focusStorage';

let page: VueWrapper | undefined;

beforeEach(() => {
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
});

afterEach(() => {
  page?.unmount();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

it('取消保留记录，删除失败可重试，确认后更新今日统计和空状态', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 10));
  const record: FocusRecord = {
    id: 'test-round',
    mode: 'count-up',
    openedAt: Date.now() - 25 * minuteMs,
    endedAt: Date.now(),
    elapsedMs: 25 * minuteMs,
    status: 'completed',
    reward: { grade: 'regular', count: 1 },
  };
  saveFocusRecord(record);
  page = mount(
    {
      render: () =>
        h(NMessageProvider, null, {
          default: () => h(NDialogProvider, null, { default: () => h(TimeRecordsPage) }),
        }),
    },
    { attachTo: document.body, global: { stubs: { transition: false, RouterLink: true } } },
  );
  await nextTick();
  const action = page.get('button[aria-label^="删除"]');
  const today = page.get('[aria-labelledby="focus-today-heading"]');
  function choose(label: string) {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.n-dialog button')];
    const button = buttons.find((element) => element.textContent?.trim() === label);
    expect(button).toBeDefined();
    button!.click();
  }

  await action.trigger('click');
  expect(document.querySelector('.n-dialog')?.textContent).toContain('专注 25 分钟');
  choose('取消');
  await vi.waitFor(() => expect(document.querySelector('.n-dialog')).toBeNull());
  expect(readFocusRecords()).toEqual([record]);
  expect(today.text()).toContain('25 分钟');

  await action.trigger('click');
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  choose('删除');
  await flushPromises();
  expect(readFocusRecords()).toEqual([record]);
  expect(action.element.isConnected).toBe(true);
  expect(document.body.textContent).toContain('删除失败，请重试。');
  write.mockRestore();
  choose('删除');
  await flushPromises();
  expect(readFocusRecords()).toEqual([]);
  expect(page.text()).toContain('暂无学习记录');
  expect(today.text()).toContain('0 分钟');
  expect(today.text()).toContain('番茄收获0 枚');
  expect(today.text()).toContain('普通番茄0 枚');
});
