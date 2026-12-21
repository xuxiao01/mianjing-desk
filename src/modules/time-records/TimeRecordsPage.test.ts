import { queryClient } from '@/app/query-client';
import { identity } from '@/modules/auth/session';
import { personalApi, personalKeys } from '@/modules/personal/api';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider } from 'naive-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import TimeRecordsPage from './TimeRecordsPage.vue';
import { minuteMs, type FocusRecord } from './focusModel';
import { readFocusRecords, saveFocusRecord } from './focusStorage';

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

async function requestDelete(action: { trigger: (event: string) => Promise<void> }) {
  await action.trigger('click');
  const menu = document.querySelector<HTMLButtonElement>('.history-delete');
  expect(menu).not.toBeNull();
  menu!.click();
  await nextTick();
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
  const action = page.get('.history-more');
  const today = page.get('[aria-labelledby="focus-today-heading"]');

  await requestDelete(action);
  expect(document.querySelector('.n-dialog')?.textContent).toContain('专注 25 分钟');
  choose('取消');
  await vi.waitFor(() => expect(document.querySelector('.n-dialog')).toBeNull());
  expect(readFocusRecords()).toEqual([record]);
  expect(today.text()).toContain('25 分钟');

  await requestDelete(action);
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
  expect(document.querySelector('.n-message__content')?.textContent).toBe('已删除专注记录');
  expect(readFocusRecords()).toEqual([]);
  expect(page.text()).toContain('暂无学习记录');
  expect(today.text()).toContain('0 分钟');
  expect(today.text()).toContain('番茄收获0 枚');
  expect(today.text()).toContain('普通番茄0 枚');
});

it('昨日开始、今日才结束的专注不计入今日时长和番茄', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 13, 10));
  saveFocusRecord({
    id: 'ended-next-day',
    mode: 'count-up',
    openedAt: new Date(2026, 11, 12, 20, 0, 40).getTime(),
    endedAt: Date.now(),
    elapsedMs: 45 * minuteMs + 44_000,
    status: 'completed',
    reward: { grade: 'silver', count: 1 },
  });
  page = mountPage();
  await nextTick();
  expect(page.get('.history-date').text()).toBe('12月12日');
  const today = page.get('[aria-labelledby="focus-today-heading"]').text();
  expect(today).toContain('0 分钟');
  expect(today).toContain('番茄收获0 枚');
  expect(today).toContain('银番茄0 枚');
});

it('同一天 21 条记录完整展开，按全天汇总并支持收起', async () => {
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
  expect(wrapper.get('#focus-record-heading').text()).toBe('专注记录');
  expect(wrapper.get('.records-pagination').text()).toContain('共 21 条');
  expect(wrapper.find('.n-pagination').exists()).toBe(false);
  expect(wrapper.findAll('.day-toggle')).toHaveLength(1);
  const toggle = wrapper.get('.day-toggle');
  expect(toggle.text()).toContain('3 小时 51 分钟');
  expect(toggle.text()).toContain('普通番茄21 枚');
  expect(wrapper.findAll('.history-duration').map((cell) => cell.text())).toEqual(
    Array.from({ length: 21 }, (_, index) => `${21 - index} 分钟`),
  );
  await toggle.trigger('click');
  expect(toggle.attributes('aria-expanded')).toBe('false');
  expect(wrapper.findAll('.history-row')).toHaveLength(0);
  await toggle.trigger('click');
  expect(wrapper.findAll('.history-row')).toHaveLength(21);
});

it('只默认展开最新一天，可独立展开多日；每页 7 个有记录的日期，删空末页自动回退', async () => {
  for (let i = 0; i < 15; i++) {
    const openedAt = new Date(2026, 11, 21 - i * 2, 10).getTime();
    saveFocusRecord({
      id: 'day-' + i,
      openedAt,
      endedAt: openedAt + minuteMs,
      elapsedMs: minuteMs,
      status: 'completed',
      mode: 'count-up',
      reward: { grade: 'regular', count: 1 },
    });
  }
  const wrapper = (page = mountPage());
  await nextTick();
  const toggles = () => wrapper.findAll('.day-toggle');
  const goTo = async (number: number) => {
    const item = wrapper
      .findAll('.n-pagination-item--clickable')
      .find((el) => el.text() === String(number));
    expect(item).toBeDefined();
    await item!.trigger('click');
  };
  expect(toggles()).toHaveLength(7);
  expect(wrapper.get('.history-date').text()).toBe('12月21日');
  expect(wrapper.findAll('.history-row')).toHaveLength(1);
  await toggles()[1]!.trigger('click');
  expect(wrapper.findAll('.history-row')).toHaveLength(2);
  await toggles()[0]!.trigger('click');
  await goTo(2);
  expect(toggles()).toHaveLength(7);
  expect(wrapper.get('.history-date').text()).toBe('12月7日');
  await goTo(3);
  expect(toggles()).toHaveLength(1);
  await toggles()[0]!.trigger('click');
  await requestDelete(wrapper.get('.history-more'));
  choose('删除');
  await vi.waitFor(() => expect(document.querySelector('.n-dialog')).toBeNull());
  expect(wrapper.get('.n-pagination-item--active').text()).toBe('2');
  expect(wrapper.get('.records-pagination').text()).toContain('共 14 条');
  await goTo(1);
  expect(toggles()[0]!.attributes('aria-expanded')).toBe('false');
  expect(toggles()[1]!.attributes('aria-expanded')).toBe('true');
});

it('时间列用开始日期和开始时间加专注时长，并兼容没有开始时间的记录', async () => {
  const records = [
    {
      id: 'edited',
      openedAt: new Date(2026, 11, 9, 12, 5, 40).getTime(),
      endedAt: new Date(2026, 11, 9, 12, 5, 50).getTime(),
      elapsedMs: 25 * minuteMs + 4000,
    },
    {
      id: 'resumed',
      openedAt: new Date(2026, 11, 8, 15, 49, 14).getTime(),
      endedAt: new Date(2026, 11, 9, 10, 1, 50).getTime(),
      elapsedMs: 164 * minuteMs + 44_000,
    },
    {
      id: 'cross-midnight',
      openedAt: new Date(2026, 11, 8, 23, 50).getTime(),
      endedAt: new Date(2026, 11, 9, 0, 45).getTime(),
      elapsedMs: 25 * minuteMs,
    },
    {
      id: 'legacy',
      openedAt: null,
      endedAt: new Date(2026, 11, 8, 17).getTime(),
      elapsedMs: 25 * minuteMs,
    },
  ];
  for (const record of records) {
    saveFocusRecord({
      ...record,
      mode: 'count-up',
      status: 'completed',
      reward: { grade: 'regular', count: 1 },
    });
  }

  const wrapper = (page = mountPage());
  await nextTick();
  expect(wrapper.findAll('.history-date').map((el) => el.text())).toEqual(['12月9日', '12月8日']);
  expect(wrapper.findAll('.history-row')).toHaveLength(1);
  await wrapper.findAll('.day-toggle')[1]!.trigger('click');
  const rows = wrapper.findAll('.history-row');
  expect(rows.map((row) => row.get('.record-detail').text())).toEqual([
    '12:05 – 12:30',
    '23:50 – 2026/12/09 00:15',
    '未记录开始时间',
    '15:49 – 18:33',
  ]);
  const action = rows[3]!.get('.history-more');
  expect(action.attributes('aria-label')).toContain('2026/12/08 15:49 – 18:33');
  await requestDelete(action);
  expect(document.querySelector('.n-dialog')?.textContent).toContain(
    '2026/12/08 15:49 – 18:33 · 专注 2 小时 45 分钟',
  );
});

it('账号记录按上海时区显示开始日期和计算出的跨日时间', async () => {
  identity.value = {
    role: 'admin',
    user: { id: 1, email: 'focus@example.test', username: 'focus' },
    isAdmin: true,
    canEdit: true,
  };
  vi.spyOn(personalApi, 'tasks').mockResolvedValue([]);
  vi.spyOn(personalApi, 'records').mockResolvedValue([
    {
      id: 'shanghai-midnight',
      openedAt: Date.UTC(2026, 11, 8, 15, 50),
      endedAt: Date.UTC(2026, 11, 9, 15, 50),
      elapsedMs: 25 * minuteMs,
      mode: 'count-up',
      status: 'completed',
      reward: { grade: 'regular', count: 1 },
    },
  ]);
  const wrapper = (page = mountPage());
  await vi.waitFor(() => {
    expect(wrapper.get('.history-date').text()).toBe('12月8日');
    expect(wrapper.get('.record-detail').text()).toBe('23:50 – 2026/12/09 00:15');
  });
});

it('后台同步不重置手动折叠，切换账号按新账号最近一天展开', async () => {
  const user = (id: number) => ({
    role: 'admin' as const,
    user: { id, email: 'timer@example.test', username: 'timer' },
    isAdmin: true,
    canEdit: true,
  });
  const record: FocusRecord = {
    id: 'one',
    mode: 'count-up',
    openedAt: Date.UTC(2026, 11, 21, 3),
    endedAt: Date.UTC(2026, 11, 21, 4),
    elapsedMs: 60 * minuteMs,
    status: 'completed',
    reward: { grade: 'gold', count: 1 },
  };
  identity.value = user(42);
  vi.spyOn(personalApi, 'tasks').mockResolvedValue([]);
  vi.spyOn(personalApi, 'records').mockResolvedValue([record]);
  const wrapper = (page = mountPage());
  await vi.waitFor(() => expect(wrapper.findAll('.history-row')).toHaveLength(1));
  await wrapper.get('.day-toggle').trigger('click');
  const refreshed = [{ ...record, id: 'two' }, record];
  vi.mocked(personalApi.records).mockResolvedValue(refreshed);
  await queryClient.invalidateQueries({ queryKey: personalKeys.records(42) });
  await vi.waitFor(() => expect(wrapper.get('.day-toggle').text()).toContain('2 小时'));
  expect(wrapper.findAll('.history-row')).toHaveLength(0);
  identity.value = user(43);
  await vi.waitFor(() => expect(wrapper.findAll('.history-row')).toHaveLength(2));
});

it('跨年分页中的日期标出年份，避免同月同日混淆', async () => {
  for (const year of [2025, 2026]) {
    const openedAt = new Date(year, 11, 21, 10).getTime();
    saveFocusRecord({
      id: String(year),
      mode: 'countdown',
      openedAt,
      endedAt: openedAt + minuteMs,
      elapsedMs: minuteMs,
      status: 'ended-early',
      reward: null,
    });
  }
  const wrapper = (page = mountPage());
  await nextTick();
  expect(wrapper.findAll('.history-date').map((el) => el.text())).toEqual([
    '2026年12月21日',
    '2025年12月21日',
  ]);
  expect(wrapper.get('.day-total').text()).toContain('0 枚番茄');
});
