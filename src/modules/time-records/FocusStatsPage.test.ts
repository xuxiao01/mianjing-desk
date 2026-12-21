import { identity } from '@/modules/auth/session';
import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NDropdown } from 'naive-ui';
import { h, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import FocusStatsPage from './FocusStatsPage.vue';
import { minuteMs, tomatoFor, type FocusRecord } from './focusModel';
import {
  focusStatsPreferenceKey,
  readFocusStatsParent,
  saveFocusStatsParent,
} from './focusStatsPreference';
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

it('快捷周期更新专注分布，顶部本周概览独立', async () => {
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
  expect(toolbar.element.nextElementSibling).toBe(page.get('.distribution-card').element);
  expect(activeShortcut()).toBe('本周');
  expect(weeklyText).toContain('1 小时');
  expect(weeklyText).toContain('2 枚');
  expect(page.text()).not.toContain('专注趋势');
  expect(periodDate()).toBe('2026/11/30 – 2026/12/06');
  const chart = taskStats.get('.task-distribution');
  const group = taskStats.get<HTMLButtonElement>('button[data-task-key="task:project"]');
  expect(chart.attributes('aria-label')).toBe('全部任务 · 1 小时');
  expect(group.get('.task-stats-time').text()).toBe('25分');
  expect(group.get('.task-stats-share').text()).toBe('42%');
  expect(chart.text()).not.toContain('整理笔记');
  expect(chart.findAll('.time-tile')).toHaveLength(2);

  await click('今日');
  expect(activeShortcut()).toBe('今日');
  expect(periodDate()).toBe('2026/12/05');
  expect(page.get('.task-distribution').attributes('aria-label')).toContain('25 分钟');
  expect(taskStats.text()).not.toContain('复习算法');
  await click('本月');
  expect(activeShortcut()).toBe('本月');
  expect(periodDate()).toBe('2026/12/01 – 2026/12/31');
  expect(chart.attributes('aria-label')).toBe('全部任务 · 25 分钟');
  await click('本年');
  expect(activeShortcut()).toBe('本年');
  expect(chart.attributes('aria-label')).toBe('全部任务 · 1 小时 50 分钟');
  expect(taskStats.text()).toContain('读书');
  expect(weekly.text()).toBe(weeklyText);
});

it('上周按周一至周日统计，明细同步且重新进入时按当前日期推算', async () => {
  seed('sunday', new Date(2026, 10, 30, 0, 10).getTime(), 35 * minuteMs, {
    parentTask: { id: 'study', title: '学习' },
    task: { id: 'review', title: '上周复盘' },
  });
  seed('monday', new Date(2026, 10, 30, 0, 25).getTime(), 25 * minuteMs, {
    parentTask: { id: 'study', title: '学习' },
    task: { id: 'plan', title: '本周计划' },
  });
  await openStats();
  const weekly = page.get('[aria-labelledby="weekly-heading"]');
  const weeklyText = weekly.text();
  await click('学习');
  await click('上周');
  expect(page.get('.period-date-range').text()).toBe('2026/11/23 – 2026/11/29');
  expect(page.get('.task-distribution').attributes('aria-label')).toContain('35 分钟');
  expect(page.get('.task-distribution').text()).toContain('上周复盘');
  expect(page.get('.task-distribution').text()).not.toContain('本周计划');
  expect(weekly.text()).toBe(weeklyText);

  page.unmount();
  vi.setSystemTime(new Date(2026, 11, 7, 0, 1));
  await openStats();
  expect(page.get('[aria-label="快捷周期"] [aria-pressed="true"]').text()).toBe('上周');
  expect(page.get('.period-date-range').text()).toBe('2026/11/30 – 2026/12/06');
  expect(page.get('.task-distribution').text()).toContain('本周计划');
});

it('跨午夜的记录在任务统计中只计入开始日', async () => {
  seed('midnight', new Date(2026, 11, 5, 0, 10).getTime(), 35 * minuteMs, {
    task: { id: 'review', title: '复习算法' },
  });
  await openStats();
  await click('今日');
  expect(page.find('.task-distribution').exists()).toBe(false);
  expect(page.text()).toContain('这段时间暂无任务专注记录');

  const calendar = await openCalendar();
  calendarDay(calendar, new Date(2026, 11, 4)).click();
  await nextTick();
  await calendarAction(calendar, '应用');
  expect(page.get('.period-date-trigger').text()).toBe('12月4日');
  expect(page.get('.task-distribution').attributes('aria-label')).toContain('35 分钟');
  expect(page.get('.weekly-metrics').text()).toContain('1 枚');
  expect(page.get('.task-distribution').text()).toContain('复习算法');
  expect(page.get('.task-stats-time').text()).toBe('35分');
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
  expect(page.get('.task-distribution').attributes('aria-label')).toContain('1 小时 50 分钟');
  await calendarAction(calendar, '应用');
  expect(trigger.text()).toBe('12月2日');
  expect(page.find('[aria-label="快捷周期"] [aria-pressed="true"]').exists()).toBe(false);
  expect(page.get('.task-distribution').attributes('aria-label')).toContain('25 分钟');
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
  expect(page.get('.task-distribution').attributes('aria-label')).toContain('1 小时');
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
  expect(page.get('.task-distribution').attributes('aria-label')).toContain('1 小时');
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
  expect(page.get('.task-distribution').attributes('aria-label')).toBe('全部任务 · 2 小时 50 分钟');
  await page.get('button.time-tile').trigger('click');
  const chart = page.get('.task-distribution');
  expect(chart.attributes('aria-label')).toBe('项目 · 2 小时 50 分钟');
  expect(chart.findAll('.time-tile')).toHaveLength(3);
  expect(chart.get('.compact-row .task-stats-share').text()).toBe('<0.1%');
  expect(chart.findAll('.task-stats-time').map((row) => row.attributes('aria-label'))).toEqual([
    '1 小时 8 分钟',
    '1 小时 4 分钟',
    '38 分钟',
    '不足 1 分钟',
  ]);
});

it('从更多菜单选中父任务后将当前标签放到可见位置，紧凑行也能进入明细', async () => {
  for (let i = 0; i < 6; i++) {
    seed('r' + i, now.getTime(), (i === 5 ? 0.01 : 60 - i) * minuteMs, {
      parentTask: { id: 'p' + i, title: '分组' + i },
      task: { id: 'c' + i, title: '子项' + i },
    });
  }
  await openStats();
  const dropdown = () => page.getComponent(NDropdown);
  expect(dropdown().props('options')).toContainEqual({ key: 'task:p4', label: '分组4' });
  dropdown().vm.$emit('select', 'task:p4');
  await nextTick();
  expect(page.get('.task-tabs [aria-pressed=true]').text()).toBe('分组4');
  expect(page.get('.task-distribution').text()).toContain('子项4');
  expect(dropdown().props('options')).not.toContainEqual({ key: 'task:p4', label: '分组4' });
  await click('全部任务');
  await page.get('button.compact-row[data-task-key="task:p5"]').trigger('click');
  expect(page.get('.task-tabs [aria-pressed=true]').text()).toBe('分组5');
  expect(page.get('.task-distribution').text()).toContain('子项5');
});

it('详情保留直接计时和未分项的历史用时', async () => {
  const parentTask = { id: 'parent', title: '项目' };
  seed('direct', now.getTime(), 1000, { task: parentTask });
  seed('historical', now.getTime(), 2000, { parentTask });
  await openStats();
  await click('项目');
  const chart = page.get('.task-distribution');
  expect(chart.attributes('aria-label')).toBe('项目 · 不足 1 分钟');
  expect(chart.findAll('.time-tile').map((tile) => tile.attributes('aria-label'))).toEqual([
    '历史未分项 · 67% · 不足 1 分钟',
    '直接计时 · 33% · 不足 1 分钟',
  ]);
  expect(chart.find('button').exists()).toBe(false);
});

it('其他标签页删除末条记录后，统计区同步变为零值与空状态', async () => {
  seed('one', now.getTime(), 25 * minuteMs);
  await openStats();
  deleteFocusRecord('one');
  window.dispatchEvent(new StorageEvent('storage', { key: focusRecordPrefix + 'one' }));
  await nextTick();
  expect(page.get('.weekly-metrics').text()).toContain('0 枚');
  expect(page.find('.task-distribution').exists()).toBe(false);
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
  expect(page.get('.task-distribution').attributes('aria-label')).toContain('2 分钟');
  expect(page.get('.task-distribution').text()).not.toContain('秒');
  expect(page.findAll('.task-stats-time').map((node) => node.text())).toEqual(['1分', '1分']);
});

it('色块与标签双向联动，无明细临时回到总览，刷新不覆盖偏好', async () => {
  const project = { id: 'project', title: '项目' };
  const resume = { id: 'resume', title: '简历' };
  seed('a', now.getTime(), 30 * minuteMs, {
    parentTask: project,
    task: { id: 'a', title: '设计' },
  });
  seed('b', now.getTime(), 10 * minuteMs, {
    parentTask: project,
    task: { id: 'b', title: '开发' },
  });
  seed('c', new Date(2026, 11, 4, 10).getTime(), 20 * minuteMs, {
    parentTask: resume,
    task: { id: 'c', title: '校对' },
  });
  seed('free', now.getTime(), 60 * minuteMs);
  await openStats();
  const selected = () => page.get('.task-tabs [aria-pressed=true]');
  const chart = () => page.get('.task-distribution');
  expect(page.find('button[data-task-key="free"]').exists()).toBe(false);
  expect(selected().text()).toBe('全部任务');
  expect(chart().attributes('aria-label')).toBe('全部任务 · 2 小时');
  expect(readFocusStatsParent('local')).toBeUndefined();
  await page.get('button[data-task-key="task:resume"]').trigger('click');
  await nextTick();
  expect(document.activeElement).toBe(selected().element);
  expect(selected().text()).toBe('简历');
  expect(chart().attributes('aria-label')).toBe('简历 · 20 分钟');
  expect(chart().text()).toContain('校对');
  await click('今日');
  expect(selected().text()).toBe('全部任务');
  expect(chart().attributes('aria-label')).toBe('全部任务 · 1 小时 40 分钟');
  expect(readFocusStatsParent('local')).toBe('task:resume');
  page.unmount();
  await openStats();
  expect(selected().text()).toBe('全部任务');
  await click('本周');
  expect(selected().text()).toBe('简历');
  await click('项目');
  expect(
    chart()
      .findAll('.task-stats-share')
      .map((node) => node.text()),
  ).toEqual(['75%', '25%']);
  expect(readFocusStatsParent('local')).toBe('task:project');
  page.unmount();
  await openStats();
  expect(selected().text()).toBe('项目');
  await click('简历');
  await click('今日');
  await click('全部任务');
  expect(readFocusStatsParent('local')).toBeUndefined();
  await click('本周');
  expect(selected().text()).toBe('全部任务');
  page.unmount();
  await openStats();
  expect(selected().text()).toBe('全部任务');
});

it('按账号和游客隔离父任务偏好，存储被禁用时仍能手动切换', async () => {
  saveFocusStatsParent(1, 'task:first');
  saveFocusStatsParent(2, 'task:second');
  saveFocusStatsParent('local', 'task:deleted');
  expect(readFocusStatsParent(1)).toBe('task:first');
  expect(readFocusStatsParent(2)).toBe('task:second');
  expect(readFocusStatsParent(null)).toBeUndefined();
  seed('a', now.getTime(), 30 * minuteMs, {
    parentTask: { id: 'a', title: '同名' },
    task: { id: 'aa', title: '甲' },
  });
  seed('b', now.getTime(), 20 * minuteMs, {
    parentTask: { id: 'b', title: '同名' },
    task: { id: 'bb', title: '乙' },
  });
  await openStats();
  expect(page.get('.task-tabs [aria-pressed=true]').text()).toBe('全部任务');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('denied');
  });
  await page.get('button[data-task-key="task:b"]').trigger('click');
  expect(page.get('.task-distribution .tile-name').text()).toBe('乙');
  expect(readFocusStatsParent('local')).toBe('task:deleted');
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('denied');
  });
  expect(readFocusStatsParent('local')).toBeUndefined();
});
