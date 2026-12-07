import { identity } from '@/modules/auth/session';
import { mount, type VueWrapper } from '@vue/test-utils';
import { NDatePicker } from 'naive-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import FocusStatsPage from './FocusStatsPage.vue';
import { minuteMs, tomatoFor, type FocusRecord } from './focusModel';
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

function seed(
  id: string,
  endedAt: number,
  minutes: number,
  tasks: Pick<FocusRecord, 'task' | 'parentTask'> = {},
) {
  return saveFocusRecord({
    id,
    mode: 'count-up',
    elapsedMs: minutes * minuteMs,
    openedAt: endedAt - minutes * minuteMs,
    endedAt,
    status: 'completed',
    reward: tomatoFor(minutes * minuteMs),
    ...tasks,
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
  seed('one', now.getTime(), 25, {
    task: { id: 'notes', title: '整理笔记' },
    parentTask: { id: 'project', title: '项目' },
  });
  seed('two', new Date(2026, 10, 30, 8).getTime(), 35, {
    task: { id: 'review', title: '复习算法' },
  });
  seed('three', new Date(2026, 10, 3, 10).getTime(), 50, {
    task: { id: 'read', title: '读书' },
  });
  await openStats();
  const weekly = page.get('[aria-labelledby="weekly-heading"]');
  const taskStats = page.get('[aria-labelledby="task-stats-heading"]');
  const weeklyText = weekly.text();
  expect(weeklyText).toContain('1 小时');
  expect(page.get('.period-totals').text()).toContain('2 枚');
  expect(taskStats.get('.stats-header span').text()).toBe(
    page.get('.period-navigation > span').text(),
  );
  const group = taskStats.get<HTMLDetailsElement>('details');
  expect(group.element.open).toBe(false);
  group.element.open = true;
  expect(group.get('summary .task-stats-name').text()).toBe('项目');
  expect(group.get('summary .task-stats-time').text()).toBe('25 分钟');
  expect(group.get('.task-stats-children .task-stats-name').text()).toBe('整理笔记');
  expect(group.get('.task-stats-children .task-stats-time').text()).toBe('25 分钟');
  expect(taskStats.text()).toContain('复习算法');
  expect(taskStats.text()).not.toContain('读书');
  await page.get('[aria-label="上一期"]').trigger('click');
  expect(page.get('.period-totals').text()).toContain('0 枚');
  expect(taskStats.text()).toContain('这段时间暂无任务专注记录');
  await click('月');
  expect(page.get('.period-totals').text()).toContain('25 分钟');
  expect(taskStats.text()).toContain('整理笔记');
  expect(taskStats.text()).not.toContain('复习算法');
  await click('年');
  expect(page.get('.period-totals').text()).toContain('3 枚');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(12);
  expect(taskStats.text()).toContain('读书');
  await click('日期');
  expect(page.get('.period-totals').text()).toContain('25 分钟');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(1);
  expect(taskStats.text()).not.toContain('读书');
  await click('日期范围');
  const start = page.findAllComponents(NDatePicker)[0]!;
  start.vm.$emit('update:value', new Date(2026, 10, 1).getTime());
  await nextTick();
  expect(page.get('.period-totals').text()).toContain('3 枚');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(2);
  expect(taskStats.text()).toContain('读书');
  expect(weekly.text()).toBe(weeklyText);
});

it('其他标签页删除末条记录后，统计区同步变为零值与空状态', async () => {
  seed('one', now.getTime(), 25);
  await openStats();
  deleteFocusRecord('one');
  window.dispatchEvent(new StorageEvent('storage', { key: focusRecordPrefix + 'one' }));
  await nextTick();
  expect(page.get('.weekly-metrics').text()).toContain('0 枚');
  expect(page.get('.period-totals').text()).toContain('0 分钟');
  expect(page.text()).toContain('这段时间暂无学习记录');
  expect(page.text()).toContain('这段时间暂无任务专注记录');
});

it('旧示例链接直接读取现有真实记录', async () => {
  const record = seed('one', now.getTime(), 7);
  const writes = vi.spyOn(Storage.prototype, 'setItem');
  await openStats('?demo=1');
  expect(page.find('.demo-strip').exists()).toBe(false);
  expect(page.get('.weekly-metrics').text()).toContain('7 分钟');
  expect(readFocusRecords()).toEqual([record]);
  expect(writes).not.toHaveBeenCalled();
});
