import {
  pickMode,
  select as selectFocusTask,
  taskOptions as getTaskOptions,
} from './focusStartTestUtils';
import { identity } from '@/modules/auth/session';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { NDialogProvider, NInputNumber, NMessageProvider } from 'naive-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router';
import FocusStatsPage from './FocusStatsPage.vue';
import FocusTasksPage from './FocusTasksPage.vue';
import TimeRecordsPage from './TimeRecordsPage.vue';
import { minuteMs, tomatoFor, type FocusRecord, type FocusTaskSnapshot } from './focusModel';
import { focusTaskPrefix, type FocusTask } from './focusTasks';
import {
  deleteFocusRecord,
  focusRecordPrefix,
  readFocusRecords,
  saveFocusRecord,
} from './focusStorage';
import { useFocusClock } from './useFocusTimer';

let page: VueWrapper;
let router: Router;

async function openPage(path = '/time-records') {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/time-records', component: TimeRecordsPage },
      { path: '/time-records/tasks', component: FocusTasksPage },
      { path: '/time-records/stats', component: FocusStatsPage },
    ],
  });
  await router.push(path);
  page = mount(
    {
      setup() {
        useFocusClock();
        return () =>
          h(NMessageProvider, null, {
            default: () => h(NDialogProvider, null, { default: () => h(RouterView) }),
          });
      },
    },
    { attachTo: document.body, global: { plugins: [router], stubs: { transition: false } } },
  );
  await nextTick();
}

async function follow(path: string) {
  await page.get(`a[href="${path}"]`).trigger('click');
  await flushPromises();
  expect(router.currentRoute.value.path).toBe(path);
}

async function addTask(name: string) {
  await page.get('input[aria-label="任务名称"]').setValue(name);
  await page.get('.task-add').trigger('submit');
}

async function click(label: string) {
  const button = page.findAll('button').find((item) => item.text().trim() === label);
  expect(button).toBeDefined();
  await button!.trigger('click');
}

async function submitRecord(label = '保存记录') {
  const save = () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (button) => button.textContent?.trim() === label,
    );
  await vi.waitFor(() => expect(save()).toBeDefined());
  save()!.click();
  await flushPromises();
}

function taskMenu(title: string) {
  return page.get(`button[aria-label="${title}的更多操作"]`);
}

async function openTaskMenu(title: string) {
  await taskMenu(title).trigger('click');
  await vi.waitFor(() => {
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });
}

function chooseTaskAction(label: string) {
  const action = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === label,
  );
  expect(action).toBeDefined();
  action!.click();
}

async function renameThroughDialog(title: string) {
  await vi.waitFor(() => expect(document.querySelector('#focus-task-new-title')).not.toBeNull());
  const editor = document.querySelector<HTMLInputElement>('#focus-task-new-title')!;
  const dialog = editor.closest<HTMLElement>('[role="dialog"]');
  expect(dialog?.style.width).toBe('440px');
  expect(dialog?.style.maxWidth).toBe('calc(100vw - 32px)');
  editor.value = title;
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  editor.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await flushPromises();
  await vi.waitFor(() => expect(document.querySelector('#focus-task-new-title')).toBeNull());
}

function clickConfirmation(label: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>('.n-dialog button')].find(
    (item) => item.textContent?.trim() === label,
  );
  expect(button).toBeDefined();
  button!.click();
}

beforeEach(() => {
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 5, 10));
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  page?.unmount();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('钓鱼期间正计时照常进位，暂停时立即收竿且不生成记录', async () => {
  await openPage();
  await click('开始专注');
  const scene = page.get('.penguins');
  await scene.get('button').trigger('click');
  vi.setSystemTime(Date.now() + 1000);
  window.dispatchEvent(new Event('pageshow'));
  await nextTick();
  expect(page.get('[role="timer"]').text()).toBe('00:00:01');
  expect(scene.classes()).toContain('catching');
  await click('暂停');
  expect(scene.attributes('data-state')).toBe('paused');
  expect(scene.classes()).not.toContain('catching');
  expect(readFocusRecords()).toHaveLength(0);
});

it('计时进位只更新各位置的字符，保持数字和冒号节点稳定', async () => {
  await openPage();
  await click('开始专注');
  const clock = page.get('[role="timer"]');
  const positions = Array.from(clock.element.children);
  expect(positions).toHaveLength(8);
  const start = Date.now();
  for (const [seconds, label] of [
    [9, '00:00:09'],
    [10, '00:00:10'],
    [60, '00:01:00'],
    [3600, '01:00:00'],
  ] as const) {
    vi.setSystemTime(start + seconds * 1000);
    window.dispatchEvent(new Event('pageshow'));
    await nextTick();
    expect(clock.text()).toBe(label);
    expect(clock.attributes('aria-label')).toBe(label);
    positions.forEach((node, i) => expect(clock.element.children[i]).toBe(node));
  }
});

it('短倒计时只显示分秒，整小时倒计时跨过一小时后保留小时位', async () => {
  await openPage();
  await pickMode('番茄倒计时');
  const clock = page.get('[role="timer"]');
  expect(clock.text()).toBe('25:00');
  page.getComponent(NInputNumber).vm.$emit('update:value', 60);
  await nextTick();
  await click('开始专注');
  expect(clock.text()).toBe('01:00:00');
  vi.setSystemTime(Date.now() + 1000);
  window.dispatchEvent(new Event('pageshow'));
  await nextTick();
  expect(clock.text()).toBe('00:59:59');
});

it('独立入口互相导航，运行和暂停时保留本轮任务，保存后才可完成', async () => {
  await openPage();
  expect(page.find('.task-card').exists()).toBe(false);
  await follow('/time-records/stats');
  expect(page.get('h1').text()).toBe('数据统计');
  await follow('/time-records');

  expect(page.get('.selection').text()).toBe('自由专注');
  await click('开始专注');
  vi.setSystemTime(Date.now() + 3000);
  await click('结束并记录');
  await submitRecord();
  expect(readFocusRecords()[0]?.task).toBeUndefined();

  await follow('/time-records/tasks');
  expect(page.get('h1').text()).toBe('任务清单');
  await addTask(' 复习图论 ');
  await addTask('整理错题');
  await follow('/time-records');
  const option = (await getTaskOptions()).find(({ label }) => label === '复习图论');
  const id = option!.value;
  await selectFocusTask(id);
  await click('开始专注');
  expect(page.get('.focus-task-summary-heading strong').text()).toBe('复习图论');
  await follow('/time-records/tasks');
  expect(page.get<HTMLButtonElement>('[aria-label="完成 复习图论"]').element.disabled).toBe(true);
  await openTaskMenu('复习图论');
  expect(
    [...document.querySelectorAll('[role="menuitem"]')].map((item) =>
      item.getAttribute('aria-disabled'),
    ),
  ).toEqual(['true', 'true', 'true']);
  await taskMenu('复习图论').trigger('keydown', { key: 'Escape' });
  expect(taskMenu('复习图论').attributes('aria-expanded')).toBe('false');
  expect(page.get('[aria-label="待办任务"]').text()).not.toContain('本轮');
  vi.setSystemTime(Date.now() + 3000);
  window.dispatchEvent(new Event('pageshow'));
  await nextTick();
  expect(page.get('[aria-label="待办任务"]').text()).not.toContain('00:00:03');
  expect(page.findAll('.task-duration').map((item) => item.text())).toEqual(['0 分钟', '0 分钟']);
  await page.get('[aria-label="完成 整理错题"]').trigger('click');
  expect(page.get('[aria-label="已完成任务"]').text()).toContain('整理错题');

  await follow('/time-records');
  expect(page.get('[role="timer"]').text()).toBe('00:00:03');
  await click('暂停');
  await follow('/time-records/tasks');
  expect(page.get<HTMLButtonElement>('[aria-label="完成 复习图论"]').element.disabled).toBe(true);
  vi.setSystemTime(Date.now() + 10000);
  window.dispatchEvent(new Event('pageshow'));
  await nextTick();
  expect(page.get('[aria-label="待办任务"]').text()).not.toContain('已暂停');
  await follow('/time-records');
  expect(page.get('[role="timer"]').text()).toBe('00:00:03');
  expect(page.get('.focus-task-summary-heading strong').text()).toBe('复习图论');
  await click('继续');
  vi.setSystemTime(Date.now() + 5000);
  const setItem = Storage.prototype.setItem;
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (key.startsWith(focusRecordPrefix)) throw new DOMException('Full', 'QuotaExceededError');
    setItem.call(this, key, value);
  });
  await click('结束并记录');
  await submitRecord();
  await follow('/time-records/tasks');
  expect(page.get('[aria-label="待办任务"]').text()).not.toContain('待保存');
  expect(page.get<HTMLButtonElement>('[aria-label="完成 复习图论"]').element.disabled).toBe(true);
  expect(page.get('[aria-label="待办任务"] .task-duration').text()).toBe('0 分钟');
  write.mockRestore();
  await follow('/time-records');
  await submitRecord('重试保存');
  expect(readFocusRecords()[0]?.task).toEqual({ id, title: '复习图论' });
  expect(page.get('.history-duration').text()).toBe('不足 1 分钟');
  await follow('/time-records/tasks');
  expect(page.get('[aria-label="待办任务"] .task-duration').text()).toBe('不足 1 分钟');
  const complete = page.get<HTMLButtonElement>('[aria-label="完成 复习图论"]');
  expect(complete.element.disabled).toBe(false);
  await complete.trigger('click');
  expect(page.get('[aria-label="已完成任务"]').text()).toContain('复习图论');
  await follow('/time-records');
  expect(page.get('.selection').text()).toBe('自由专注');
  expect(readFocusRecords()[0]?.task?.title).toBe('复习图论');
  await follow('/time-records/tasks');
  page.get<HTMLDetailsElement>('.done-tasks').element.open = true;
  await page.get('[aria-label="恢复待办 复习图论"]').trigger('click');
  expect(page.get('[aria-label="待办任务"] .task-duration').text()).toBe('不足 1 分钟');
  expect(readFocusRecords()[0]?.task?.title).toBe('复习图论');
  await follow('/time-records');
  expect(await getTaskOptions()).toHaveLength(2);
});

it('多任务使用同一个任务清单，分配后时长和统计来自同一条记录', async () => {
  await openPage('/time-records/tasks');
  await addTask('算法复习');
  for (const name of ['练习排序', '复习网络']) {
    await openTaskMenu('算法复习');
    chooseTaskAction('添加子任务');
    await renameThroughDialog(name);
  }
  expect(page.get('[aria-label="算法复习的子任务"]').text()).toContain('练习排序');
  await follow('/time-records');
  const taskOptions = await getTaskOptions();
  expect(taskOptions.map(({ label }) => label)).toEqual(['自由专注', '算法复习']);
  await selectFocusTask(taskOptions.find(({ label }) => label === '算法复习')!.value);
  await click('开始专注');
  await follow('/time-records/tasks');
  await page.get('[aria-label="展开 算法复习的子任务"]').trigger('click');
  for (const title of ['练习排序', '复习网络']) {
    expect(page.get<HTMLButtonElement>(`[aria-label="完成 ${title}"]`).element.disabled).toBe(true);
  }
  await follow('/time-records');
  vi.setSystemTime(Date.now() + 10_000);
  await click('结束并记录');
  document.querySelector<HTMLButtonElement>('.duration-readout')!.click();
  await nextTick();
  const minutes = document.querySelector<HTMLInputElement>('#focus-record-minutes')!;
  minutes.value = '12';
  minutes.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  await submitRecord();
  expect(readFocusRecords()).toHaveLength(1);
  expect(page.get('.history-duration').text()).toBe('12 分钟');

  await follow('/time-records/tasks');
  await page.get('[aria-label="展开 算法复习的子任务"]').trigger('click');
  expect(page.findAll('.task-duration').map((item) => item.text())).toEqual([
    '12 分钟',
    '6 分钟',
    '6 分钟',
  ]);
  await openTaskMenu('算法复习');
  expect(document.querySelector('[role="menuitem"][aria-disabled="true"]')?.textContent).toContain(
    '请先删除子任务',
  );
  await taskMenu('算法复习').trigger('keydown', { key: 'Escape' });
  await openTaskMenu('练习排序');
  chooseTaskAction('删除');
  await vi.waitFor(() => expect(document.querySelector('.n-dialog')).not.toBeNull());
  clickConfirmation('删除');
  await vi.waitFor(() =>
    expect(page.findAll('.task-duration').map((item) => item.text())).toEqual([
      '12 分钟',
      '6 分钟',
    ]),
  );
  expect(readFocusRecords()[0]?.parentTask?.title).toBe('算法复习');
  expect(page.get<HTMLButtonElement>('[aria-label="完成 算法复习"]').element.disabled).toBe(true);
  await page.get('[aria-label="完成 复习网络"]').trigger('click');
  expect(page.get<HTMLButtonElement>('[aria-label="完成 算法复习"]').element.disabled).toBe(false);
  await page.get('[aria-label="完成 算法复习"]').trigger('click');
  expect(page.get('[aria-label="已完成任务"]').text()).toContain('算法复习');
  expect(page.get<HTMLButtonElement>('[aria-label="恢复待办 复习网络"]').element.disabled).toBe(
    true,
  );
  await page.get('[aria-label="恢复待办 算法复习"]').trigger('click');
  await page.get('[aria-label="恢复待办 复习网络"]').trigger('click');
  expect(page.get<HTMLButtonElement>('[aria-label="完成 算法复习"]').element.disabled).toBe(true);
  await follow('/time-records');
  await follow('/time-records/stats');
  expect(page.get('.weekly-metrics').text()).toContain('12 分钟');
  expect(page.get('.weekly-metrics').text()).toContain('0.5 枚');
});

it('添加或完成写入失败时保留原状态，重试成功后能重新读取', async () => {
  await openPage('/time-records/tasks');
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  await addTask('回顾二分查找');
  expect(page.get<HTMLInputElement>('input[aria-label="任务名称"]').element.value).toBe(
    '回顾二分查找',
  );
  expect(page.get('.task-error').text()).toBe('任务添加失败，请重试。');
  write.mockRestore();
  await page.get('.task-add').trigger('submit');
  const complete = page.get('[aria-label="完成 回顾二分查找"]');
  const finishWrite = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  await complete.trigger('click');
  expect(page.get('.task-error').text()).toBe('任务完成状态保存失败，请重试。');
  expect(complete.element.isConnected).toBe(true);
  finishWrite.mockRestore();
  await complete.trigger('click');
  page.unmount();
  await openPage('/time-records/tasks');
  expect(page.get('[aria-label="已完成任务"]').text()).toContain('回顾二分查找');
  await follow('/time-records');
  expect(await getTaskOptions()).toHaveLength(1);
});

it('另一个标签页完成任务后，清单与任务选择同步更新', async () => {
  const task: FocusTask = {
    id: 'another-tab',
    title: '复习堆',
    createdAt: Date.now(),
    completedAt: null,
  };
  const key = focusTaskPrefix + task.id;
  localStorage.setItem(key, JSON.stringify(task));
  await openPage();
  await selectFocusTask(task.id);
  localStorage.setItem(key, JSON.stringify({ ...task, completedAt: Date.now() }));
  window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
  await nextTick();
  expect(page.get('.selection').text()).toBe('自由专注');
  await follow('/time-records/tasks');
  expect(page.get('[aria-label="已完成任务"]').text()).toContain(task.title);
});

it('父任务按历史分配份额累计，原记录和全站统计不重复计时', async () => {
  const parent = { id: 'project', title: '项目' };
  const child = { id: 'project-child', title: '个人-项目' };
  const other = { id: 'outside', title: '其他事项' };
  const now = Date.now();
  for (const [task, parentId, createdAt] of [
    [parent, null, now],
    [child, parent.id, now - 1],
    [other, null, now - 2],
  ] as const) {
    localStorage.setItem(
      focusTaskPrefix + task.id,
      JSON.stringify({ ...task, parentId, createdAt, completedAt: null }),
    );
  }
  saveFocusRecord({
    id: 'project-mixed-history',
    mode: 'count-up',
    openedAt: now - 10 * 60_000,
    endedAt: now,
    elapsedMs: 10 * 60_000,
    status: 'completed',
    reward: tomatoFor(10 * 60_000),
    allocations: [
      { ...child, percent: 40 },
      { ...other, percent: 60 },
    ],
    parentTask: { ...parent, elapsedMs: 4 * 60_000 },
  });
  await openPage('/time-records/tasks');
  await page.get('[aria-label="展开 项目的子任务"]').trigger('click');
  expect(page.findAll('.task-duration').map((item) => item.text())).toEqual([
    '4 分钟',
    '4 分钟',
    '6 分钟',
  ]);
  await follow('/time-records');
  await follow('/time-records/stats');
  expect(page.get('.weekly-metrics').text()).toContain('10 分钟');
  expect(page.get('.weekly-metrics').text()).toContain('0.5 枚');
});

it('累计时长按任务 ID 汇总，包含提前结束，删除和读取重试时同步更新', async () => {
  const title = '同名任务';
  const first = { id: 'notes-one', title };
  const second = { id: 'notes-two', title };
  for (const [index, task] of [second, first].entries()) {
    localStorage.setItem(
      focusTaskPrefix + task.id,
      JSON.stringify({ ...task, createdAt: Date.now() + index, completedAt: null }),
    );
  }
  function record(id: string, elapsedMs: number, task?: FocusTaskSnapshot, early = false) {
    const saved: FocusRecord = {
      id,
      openedAt: Date.now() - elapsedMs,
      endedAt: Date.now(),
      elapsedMs,
      mode: 'countdown',
      status: early ? 'ended-early' : 'completed',
      reward: early ? null : tomatoFor(elapsedMs),
      task,
    };
    saveFocusRecord(saved);
  }
  record('one', 60 * minuteMs, first);
  record('early', 2 * minuteMs + 3000, first, true);
  record('two', 7000, second);
  record('free', 90 * minuteMs);
  await openPage('/time-records/tasks');
  const durations = () => page.findAll('.task-duration').map((item) => item.text());
  expect(durations()).toEqual(['1 小时 2 分钟', '不足 1 分钟']);

  deleteFocusRecord('early');
  window.dispatchEvent(
    new StorageEvent('storage', { key: focusRecordPrefix + 'early', storageArea: localStorage }),
  );
  await nextTick();
  expect(durations()).toEqual(['1 小时', '不足 1 分钟']);

  const getItem = Storage.prototype.getItem;
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
    this: Storage,
    key: string,
  ) {
    if (key.startsWith(focusRecordPrefix)) throw new DOMException('Blocked', 'SecurityError');
    return getItem.call(this, key);
  });
  window.dispatchEvent(
    new StorageEvent('storage', { key: focusRecordPrefix + 'one', storageArea: localStorage }),
  );
  await nextTick();
  expect(durations()).toEqual(['—', '—']);
  expect(page.get('.task-read-error').text()).toContain('暂时无法读取专注时长');
  read.mockRestore();
  await click('重试读取');
  expect(durations()).toEqual(['1 小时', '不足 1 分钟']);
});

it('待办改名保留任务 ID 和历史名称，取消删除无副作用，删除后保留统计', async () => {
  const task: FocusTask = {
    id: 'task-title-history',
    attributionNote: '旧说明应保留',
    title: '旧任务名',
    createdAt: Date.now() - 90_000,
    completedAt: null,
  };
  const key = focusTaskPrefix + task.id;
  localStorage.setItem(key, JSON.stringify(task));
  const history: FocusRecord = {
    id: 'task-title-history-round',
    mode: 'count-up',
    openedAt: Date.now() - 90_000,
    endedAt: Date.now() - 30_000,
    elapsedMs: minuteMs,
    status: 'completed',
    reward: tomatoFor(minuteMs),
    task: { id: task.id, title: task.title },
  };
  saveFocusRecord(history);

  await openPage('/time-records/tasks');
  await openTaskMenu(task.title);
  chooseTaskAction('改名');
  await vi.waitFor(() => {
    expect(document.querySelector<HTMLInputElement>('#focus-task-new-title')?.value).toBe(
      task.title,
    );
  });
  expect(document.querySelector('#focus-note')).toBeNull();
  expect(page.text()).not.toContain('AI 归因说明');
  await renameThroughDialog(' 新任务名 ');
  expect(localStorage.getItem(key)).toBe(JSON.stringify({ ...task, title: '新任务名' }));
  expect(page.get('.task-duration').text()).toBe('1 分钟');
  expect(readFocusRecords()).toEqual([history]);

  await openTaskMenu('新任务名');
  chooseTaskAction('删除');
  await vi.waitFor(() => {
    expect(document.querySelector('.n-dialog')?.textContent).toContain(
      '「新任务名」将从清单移除，之前的专注记录会保留。',
    );
  });
  clickConfirmation('取消');
  await vi.waitFor(() => expect(document.querySelector('.n-dialog')).toBeNull());
  expect(localStorage.getItem(key)).not.toBeNull();

  await follow('/time-records');
  expect((await getTaskOptions()).map(({ label }) => label)).toContain('新任务名');
  await selectFocusTask(task.id);
  await click('开始专注');
  vi.setSystemTime(Date.now() + 5000);
  await click('结束并记录');
  await submitRecord();
  const before = readFocusRecords();
  expect(before[0]?.task).toEqual({ id: task.id, title: '新任务名' });
  expect(before[1]).toEqual(history);
  const metrics = page.get('.focus-metrics').text();

  await follow('/time-records/tasks');
  await openTaskMenu('新任务名');
  chooseTaskAction('删除');
  await vi.waitFor(() => expect(document.querySelector('.n-dialog')).not.toBeNull());
  clickConfirmation('删除');
  await vi.waitFor(() => expect(localStorage.getItem(key)).toBeNull());
  expect(readFocusRecords()).toEqual(before);
  await follow('/time-records');
  expect(page.get('.selection').text()).toBe('自由专注');
  expect(page.get('.focus-metrics').text()).toBe(metrics);
  expect(page.findAll('.history-duration').map((cell) => cell.text())).toEqual([
    '不足 1 分钟',
    '1 分钟',
  ]);
});

it('已完成任务可改名，删除失败保留任务，确认重试后才移除', async () => {
  await openPage('/time-records/tasks');
  await addTask('已做任务');
  await page.get('[aria-label="完成 已做任务"]').trigger('click');
  page.get<HTMLDetailsElement>('.done-tasks').element.open = true;
  await openTaskMenu('已做任务');
  chooseTaskAction('改名');
  await vi.waitFor(() => expect(document.querySelector('#focus-task-new-title')).not.toBeNull());
  await renameThroughDialog('已复习任务');
  expect(page.get('[aria-label="已完成任务"]').text()).toContain('已复习任务');
  await openTaskMenu('已复习任务');
  chooseTaskAction('删除');
  await vi.waitFor(() => expect(document.querySelector('.n-dialog')).not.toBeNull());
  const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError');
  });
  clickConfirmation('删除');
  await flushPromises();
  expect(document.body.textContent).toContain('删除任务失败，请重试。');
  expect(page.find('.done-tasks').exists()).toBe(true);
  remove.mockRestore();
  clickConfirmation('删除');
  await vi.waitFor(() => expect(page.find('.done-tasks').exists()).toBe(false));
});

it('修改时发现另一个标签页已删除任务，不会重建它', async () => {
  const task: FocusTask = {
    id: 'removed-elsewhere',
    title: '另一个标签的任务',
    createdAt: Date.now(),
    completedAt: null,
  };
  const key = focusTaskPrefix + task.id;
  localStorage.setItem(key, JSON.stringify(task));
  await openPage('/time-records/tasks');
  await openTaskMenu(task.title);
  chooseTaskAction('改名');
  await vi.waitFor(() => expect(document.querySelector('#focus-task-new-title')).not.toBeNull());
  localStorage.removeItem(key);
  window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
  await renameThroughDialog('改了名称');
  expect(localStorage.getItem(key)).toBeNull();
  expect(page.text()).toContain('暂无待办任务');
  expect(document.body.textContent).toContain('这项任务已不存在。');
});

it('跨组的父任务与子任务共用剩余分钟，直接计时的父任务不重复累加', async () => {
  const now = Date.now();
  const project = { id: 'project', title: '项目' };
  const child = { id: 'child', title: '开发' };
  const direct = { id: 'direct', title: '阅读' };
  for (const [index, task] of [project, child, direct].entries()) {
    localStorage.setItem(
      focusTaskPrefix + task.id,
      JSON.stringify({
        ...task,
        parentId: task === child ? project.id : null,
        createdAt: now - index,
        completedAt: null,
      }),
    );
  }
  saveFocusRecord({
    id: 'multi',
    mode: 'count-up',
    openedAt: now - 180000,
    endedAt: now,
    elapsedMs: 180000,
    status: 'completed',
    reward: tomatoFor(180000),
    allocations: [
      { ...child, parentTask: project, percent: 50 },
      { ...direct, parentTask: direct, percent: 50 },
    ],
  });
  await openPage('/time-records/tasks');
  await page.get('[aria-label="展开 项目的子任务"]').trigger('click');
  expect(page.findAll('.task-duration').map((item) => item.text())).toEqual([
    '2 分钟',
    '2 分钟',
    '1 分钟',
  ]);
});
