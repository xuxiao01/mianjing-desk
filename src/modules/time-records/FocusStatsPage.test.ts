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
    { attachTo: document.body, global: { plugins: [router] } },
  );
  await nextTick();
}

function seed(
  id: string,
  endedAt: number,
  elapsedMs: number,
  tasks: Pick<FocusRecord, 'task' | 'parentTask'> = {},
) {
  return saveFocusRecord({
    id,
    mode: 'count-up',
    elapsedMs,
    openedAt: endedAt - elapsedMs,
    endedAt,
    status: 'completed',
    reward: tomatoFor(elapsedMs),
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
  seed('one', now.getTime(), 25 * minuteMs, {
    task: { id: 'notes', title: '整理笔记' },
    parentTask: { id: 'project', title: '项目' },
  });
  seed('two', new Date(2026, 10, 30, 8).getTime(), 35 * minuteMs, {
    task: { id: 'review', title: '复习算法' },
  });
  seed('three', new Date(2026, 10, 3, 10).getTime(), 50 * minuteMs, {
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
  const ring = taskStats.get('.task-stats-ring');
  const group = taskStats.get<HTMLButtonElement>('button[data-task-key="task:project"]');
  expect(ring.attributes('aria-label')).toBe('全部任务 · 1 小时');
  expect(group.get('.task-stats-time').text()).toBe('25 分钟');
  expect(taskStats.text()).toContain('复习算法');
  expect(taskStats.text()).not.toContain('读书');
  await group.trigger('click');
  expect(ring.attributes('aria-label')).toBe('项目 · 25 分钟');
  expect(taskStats.get('.task-stats-list li').text()).toContain('整理笔记');
  expect(taskStats.get('.task-stats-list .task-stats-time').text()).toBe('25 分钟');
  expect(document.activeElement).toBe(taskStats.get('.task-stats-back').element);
  await click('返回全部任务');
  expect(ring.attributes('aria-label')).toBe('全部任务 · 1 小时');
  expect(document.activeElement).toBe(
    taskStats.get('button[data-task-key="task:project"]').element,
  );
  await taskStats.get('button[data-task-key="task:project"]').trigger('click');
  await page.get('[aria-label="上一期"]').trigger('click');
  expect(page.get('.period-totals').text()).toContain('0 枚');
  expect(taskStats.text()).toContain('这段时间暂无任务专注记录');
  await click('月');
  expect(page.get('.period-totals').text()).toContain('25 分钟');
  expect(taskStats.text()).toContain('整理笔记');
  expect(taskStats.find('.task-stats-back').exists()).toBe(false);
  expect(taskStats.text()).not.toContain('复习算法');
  await click('年');
  expect(page.get('.period-totals').text()).toContain('3 枚');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(12);
  expect(taskStats.get('.task-stats-ring').attributes('aria-label')).toBe(
    '全部任务 · 1 小时 50 分钟',
  );
  expect(taskStats.text()).toContain('读书');
  await taskStats.get('button[data-task-key="task:project"]').trigger('click');
  await click('日期');
  expect(page.get('.period-totals').text()).toContain('25 分钟');
  expect(taskStats.get('.task-stats-ring').attributes('aria-label')).toBe('项目 · 25 分钟');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(1);
  expect(taskStats.text()).not.toContain('读书');
  await click('日期范围');
  const start = page.findAllComponents(NDatePicker)[0]!;
  start.vm.$emit('update:value', new Date(2026, 10, 1).getTime());
  await nextTick();
  expect(page.get('.period-totals').text()).toContain('3 枚');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(2);
  expect(taskStats.get('.task-stats-ring').attributes('aria-label')).toBe('项目 · 25 分钟');
  await click('返回全部任务');
  expect(taskStats.text()).toContain('读书');
  expect(weekly.text()).toBe(weeklyText);
});

it('仅有一个父任务时直接展示各段的整秒时长及匹配色块', async () => {
  const parentTask = { id: 'project', title: '项目' };
  for (const [id, title, seconds] of [
    ['hku', '港大-项目', 4090],
    ['personal', '个人-项目', 3797],
    ['perfect', '完美世界-项目', 2292],
    ['short', '不足一秒的任务', 0.4],
  ] as const) {
    seed(id, now.getTime(), seconds * 1000, { parentTask, task: { id, title } });
  }
  await openStats();
  const taskStats = page.get('[aria-labelledby="task-stats-heading"]');
  const ring = taskStats.get<HTMLElement>('.task-stats-ring');
  expect(ring.attributes('aria-label')).toBe('项目 · 2 小时 49 分钟 39 秒');
  const fill = ring.element.style.getPropertyValue('--ring-fill');
  expect(fill).toMatch(/^conic-gradient\(/);
  expect(fill.match(/#[0-9a-f]{6}/g)).toHaveLength(3);
  expect(taskStats.findAll('.task-stats-time').map((row) => row.text())).toEqual([
    '1 小时 8 分钟 10 秒',
    '1 小时 3 分钟 17 秒',
    '38 分钟 12 秒',
    '0 秒',
  ]);
  expect(taskStats.find('.task-stats-back').exists()).toBe(false);
});

it('详情保留直接计时和未分项的历史用时', async () => {
  const parentTask = { id: 'parent', title: '项目' };
  seed('direct', now.getTime(), 1000, { task: parentTask });
  seed('historical', now.getTime(), 2000, { parentTask });
  await openStats();
  const taskStats = page.get('[aria-labelledby="task-stats-heading"]');
  expect(taskStats.get('.task-stats-ring').attributes('aria-label')).toBe('项目 · 3 秒');
  expect(taskStats.findAll('.task-stats-list li').map((row) => row.text())).toEqual([
    '直接计时1 秒',
    '历史未分项2 秒',
  ]);
});

it('其他标签页删除末条记录后，统计区同步变为零值与空状态', async () => {
  seed('one', now.getTime(), 25 * minuteMs);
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
  const record = seed('one', now.getTime(), 7 * minuteMs);
  const writes = vi.spyOn(Storage.prototype, 'setItem');
  await openStats('?demo=1');
  expect(page.find('.demo-strip').exists()).toBe(false);
  expect(page.get('.weekly-metrics').text()).toContain('7 分钟');
  expect(readFocusRecords()).toEqual([record]);
  expect(writes).not.toHaveBeenCalled();
});
