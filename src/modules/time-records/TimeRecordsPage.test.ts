import { identity } from '@/modules/auth/session';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider } from 'naive-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import TimeRecordsPage from './TimeRecordsPage.vue';
import { minuteMs, type FocusRecord } from './focusModel';
import { deleteFocusRecord, readFocusRecords, saveFocusRecord } from './focusStorage';

let page: VueWrapper | undefined;

function mountPage() {
  return mount(
    {
      render: () =>
        h(NMessageProvider, null, {
          default: () => h(NDialogProvider, null, { default: () => h(TimeRecordsPage) }),
        }),
    },
    { attachTo: document.body, global: { stubs: { transition: false, RouterLink: true } } },
  );
}

function choose(label: string) {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.n-dialog button')];
  const button = buttons.find((element) => element.textContent?.trim() === label);
  expect(button).toBeDefined();
  button!.click();
}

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
  page = mountPage();
  await nextTick();
  const action = page.get('button[aria-label^="删除"]');
  const today = page.get('[aria-labelledby="focus-today-heading"]');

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

it('按结束时间分页，删除末页唯一一条后回到上一页', async () => {
  const start = new Date(2026, 11, 5, 10).getTime();
  const records: FocusRecord[] = Array.from({ length: 21 }, (_, index) => {
    const elapsedMs = (index + 1) * minuteMs;
    const endedAt = start + index * minuteMs;
    return {
      id: 'paged-' + index,
      mode: 'count-up',
      openedAt: endedAt - elapsedMs,
      endedAt,
      elapsedMs,
      status: 'completed',
      reward: { grade: 'regular', count: 1 },
    };
  });
  for (const record of [...records.slice(10), ...records.slice(0, 10)]) {
    saveFocusRecord(record);
  }
  const wrapper = (page = mountPage());
  await nextTick();
  const durations = () => wrapper.findAll('tbody .history-duration').map((cell) => cell.text());
  const goTo = async (number: number) => {
    const item = wrapper
      .findAll('.n-pagination-item--clickable')
      .find((candidate) => candidate.text() === String(number));
    expect(item).toBeDefined();
    await item!.trigger('click');
  };
  const activePage = () => wrapper.get('.n-pagination-item--active').text();
  expect(wrapper.get('#focus-record-heading').text()).toBe('专注记录');
  expect(wrapper.get('.records-pagination').text()).toContain('共 21 条');
  expect(activePage()).toBe('1');
  expect(durations()).toEqual(Array.from({ length: 10 }, (_, index) => `${21 - index} 分钟`));
  await goTo(2);
  expect(durations()).toEqual(Array.from({ length: 10 }, (_, index) => `${11 - index} 分钟`));
  await goTo(3);
  expect(durations()).toEqual(['1 分钟']);

  await wrapper.get('tbody button[aria-label^="删除"]').trigger('click');
  choose('删除');
  await vi.waitFor(() => expect(document.querySelector('.n-dialog')).toBeNull());
  expect(activePage()).toBe('2');
  expect(wrapper.get('.records-pagination').text()).toContain('共 20 条');
  expect(durations()).toHaveLength(10);

  for (const record of records.slice(1, 11)) {
    deleteFocusRecord(record.id);
  }
  wrapper.unmount();
  const singlePage = (page = mountPage());
  await nextTick();
  expect(singlePage.get('.records-pagination').text()).toBe('共 10 条');
  expect(singlePage.find('.n-pagination').exists()).toBe(false);
  expect(singlePage.findAll('tbody tr')).toHaveLength(10);
});
