import { identity } from '@/modules/auth/session';
import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import FocusStatsPage from './FocusStatsPage.vue';
import { minuteMs, tomatoFor, type FocusRecord } from './focusModel';
import { focusStatsPreferenceKey } from './focusStatsPreference';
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

async function openCalendar() {
  await page.get('.period-date-trigger').trigger('click');
  await nextTick();
  const panel = document.querySelector<HTMLElement>('.period-date-panel');
  expect(panel).not.toBeNull();
  return panel!;
}

function calendarDay(panel: HTMLElement, date: Date) {
  const button = panel.querySelector<HTMLButtonElement>(`[data-day="${date.getTime()}"]`);
  expect(button).not.toBeNull();
  return button!;
}

async function calendarAction(panel: HTMLElement, label: string) {
  const button = [...panel.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
  );
  expect(button).toBeDefined();
  button!.click();
  await nextTick();
}

beforeEach(() => {
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  page?.unmount();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('快捷周期同步更新趋势和任务，顶部本周概览独立', async () => {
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
  const toolbar = page.get('[aria-label="统计时段"]');
  const activeShortcut = () => toolbar.get('[aria-label="快捷周期"] [aria-pressed="true"]').text();
  const periodDate = () => toolbar.get('.period-date-range').text();
  expect(toolbar.element.nextElementSibling).toBe(page.get('.stats-panels').element);
  expect(activeShortcut()).toBe('本周');
  expect(weeklyText).toContain('1 小时');
  expect(page.get('.period-totals').text()).toContain('2 枚');
  expect(periodDate()).toBe('2026/11/30 – 2026/12/06');
  expect(taskStats.find('.stats-header span').exists()).toBe(false);

  const ring = taskStats.get('.task-stats-ring');
  const group = taskStats.get<HTMLButtonElement>('button[data-task-key="task:project"]');
  expect(ring.attributes('aria-label')).toBe('全部任务 · 1 小时');
  expect(group.get('.task-stats-time').text()).toBe('25 分钟');
  await group.trigger('click');
  expect(ring.attributes('aria-label')).toBe('项目 · 25 分钟');
  expect(taskStats.get('.task-stats-list li').text()).toContain('整理笔记');
  expect(document.activeElement).toBe(taskStats.get('.task-stats-back').element);
  await click('返回全部任务');
  expect(document.activeElement).toBe(
    taskStats.get('button[data-task-key="task:project"]').element,
  );

  await click('今日');
  expect(activeShortcut()).toBe('今日');
  expect(periodDate()).toBe('2026/12/05');
  expect(page.get('.period-totals').text()).toContain('25 分钟');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(1);
  expect(taskStats.text()).not.toContain('复习算法');
  await click('本月');
  expect(activeShortcut()).toBe('本月');
  expect(periodDate()).toBe('2026/12/01 – 2026/12/31');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(31);
  await click('本年');
  expect(activeShortcut()).toBe('本年');
  expect(page.get('.period-totals').text()).toContain('3 枚');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(12);
  expect(taskStats.text()).toContain('读书');
  expect(weekly.text()).toBe(weeklyText);
});

it('跨午夜的记录在趋势、番茄和任务统计中只计入开始日', async () => {
  seed('midnight', new Date(2026, 11, 5, 0, 10).getTime(), 35 * minuteMs, {
    task: { id: 'review', title: '复习算法' },
  });
  await openStats();
  await click('今日');
  expect(page.get('.period-totals').text()).toContain('0 分钟');
  expect(page.get('.period-totals').text()).toContain('0 枚');
  expect(page.text()).toContain('这段时间暂无任务专注记录');

  const calendar = await openCalendar();
  calendarDay(calendar, new Date(2026, 11, 4)).click();
  await nextTick();
  await calendarAction(calendar, '应用');
  expect(page.get('.period-date-trigger').text()).toBe('12月4日');
  expect(page.get('.period-totals').text()).toContain('35 分钟');
  expect(page.get('.period-totals').text()).toContain('1 枚');
  expect(page.get('.trend-details tbody tr').text()).toContain('35 分钟');
  expect(page.get('.task-stats-list').text()).toContain('复习算法');
  expect(page.get('.task-stats-time').text()).toBe('35 分钟');
});

it('重新进入会恢复快捷周期并按当天重新计算日期', async () => {
  await openStats();
  await click('今日');
  expect(page.get('.period-date-range').text()).toBe('2026/12/05');

  page.unmount();
  vi.setSystemTime(new Date(2026, 11, 6, 12));
  await openStats();
  expect(page.get('[aria-label="快捷周期"] [aria-pressed="true"]').text()).toBe('今日');
  expect(page.get('.period-date-range').text()).toBe('2026/12/06');
});

it('同一个日历可应用单日或倒序跨月范围，重新进入后保留已应用范围', async () => {
  const november = new Date(2026, 10, 30);
  const december = new Date(2026, 11, 2);
  seed('nov', november.getTime() + 35 * minuteMs, 35 * minuteMs, {
    task: { id: 'review', title: '复习算法' },
  });
  seed('dec', december.getTime() + 25 * minuteMs, 25 * minuteMs, {
    task: { id: 'notes', title: '整理笔记' },
  });
  seed('today', now.getTime(), 50 * minuteMs, { task: { id: 'read', title: '读书' } });
  await openStats();
  const trigger = page.get('.period-date-trigger');
  const taskStats = page.get('[aria-labelledby="task-stats-heading"]');
  let calendar = await openCalendar();
  calendarDay(calendar, december).click();
  await nextTick();
  expect(trigger.text()).toBe('选日期');
  expect(page.get('.period-totals').text()).toContain('1 小时 50 分钟');
  await calendarAction(calendar, '应用');
  expect(trigger.text()).toBe('12月2日');
  expect(page.find('[aria-label="快捷周期"] [aria-pressed="true"]').exists()).toBe(false);
  expect(page.get('.period-totals').text()).toContain('25 分钟');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(1);
  expect(taskStats.text()).toContain('整理笔记');
  expect(taskStats.text()).not.toContain('复习算法');

  calendar = await openCalendar();
  expect(calendarDay(calendar, december).parentElement?.getAttribute('aria-selected')).toBe('true');
  calendarDay(calendar, december).click();
  await calendarAction(calendar, '上个月');
  calendarDay(calendar, november).click();
  await nextTick();
  expect(trigger.text()).toBe('12月2日');
  await calendarAction(calendar, '应用');
  expect(trigger.text()).toBe('11月30日 – 12月2日');
  expect(page.get('.period-totals').text()).toContain('1 小时');
  expect(page.findAll('.trend-details tbody tr')).toHaveLength(3);
  expect(page.find('.period-date-range').exists()).toBe(false);
  expect(taskStats.text()).toContain('复习算法');
  expect(taskStats.text()).not.toContain('读书');

  calendar = await openCalendar();
  calendarDay(calendar, november).click();
  await nextTick();
  await calendarAction(calendar, '取消');

  page.unmount();
  await openStats();
  const restoredTrigger = page.get('.period-date-trigger');
  expect(restoredTrigger.text()).toBe('11月30日 – 12月2日');
  expect(page.get('.period-totals').text()).toContain('1 小时');
  await click('本周');
  expect(restoredTrigger.text()).toBe('选日期');

  await openCalendar();
  (restoredTrigger.element as HTMLButtonElement).focus();
  await restoredTrigger.trigger('click');
  expect(restoredTrigger.attributes('aria-expanded')).toBe('false');
});

it.each([
  '{bad json',
  '{"period":"date","dates":["2026-11-31","2026-12-02"]}',
  '{"period":"date","dates":["2026-12-02","2026-12-06"]}',
])('保存的时段无效时回到本周（%s）', async (saved) => {
  localStorage.setItem(focusStatsPreferenceKey, saved);
  await openStats();
  expect(page.get('[aria-label="快捷周期"] [aria-pressed="true"]').text()).toBe('本周');
});

it('禁用未来日期，取消、Esc 和点击外部都不应用日历草稿', async () => {
  await openStats();
  const trigger = page.get('.period-date-trigger');
  const today = new Date(2026, 11, 5);
  const yesterday = new Date(2026, 11, 4);
  let calendar = await openCalendar();
  expect(document.activeElement).toBe(calendarDay(calendar, today));
  expect(calendarDay(calendar, new Date(2026, 11, 6)).disabled).toBe(true);
  expect(calendar.querySelector('[aria-label="下个月"]')?.getAttribute('aria-disabled')).toBe(
    'true',
  );
  vi.setSystemTime(now.getTime() + 1000);
  calendarDay(calendar, today).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
  );
  await nextTick();
  await nextTick();
  expect(document.activeElement).toBe(calendarDay(calendar, yesterday));
  calendarDay(calendar, yesterday).click();
  await nextTick();
  calendarDay(calendar, yesterday).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );
  await nextTick();
  await nextTick();
  expect(trigger.attributes('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(trigger.element);

  calendar = await openCalendar();
  calendarDay(calendar, yesterday).click();
  await nextTick();
  await calendarAction(calendar, '取消');
  expect(trigger.text()).toBe('选日期');
  expect(document.activeElement).toBe(trigger.element);

  calendar = await openCalendar();
  calendarDay(calendar, yesterday).click();
  const shortcut = page.get<HTMLButtonElement>('[aria-label="快捷周期"] button');
  shortcut.element.focus();
  await shortcut.trigger('click');
  expect(trigger.attributes('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(shortcut.element);
  expect(trigger.text()).toBe('选日期');
});

it('仅有一个父任务时直接展示各段的分钟时长，保留极短任务色块', async () => {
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
  expect(ring.attributes('aria-label')).toBe('项目 · 2 小时 50 分钟');
  const fill = ring.element.style.getPropertyValue('--ring-fill');
  expect(fill).toMatch(/^conic-gradient\(/);
  expect(fill.match(/#[0-9a-f]{6}/g)).toHaveLength(4);
  expect(taskStats.findAll('.task-stats-time').map((row) => row.text())).toEqual([
    '1 小时 8 分钟',
    '1 小时 4 分钟',
    '38 分钟',
    '不足 1 分钟',
  ]);
  expect(taskStats.find('.task-stats-back').exists()).toBe(false);
});

it('详情保留直接计时和未分项的历史用时', async () => {
  const parentTask = { id: 'parent', title: '项目' };
  seed('direct', now.getTime(), 1000, { task: parentTask });
  seed('historical', now.getTime(), 2000, { parentTask });
  await openStats();
  const taskStats = page.get('[aria-labelledby="task-stats-heading"]');
  expect(taskStats.get('.task-stats-ring').attributes('aria-label')).toBe('项目 · 不足 1 分钟');
  expect(taskStats.findAll('.task-stats-list li').map((row) => row.text())).toEqual([
    '直接计时不足 1 分钟',
    '历史未分项不足 1 分钟',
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

it('多条短时记录先累加后取整，图表提示和明细不再显示秒数', async () => {
  seed('first', now.getTime(), 45000, { task: { id: 'a', title: '甲' } });
  seed('second', now.getTime(), 45000, { task: { id: 'b', title: '乙' } });
  await openStats();
  expect(page.get('.weekly-metrics').text()).toContain('2 分钟');
  expect(page.get('.period-totals').text()).toContain('2 分钟');
  expect(page.get('.trend-details tbody').text()).toContain('2 分钟');
  expect(page.get('.trend-axis').text()).not.toMatch(/秒|\./);
  expect(page.get('.trend-bar').element.parentElement?.title).toContain('2 分钟');
  expect(page.findAll('.task-stats-time').map((node) => node.text())).toEqual(['1 分钟', '1 分钟']);
});
