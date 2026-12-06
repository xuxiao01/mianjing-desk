import { identity } from '@/modules/auth/session';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { NDatePicker } from 'naive-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import FocusStatsPage from './FocusStatsPage.vue';
import { minuteMs, tomatoFor } from './focusModel';
import {
  deleteFocusRecord,
  focusRecordPrefix,
  readFocusRecords,
  saveFocusRecord,
} from './focusStorage';
import { useFocusClock } from './useFocusTimer';

const now = new Date(2026, 11, 5, 12);
let page: VueWrapper;

async function openStats(query = '') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/time-records/stats', component: FocusStatsPage },
      { path: '/time-records', component: { render: () => null } },
    ],
  });
  await router.push('/time-records/stats' + query);
  page = mount(
    {
      setup() {
        useFocusClock();
        return () => h(FocusStatsPage);
      },
    },
    { global: { plugins: [router] } },
  );
  await nextTick();
}

function seed(id: string, endedAt: number, minutes: number) {
  return saveFocusRecord({
    id,
    mode: 'count-up',
    elapsedMs: minutes * minuteMs,
    openedAt: endedAt - minutes * minuteMs,
    endedAt,
    status: 'completed',
    reward: tomatoFor(minutes * minuteMs),
  });
}

async function click(label: string) {
  const button = page.findAll('button').find((item) => item.text() === label);
  expect(button).toBeDefined();
  await button!.trigger('click');
}

beforeEach(() => {
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  page?.unmount();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('切换周月年及单日、日期范围时，顶部本周概览不变', async () => {
  seed('one', now.getTime(), 25);
  seed('two', new Date(2026, 10, 30, 8).getTime(), 35);
  seed('three', new Date(2026, 10, 3, 10).getTime(), 50);
  await openStats();
  const weekly = page.get('[aria-labelledby="weekly-heading"]');
  const weeklyText = weekly.text();
  expect(weeklyText).toContain('1 小时');
  expect(page.get('.period-totals').text()).toContain('2 枚');
  await page.get('[aria-label="上一期"]').trigger('click');
  expect(page.get('.period-totals').text()).toContain('0 枚');
  await click('月');
  expect(page.get('.period-totals').text()).toContain('25 分钟');
  await click('年');
  expect(page.get('.period-totals').text()).toContain('3 枚');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(12);
  await click('日期');
  expect(page.get('.period-totals').text()).toContain('25 分钟');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(1);
  await click('日期范围');
  const start = page.findAllComponents(NDatePicker)[0]!;
  start.vm.$emit('update:value', new Date(2026, 10, 1).getTime());
  await nextTick();
  expect(page.get('.period-totals').text()).toContain('3 枚');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(2);
  expect(weekly.text()).toBe(weeklyText);
});

it('其他标签页删除末条记录后，两个统计区同步变为零值与空状态', async () => {
  seed('one', now.getTime(), 25);
  await openStats();
  deleteFocusRecord('one');
  window.dispatchEvent(new StorageEvent('storage', { key: focusRecordPrefix + 'one' }));
  await nextTick();
  expect(page.get('.weekly-metrics').text()).toContain('0 枚');
  expect(page.get('.period-totals').text()).toContain('0 分钟');
  expect(page.text()).toContain('这段时间暂无学习记录');
});

it('示例视图与真实统计分开，切换数据来源不会写入存储', async () => {
  const record = seed('one', now.getTime(), 7);
  const writes = vi.spyOn(Storage.prototype, 'setItem');
  await openStats('?demo=1');
  expect(page.get('.demo-strip').text()).toContain('示例数据');
  expect(page.get('.weekly-metrics').text()).not.toContain('7 分钟');
  await page.get('.demo-strip a').trigger('click');
  await flushPromises();
  expect(page.find('.demo-strip').exists()).toBe(false);
  expect(page.get('.weekly-metrics').text()).toContain('7 分钟');
  expect(readFocusRecords()).toEqual([record]);
  expect(writes).not.toHaveBeenCalled();
});
