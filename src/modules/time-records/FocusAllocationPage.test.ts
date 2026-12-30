import { queryClient } from '@/app/query-client';
import { personalApi, personalKeys } from '@/modules/personal/api';
import { focusAccountApi, type AccountFocusSnapshot } from './focusAccount';
import { identity } from '@/modules/auth/session';
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider } from 'naive-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import TimeRecordsPage from './TimeRecordsPage.vue';
import { minuteMs } from './focusModel';
import { focusTaskPrefix } from './focusTasks';
import { readFocusRecords, readFocusSession, writeFocusSession } from './focusStorage';
import { openPicker, pickMode, select, taskOptions } from './focusStartTestUtils';
import { useFocusClock } from './useFocusTimer';

let page: VueWrapper | undefined;
const taskIds = ['algorithms', 'fundamentals', 'interviews'];
const testTasks = [
  { id: 'algorithms', title: '刷算法题' },
  { id: 'fundamentals', title: '复习八股' },
  { id: 'interviews', title: '整理面经' },
];

function seedTask(task: { id: string; title: string }) {
  localStorage.setItem(
    focusTaskPrefix + task.id,
    JSON.stringify({
      ...task,
      createdAt: Date.now(),
      completedAt: null,
    }),
  );
}

async function open() {
  page = mount(
    {
      setup() {
        useFocusClock();
        return () =>
          h(NMessageProvider, null, {
            default: () => h(NDialogProvider, null, { default: () => h(TimeRecordsPage) }),
          });
      },
    },
    { attachTo: document.body, global: { stubs: { transition: false, RouterLink: true } } },
  );
  await nextTick();
}

function button(label: string, scope: ParentNode = document) {
  const match = [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
    (node) => node.textContent?.trim() === label,
  );
  expect(match, label).toBeDefined();
  return match!;
}

async function click(label: string, scope?: ParentNode) {
  button(label, scope).click();
  await flushPromises();
}

async function advance(ms: number) {
  vi.setSystemTime(Date.now() + ms);
  window.dispatchEvent(new Event('pageshow'));
  await flushPromises();
}

function allocation() {
  return document.querySelector<HTMLElement>('[aria-labelledby="allocation-heading"]');
}

function durationField(field: 'hours' | 'minutes') {
  return document.querySelector<HTMLInputElement>('#focus-record-' + field)!;
}

function durationReadout() {
  return document.querySelector<HTMLButtonElement>('.duration-readout')!;
}

async function setDuration(field: 'hours' | 'minutes', value: string) {
  if (!durationField(field)) {
    durationReadout().click();
    await nextTick();
  }
  const input = durationField(field);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

async function confirmDuration() {
  durationField('minutes').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
  await flushPromises();
}

function roundSummary() {
  const summary = page!.get('.focus-task-summary');
  expect(summary.find('button, select').exists()).toBe(false);
  return {
    title: summary.get('.focus-task-summary-heading strong').text(),
    items: summary.findAll('.focus-task-summary-items li').map((item) => item.text()),
  };
}

function stored() {
  return { ...readFocusSession(), records: readFocusRecords() };
}

function slider() {
  return document.querySelector<HTMLInputElement>('#share-slider')!;
}
function percent(id: string) {
  return document.querySelector<HTMLInputElement>('#allocation-' + id)!;
}
function lockButton(id: string) {
  return document.querySelector<HTMLButtonElement>('#lock-allocation-' + id)!;
}
function pick(id: string) {
  return document.querySelector<HTMLButtonElement>('#pick-' + id)!;
}
function shares() {
  return stored().pending?.allocations?.map((row) => row.percent);
}
function moveSlider(value: number) {
  const input = slider();
  input.valueAsNumber = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function releaseSlider() {
  slider().dispatchEvent(new Event('change', { bubbles: true }));
}
async function setPercent(id: string, value: string, key = 'Enter') {
  const input = percent(id);
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  if (key) input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  else input.blur();
  await nextTick();
}

const project = { id: 'project', title: '项目练习' };

function seedGroup(ids: string[] = taskIds) {
  seedTask(project);
  for (const id of ids) {
    const key = focusTaskPrefix + id;
    const task = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...task, parentId: project.id }));
  }
}

function subtask(title: string) {
  const label = [...document.querySelectorAll('.focus-subtask-options label')].find(
    (option) => option.textContent?.trim() === title,
  );
  expect(label, title).toBeDefined();
  return new DOMWrapper(label!.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
}

async function openAllocation(ids: string[] = taskIds, elapsedMs = 10_001) {
  seedGroup(ids);
  await open();
  expect(stored()).toMatchObject({ round: null, pending: null });
  await select(project.id);
  expect(stored().selectedTaskId).toBe(project.id);
  await click('开始专注');
  expect(stored().round?.tasks?.map(({ id }) => id)).toEqual(ids);
  await advance(elapsedMs);
  await click('结束并记录');
  expect(stored().pending?.elapsedMs).toBe(elapsedMs);
  expect(stored().pending?.allocations).toHaveLength(ids.length);
  expect(stored().allocationDraft?.open).toBe(true);
  await vi.waitFor(() => expect(allocation()).not.toBeNull());
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 6, 10));
  testTasks.forEach(seedTask);
});

afterEach(() => {
  page?.unmount();
  page = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function expectNotice(text: string) {
  const messages = document.querySelectorAll('.n-message__content');
  expect([...messages].map((message) => message.textContent)).toEqual([text]);
}

it('开始、暂停和继续只更新同一条提示，结束确认后使用最终时长与奖励', async () => {
  await open();
  expect(document.querySelector('.n-message')).toBeNull();
  expect(page!.find('.focus-dock.start-dock').exists()).toBe(true);
  await click('开始专注');
  expectNotice('已开始专注');
  const dock = page!.get('.focus-dock');
  expect(dock.text()).toContain('自由专注');
  expect(dock.find('details').exists()).toBe(false);
  expect(dock.get('.dock-toggle').attributes('title')).toBe('暂停');
  expect(dock.text()).toContain('结束并记录');
  expect(page!.find('[aria-label="计时模式"]').exists()).toBe(false);
  await advance(3000);
  await click('暂停');
  expectNotice('已暂停计时');
  expect(dock.get('.dock-toggle').attributes('title')).toBe('继续');
  await click('继续');
  expectNotice('已继续计时');
  await click('结束并记录');
  expect(page!.find('.focus-dock').exists()).toBe(false);
  expectNotice('已继续计时');
  await click('稍后');
  expectNotice('本轮专注已保留，可稍后继续确认');
  await click('继续确认');
  await setDuration('hours', '1');
  await setDuration('minutes', '18');
  await click('保存记录');
  expectNotice('已记录 1 小时 18 分钟，获得 1 枚金番茄');
  expect(page!.get('.focus-footer').text()).not.toContain('本轮完成');
});

it('启动条默认收起，任务条件不满足时仅在点击开始后提示，重复点击不堆叠', async () => {
  await open();
  const dock = page!.get('.start-dock');
  expect(dock.text()).toContain('正向计时');
  expect(dock.text()).toContain('自由专注');
  expect(document.querySelector('.start-panel')).toBeNull();
  await pickMode('多任务');
  await click('完成');
  expect(document.querySelector('.start-panel')).toBeNull();
  expect(document.querySelector('.n-message')).toBeNull();
  expect(dock.text()).toContain('多任务');
  await select('algorithms');
  const panel = await openPicker('tasks');
  await new DOMWrapper(panel).trigger('keydown', { key: 'Escape' });
  expect(document.activeElement).toBe(dock.get('[data-picker="tasks"]').element);
  await click('开始专注');
  await click('开始专注');
  expectNotice('多任务模式下，请至少选择两个父任务。');
  expect(page!.get('.focus-card').text()).not.toContain('至少选择');
  expect(stored().round).toBeNull();
  await select('fundamentals');
  await click('完成');
  expect(dock.get('.count').text()).toBe('2 项');
  await click('开始专注');
  expectNotice('已开始专注');
});

it('清空自定义分钟只在启动时提示，选择预设后可直接开始', async () => {
  await open();
  await pickMode('番茄倒计时');
  const input = new DOMWrapper(
    document.querySelector<HTMLInputElement>('input[aria-label="自定义分钟"]')!,
  );
  await input.setValue('');
  await input.trigger('blur');
  await click('完成');
  expect(document.querySelector('.n-message')).toBeNull();
  await click('开始专注');
  expectNotice('请输入正整数分钟。');
  expect(stored().round).toBeNull();
  await openPicker('mode');
  await click('35 分');
  await click('完成');
  await click('开始专注');
  expectNotice('已开始专注');
  expect(page!.get('[role="timer"]').text()).toBe('35:00');
});

it('单任务倒计时到点只提示一次，恢复页面不回放保存结果', async () => {
  await open();
  await pickMode('番茄倒计时');
  expect(document.querySelector('.n-message')).toBeNull();
  await click('开始专注');
  await advance(25 * minuteMs);
  expectNotice('已记录 25 分钟，获得 1 枚普通番茄');
  page!.unmount();
  await open();
  await advance(1000);
  expect(document.querySelector('.n-message')).toBeNull();
});

it('停用归因后忽略旧分析，云端待分配记录仍可手动校正时间和比例', async () => {
  const now = Date.UTC(2026, 11, 29, 8, 0);
  identity.value = {
    role: 'admin',
    user: { id: 77, email: 'manual@example.test', username: 'manual' },
    isAdmin: true,
    canEdit: true,
  };
  vi.spyOn(personalApi, 'tasks').mockResolvedValue([]);
  vi.spyOn(personalApi, 'records').mockResolvedValue([]);
  const devices = vi.spyOn(focusAccountApi, 'devices').mockResolvedValue([]);
  const send = vi.spyOn(focusAccountApi, 'send').mockRejectedValue(new Error('保留待确认记录'));
  vi.spyOn(focusAccountApi, 'status').mockResolvedValue({
    revision: 3,
    serverNow: now,
    statsTimeZone: 'Asia/Shanghai',
    phase: 'review',
    mode: 'count-up',
    minutes: 25,
    selectedTaskId: null,
    excludedSubtaskIds: [],
    round: null,
    editableDuration: true,
    attribution: {
      jobId: 'old',
      roundId: 'pending',
      run: 1,
      status: 'done',
      expiresAt: Date.now() + minuteMs,
    },
    pending: {
      id: 'pending',
      mode: 'count-up',
      openedAt: now - 60 * minuteMs,
      endedAt: now,
      elapsedMs: 60 * minuteMs,
      status: 'completed',
      reward: null,
      parentTask: project,
      allocations: testTasks.slice(0, 2).map((task) => ({ ...task, percent: 50 })),
    },
  });
  await open();
  await flushPromises();
  await click('继续分配');
  await vi.waitFor(() => expect(allocation()).not.toBeNull());
  expect(allocation()?.textContent).not.toMatch(/AI 分析|自由分配|重新分析/);
  expect(allocation()?.textContent).toContain('合计 100%');
  expect(devices).not.toHaveBeenCalled();
  await new DOMWrapper(allocation()!.querySelector('.time-range button')!).trigger('click');
  const inputs = allocation()!.querySelectorAll<HTMLInputElement>('input[type=datetime-local]');
  expect(inputs).toHaveLength(2);
  await new DOMWrapper(inputs[0]!).setValue('2026-12-29T14:30');
  await click('应用时间');
  await setPercent('algorithms', '60');
  await click('保存记录');
  expect(send).toHaveBeenCalledWith(
    {
      action: 'save',
      roundId: 'pending',
      shares: [60, 40],
      fromMs: now - 90 * minuteMs,
      toMs: now,
      elapsedMs: 90 * minuteMs,
    },
    3,
  );
});

it('账号同步不提示开始，操作失败不误报成功，倒计时等待对应记录到达', async () => {
  const now = Date.now();
  const running: AccountFocusSnapshot = {
    revision: 1,
    serverNow: now,
    statsTimeZone: 'Asia/Shanghai',
    phase: 'running',
    mode: 'countdown',
    minutes: 25,
    selectedTaskId: null,
    excludedSubtaskIds: [],
    round: { id: 'remote', elapsedMs: 0, openedAt: now, runningSince: now },
    pending: null,
    editableDuration: false,
  };
  identity.value = {
    role: 'admin',
    user: { id: 75, email: 'timer@example.test', username: 'timer' },
    isAdmin: true,
    canEdit: true,
  };
  vi.spyOn(personalApi, 'tasks').mockResolvedValue([]);
  const records = vi.spyOn(personalApi, 'records').mockResolvedValue([]);
  const status = vi.spyOn(focusAccountApi, 'status').mockResolvedValue(running);
  vi.spyOn(focusAccountApi, 'send').mockRejectedValue(new Error('计时状态已变化'));
  await open();
  await flushPromises();
  expect(document.querySelector('.n-message')).toBeNull();
  await click('暂停');
  expectNotice('计时状态已变化');
  const endedAt = now + 25 * minuteMs;
  status.mockResolvedValue({
    ...running,
    revision: 2,
    serverNow: endedAt,
    phase: 'idle',
    round: null,
  });
  await advance(25 * minuteMs);
  expectNotice('计时状态已变化');
  records.mockResolvedValue([
    {
      id: 'remote',
      mode: 'countdown',
      openedAt: now,
      endedAt,
      elapsedMs: 25 * minuteMs,
      status: 'completed',
      reward: { grade: 'regular', count: 1 },
    },
  ]);
  await queryClient.invalidateQueries({ queryKey: personalKeys.records(75) });
  await flushPromises();
  expectNotice('已记录 25 分钟，获得 1 枚普通番茄');
});

it('默认单任务，可自由专注或选择一个任务，确认后才生成记录', async () => {
  await open();
  await openPicker('tasks');
  expect(button('单任务').getAttribute('aria-pressed')).toBe('true');
  expect(button('多任务').getAttribute('aria-pressed')).toBe('false');
  expect(page!.find('select').exists()).toBe(false);
  expect(await taskOptions()).toEqual([
    { label: '自由专注', value: '' },
    ...testTasks.map(({ id, title }) => ({ label: title, value: id })),
  ]);
  expect(page!.get('.selection').text()).toBe('自由专注');
  await click('开始专注');
  expect(roundSummary()).toEqual({ title: '自由专注', items: [] });
  expect(page!.find('[data-picker="tasks"]').exists()).toBe(false);
  await advance(2000);
  await click('结束并记录');
  expect(stored().records).toHaveLength(0);
  expect(durationReadout().textContent?.trim()).toBe('不足 1 分钟');
  await click('保存记录');
  expect(stored().records[0]?.elapsedMs).toBe(2000);
  expect(stored().records[0]?.task).toBeUndefined();

  await select('fundamentals');
  await click('开始专注');
  expect(roundSummary()).toEqual({ title: '复习八股', items: [] });
  await advance(5000);
  await click('结束并记录');
  await setDuration('minutes', '4');
  await click('保存记录');
  expect(page!.get('.selection').text()).toBe('复习八股');
  expect(allocation()).toBeNull();
  expect(stored().records[0]).toMatchObject({
    task: { id: 'fundamentals', title: '复习八股' },
    elapsedMs: 4 * minuteMs,
  });
  expect(page!.get('.focus-metrics').text()).toContain('4 分钟');
  expect(page!.findAll('.history-duration').map((cell) => cell.text())).toEqual([
    '4 分钟',
    '不足 1 分钟',
  ]);

  await select('');
  expect(page!.get('.selection').text()).toBe('自由专注');
  expect(stored().selectedTaskId).toBeUndefined();
});

it('单任务用时可补长，无效输入不能提交，关闭和刷新保留输入', async () => {
  await open();
  await click('开始专注');
  const openedAt = Date.now();
  await advance(2000);
  const endedAt = Date.now();
  await click('结束并记录');
  for (const invalid of ['', '-1', '1.5', '60']) {
    await setDuration('minutes', invalid);
    expect(button('保存记录').disabled).toBe(true);
    expect(durationField('minutes').getAttribute('aria-invalid')).toBe('true');
  }
  await setDuration('minutes', '26');
  await setDuration('hours', '0');
  await click('稍后');
  await vi.waitFor(() => expect(durationField('minutes')).toBeNull());
  expect(stored().records).toHaveLength(0);
  page!.unmount();
  await open();
  await click('继续确认');
  expect(durationReadout().textContent?.trim()).toBe('26 分钟');
  await click('保存记录');
  expect(stored().records).toEqual([
    expect.objectContaining({
      openedAt,
      endedAt,
      elapsedMs: 26 * minuteMs,
      reward: { grade: 'silver', count: 1 },
    }),
  ]);
  expect(page!.get('.focus-metrics').text()).toContain('26 分钟');
});

it('编辑小时和分钟时选中旧值，错误定位到对应字段，修正后可保存', async () => {
  await openAllocation(taskIds.slice(0, 2), 95 * minuteMs + 123);
  durationReadout().click();
  await nextTick();
  const input = durationField('minutes');
  input.focus();
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 2]);
  // A click inside an existing selection would otherwise collapse it after the click handler.
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
  input.dispatchEvent(press);
  expect(press.defaultPrevented).toBe(true);
  input.setSelectionRange(2, 2);
  input.click();
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 2]);
  await setDuration('minutes', '3535');
  expect(button('保存记录').disabled).toBe(true);
  expect(durationField('hours').getAttribute('aria-invalid')).toBe('false');
  expect(document.getElementById('focus-record-duration-error')?.textContent).toContain('3535');
  await setDuration('minutes', ' ３５ ');
  expect(input.value).toBe('35');
  expect(button('保存记录').disabled).toBe(false);
  await click('保存记录');
  expect(stored().records[0].elapsedMs).toBe(95 * minuteMs + 123);
});

it('重新打开无效草稿后，输入第一位有效数字不会提前关闭编辑器', async () => {
  await openAllocation(taskIds.slice(0, 2));
  await setDuration('hours', '1');
  await setDuration('minutes', '8535');
  await click('稍后');
  await vi.waitFor(() => expect(durationField('minutes')).toBeNull());
  await click('继续分配');
  await setDuration('minutes', '3');
  expect(durationField('minutes')?.value).toBe('3');
  await setDuration('minutes', '35');
  await confirmDuration();
  expect(durationReadout().textContent?.trim()).toBe('1 小时 35 分钟');
  await click('保存记录');
  expect(stored().records[0].elapsedMs).toBe(95 * minuteMs);
});

it('两项分配中锁定 0% 后可在自动补足项旁解锁，保持正在调整的任务和比例', async () => {
  await openAllocation(taskIds.slice(0, 2));
  moveSlider(0);
  releaseSlider();
  await nextTick();
  expect(button('解锁此项')).toBeDefined();
  pick('fundamentals').click();
  await nextTick();
  expect(slider().disabled).toBe(true);
  expect(button('保存记录').disabled).toBe(false);
  await click('解锁另一项');
  expect(shares()).toEqual([0, 100]);
  expect(slider().disabled).toBe(false);
  expect(pick('fundamentals').getAttribute('aria-pressed')).toBe('true');
  moveSlider(75);
  releaseSlider();
  await nextTick();
  expect(shares()).toEqual([25, 75]);
  await click('解锁此项');
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
});

it('单任务直接编辑用时，支持撤销和键盘确认', async () => {
  await open();
  await click('开始专注');
  await advance(71_000);
  await click('结束并记录');
  expect(document.querySelector('[aria-label="快速调整用时"]')).toBeNull();
  expect(durationReadout().textContent?.trim()).toBe('1 分钟');
  await setDuration('minutes', '42');
  durationField('minutes').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
  await nextTick();
  expect(durationReadout().textContent?.trim()).toBe('1 分钟');
  await setDuration('minutes', '25');
  await confirmDuration();
  expect(durationReadout().textContent?.trim()).toBe('25 分钟');
  expect(document.activeElement).toBe(button('保存记录'));
  expect(stored().records).toHaveLength(0);
  await click('保存记录');
  expect(stored().records[0]?.elapsedMs).toBe(25 * minuteMs);
});

it('可取消本轮子任务，零项禁止开始，一项仍计入父任务', async () => {
  seedGroup(taskIds.slice(0, 2));
  await open();
  await select(project.id);
  expect(subtask('刷算法题').element).toHaveProperty('checked', true);
  expect(subtask('复习八股').element).toHaveProperty('checked', true);
  await subtask('刷算法题').setValue(false);
  await subtask('复习八股').setValue(false);
  expect(button('开始专注').disabled).toBe(false);
  await click('开始专注');
  expectNotice('请至少选择一项子任务。');
  expect(stored().round).toBeNull();
  await openPicker('tasks');
  await subtask('复习八股').setValue(true);
  await click('开始专注');
  expect(roundSummary()).toEqual({ title: project.title, items: ['复习八股'] });
  await advance(5000);
  await click('结束并记录');
  expect(allocation()).toBeNull();
  await click('保存记录');
  expect(stored().records[0]).toMatchObject({ task: testTasks[1], parentTask: project });
});

it('恢复先前选中的子任务时，显示父任务且只勾选该子任务', async () => {
  seedGroup(taskIds.slice(0, 2));
  writeFocusSession({ ...readFocusSession(), selectedTaskId: 'algorithms' });
  await open();
  expect(page!.get('.selection').text()).toBe(project.title);
  await openPicker('tasks');
  expect(stored().selectedTaskId).toBe(project.id);
  expect(subtask('刷算法题').element).toHaveProperty('checked', true);
  expect(subtask('复习八股').element).toHaveProperty('checked', false);
  await click('开始专注');
  await advance(3000);
  await click('结束并记录');
  await click('保存记录');
  expect(stored().records[0]).toMatchObject({ task: testTasks[0], parentTask: project });
});

it('本轮任务摘要保留完整长名称', async () => {
  const task = {
    ...testTasks[0]!,
    title: '复习排序、图和动态规划并记录这次练习中遇到的边界条件'.repeat(3),
  };
  seedTask(task);
  await openAllocation();
  expect(roundSummary().items[0]).toBe(task.title);
});

it('父任务没有待办子任务时直接记录父任务时长', async () => {
  seedGroup(taskIds.slice(0, 2));
  for (const id of taskIds.slice(0, 2)) {
    const key = focusTaskPrefix + id;
    localStorage.setItem(
      key,
      JSON.stringify({
        ...JSON.parse(localStorage.getItem(key)!),
        completedAt: Date.now(),
      }),
    );
  }
  await open();
  await select(project.id);
  expect(document.querySelector('.focus-subtask-options')).toBeNull();
  await click('开始专注');
  expect(roundSummary()).toEqual({ title: project.title, items: [] });
  await advance(5000);
  await click('结束并记录');
  await click('保存记录');
  expect(stored().records[0]?.task).toEqual(project);
  expect(stored().records[0]?.parentTask).toBeUndefined();
});

it('不足一分钟显示短时提示，计时记录保留毫秒和半枚番茄', async () => {
  await openAllocation(taskIds, 9317);
  moveSlider(7);
  releaseSlider();
  await nextTick();
  await setPercent('fundamentals', '19');
  await nextTick();

  const expectedDurations = ['不足 1 分钟', '不足 1 分钟', '不足 1 分钟'];
  expect(durationReadout().textContent?.trim()).toBe('不足 1 分钟');
  expect(Array.from(allocation()!.querySelectorAll('.task-time'), (e) => e.textContent)).toEqual(
    expectedDurations,
  );
  await click('保存记录');
  expect(page!.get('.focus-metrics').text()).toContain('不足 1 分钟');
  expect(page!.get('.history-duration').text()).toBe('不足 1 分钟');
  expect(page!.get('.record-tomato').text()).toContain('0.5 枚');
  expect(stored().records[0]?.elapsedMs).toBe(9317);
  expect(stored().records[0]?.allocations?.map(({ percent }) => percent)).toEqual([7, 19, 74]);
});

it('父任务默认纳入全部子任务，暂停、关闭与刷新保留冻结用时和比例，只保存一次', async () => {
  seedGroup();
  await open();
  await select(project.id);
  const selectedTitles = testTasks.map(({ title }) => title);
  await click('开始专注');
  expect(page!.find('[data-picker="tasks"]').exists()).toBe(false);
  expect(roundSummary()).toEqual({ title: project.title, items: selectedTitles });
  await advance(7000);
  await click('暂停');
  expect(roundSummary()).toEqual({ title: project.title, items: selectedTitles });
  await advance(200_000);
  await click('继续');
  await advance(3000);
  await click('结束并记录');
  expect(durationReadout().textContent?.trim()).toBe('不足 1 分钟');
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([34, 33, 33]);
  expect(stored().records).toHaveLength(0);

  moveSlider(60);
  await nextTick();
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([60, 20, 20]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
  releaseSlider();
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['algorithms']);
  await nextTick();
  expect(pick('algorithms').getAttribute('aria-pressed')).toBe('true');
  expect(slider().disabled).toBe(true);
  expect(allocation()?.querySelector('[aria-label="快速调整用时"]')).toBeNull();
  await setDuration('minutes', '20');
  await confirmDuration();
  expect(durationReadout().textContent?.trim()).toBe('20 分钟');
  expect(allocation()?.querySelector('.task-time')?.textContent).toBe('12 分钟');
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([60, 20, 20]);
  await click('稍后');
  expect(stored().allocationDraft?.open).toBe(false);
  await vi.waitFor(() => expect(allocation()).toBeNull());
  expect(page!.text()).not.toContain('开始专注');
  page!.unmount();
  await open();
  expect(allocation()).toBeNull();
  await click('继续分配');
  expect(roundSummary()).toEqual({ title: project.title, items: selectedTitles });
  expect(percent('algorithms').value).toBe('60');
  expect(allocation()?.textContent).toContain('合计 100%');
  expect(percent('algorithms').disabled).toBe(true);
  expect(lockButton('algorithms')?.getAttribute('aria-label')).toContain('刷算法题');

  const confirm = button('保存记录', allocation()!);
  confirm.click();
  confirm.click();
  await flushPromises();
  expect(stored().pending).toBeNull();
  expect(stored().records).toHaveLength(1);
  expect(stored().records[0]?.elapsedMs).toBe(20 * minuteMs);
  expect(stored().records[0]?.allocations?.map(({ percent }) => percent)).toEqual([60, 20, 20]);
  expect(stored().records[0]).not.toHaveProperty('fixedTaskIds');
  expect(page!.get('.focus-metrics').text()).toContain('20 分钟');
  expect(page!.get('.focus-metrics').text()).toContain('0.5 枚');
  expect(page!.get('.history-duration').text()).toBe('20 分钟');
  expect(page!.findAll('.focus-history .history-row')).toHaveLength(1);
});

it('倒计时自然结束按准确到点时间计算，提前结束不奖励，放弃需确认', async () => {
  seedGroup(taskIds.slice(0, 2));
  await open();
  await select(project.id);
  await pickMode('番茄倒计时');
  await click('开始专注');
  const openedAt = Date.now();
  await advance(26 * minuteMs);
  expect(stored().pending).toMatchObject({
    endedAt: openedAt + 25 * minuteMs,
    elapsedMs: 25 * minuteMs,
    status: 'completed',
  });
  expect(durationField('minutes')).toBeNull();
  expect(durationReadout()).toBeNull();
  await click('保存记录');

  await click('开始专注');
  await advance(5 * minuteMs);
  await click('结束本轮');
  expect(stored().pending).toMatchObject({
    elapsedMs: 5 * minuteMs,
    status: 'ended-early',
    reward: null,
  });
  await setDuration('minutes', '46');
  await click('保存记录');
  expectNotice('已记录 46 分钟');
  expect(page!.get('.history-duration').text()).toBe('46 分钟');
  expect(stored().records[0]).toMatchObject({ status: 'ended-early', reward: null });
  expect(page!.get('.focus-metrics').text()).toContain('1 小时11 分钟');
  expect(page!.get('.focus-metrics').text()).toContain('1 枚');

  await click('开始专注');
  await advance(5000);
  await click('结束本轮');
  await click('稍后');
  expectNotice('本轮专注已保留，可稍后继续分配');
  await click('放弃本轮');
  await click('保留草稿');
  expect(stored().pending).not.toBeNull();
  await click('放弃本轮');
  await click('放弃本轮', document.querySelector('.n-dialog')!);
  expectNotice('已放弃本轮专注');
  expect(stored().pending).toBeNull();
  expect(stored().records).toHaveLength(2);
});

it('本地写入失败时保留分配，重试成功后才计入累计', async () => {
  seedGroup(taskIds.slice(0, 2));
  await open();
  await select(project.id);
  await click('开始专注');
  await advance(6000);
  await click('结束并记录');
  moveSlider(75);
  releaseSlider();
  await nextTick();
  await setDuration('minutes', '8');
  const setItem = Storage.prototype.setItem;
  const failSave = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (this === localStorage) throw new Error('storage is full');
    setItem.call(this, key, value);
  });
  await click('保存记录');
  expectNotice('保存失败，本轮用时已保留，请重试');
  expect(allocation()?.textContent).toContain('保存失败');
  expect(durationReadout().disabled).toBe(true);
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([75, 25]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['algorithms']);
  expect(stored().records).toHaveLength(0);
  await click('稍后');
  expect(page!.get('.focus-footer [role="alert"]').text()).toContain('学习记录保存失败');
  failSave.mockRestore();
  await click('继续分配');
  await click('重试保存');
  expectNotice('已记录 8 分钟，获得 0.5 枚普通番茄');
  expect(stored().records).toHaveLength(1);
  expect(stored().records[0]?.elapsedMs).toBe(8 * minuteMs);
  expect(stored().records[0]?.allocations?.map(({ percent }) => percent)).toEqual([75, 25]);
});

it('滑块松手锁定当前任务，键盘连续调整到回车才锁定，最后一项自动补足', async () => {
  await openAllocation();
  expect(allocation()?.querySelectorAll('input[type=range]')).toHaveLength(1);
  const arcs = allocation()!.querySelectorAll('.allocation-ring .slice');
  expect(arcs).toHaveLength(3);
  expect(arcs[0].classList.contains('active')).toBe(true);
  arcs[2].dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await nextTick();
  expect(pick('interviews').getAttribute('aria-pressed')).toBe('true');
  expect(arcs[2].classList.contains('active')).toBe(true);
  moveSlider(25);
  moveSlider(30);
  await nextTick();
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
  releaseSlider();
  await nextTick();
  expect(lockButton('interviews').getAttribute('aria-pressed')).toBe('true');
  expect(percent('interviews').disabled).toBe(true);
  expect(slider().disabled).toBe(true);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['interviews']);
  pick('fundamentals').click();
  await nextTick();
  expect(slider().max).toBe('70');
  expect(arcs[1].classList.contains('active')).toBe(true);
  slider().focus();
  for (const value of [49, 50]) {
    slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    moveSlider(value);
    releaseSlider();
    await nextTick();
    expect(slider().disabled).toBe(false);
  }
  slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(shares()).toEqual([20, 50, 30]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['interviews', 'fundamentals']);
  await nextTick();
  pick('algorithms').click();
  await nextTick();
  expect(percent('algorithms').disabled).toBe(true);
  expect(allocation()?.textContent).toContain('自动补足');
  expect(button('均分剩余').disabled).toBe(true);
  lockButton('interviews').click();
  await nextTick();
  expect(shares()).toEqual([20, 50, 30]);
  expect(slider().max).toBe('50');
  await click('均分剩余');
  expect(shares()).toEqual([25, 50, 25]);
});

it('取消拖动或切换任务后，延迟到达的滑块事件不会锁定其他任务', async () => {
  await openAllocation();
  const input = slider();
  input.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
  moveSlider(55);
  input.dispatchEvent(new PointerEvent('pointercancel', { pointerType: 'touch' }));
  releaseSlider();
  await nextTick();
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);

  moveSlider(45);
  pick('interviews').click();
  await nextTick();
  releaseSlider();
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
  expect(slider().disabled).toBe(false);
});

it('输入百分比可确认、撤销、回退和限制上限，锁定项不被一键分配覆盖', async () => {
  await openAllocation();
  await setPercent('algorithms', '50');
  lockButton('algorithms').click();
  await nextTick();
  await setPercent('fundamentals', '30', '');
  expect(shares()).toEqual([50, 30, 20]);
  lockButton('algorithms').click();
  await nextTick();
  await setPercent('algorithms', '70');
  expect(shares()).toEqual([70, 18, 12]);
  for (const [value, key] of [
    ['10', 'Escape'],
    ['', 'Enter'],
    ['-1', ''],
    ['3.5', 'Enter'],
    ['x', ''],
  ]) {
    await setPercent('algorithms', value, key);
    expect(percent('algorithms').value).toBe('70');
    expect(shares()).toEqual([70, 18, 12]);
  }
  lockButton('algorithms').click();
  await nextTick();
  await setPercent('fundamentals', '99');
  expect(shares()).toEqual([70, 30, 0]);
  pick('interviews').click();
  await nextTick();
  await click('剩余全给此项');
  expect(shares()).toEqual([70, 0, 30]);
  await click('均分剩余');
  expect(shares()).toEqual([70, 15, 15]);
});

it('触摸拖动经过 100% 不丢失原有权重，单色整环可通过列表重新分配', async () => {
  await openAllocation();
  await setPercent('fundamentals', '60');
  pick('algorithms').click();
  await nextTick();
  const before = shares()!;
  slider().dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
  moveSlider(100);
  await nextTick();
  expect(shares()).toEqual([100, 0, 0]);
  expect(allocation()?.querySelectorAll('.allocation-ring .slice')).toHaveLength(1);
  expect(allocation()?.querySelector('.slice circle')).not.toBeNull();
  moveSlider(before[0]);
  releaseSlider();
  await nextTick();
  expect(shares()).toEqual(before);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
  await click('全部分给此项');
  expect(shares()).toEqual([100, 0, 0]);
  expect(percent('interviews').disabled).toBe(false);
  await setPercent('interviews', '1');
  expect(shares()).toEqual([99, 0, 1]);
  expect(allocation()?.querySelectorAll('.allocation-ring .slice')).toHaveLength(2);
  lockButton('fundamentals').click();
  await nextTick();
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['fundamentals']);
});

it('恢复旧草稿后键盘调至 0%，移开焦点自动锁定，解锁后可重新调整', async () => {
  await openAllocation(taskIds.slice(0, 2));
  const old = stored();
  delete old.allocationDraft;
  delete old.pending!.parentTask;
  sessionStorage.setItem(
    'mianjing.focus-session.v1',
    JSON.stringify({
      ...old,
      taskMode: 'multi',
      selectedTaskIds: taskIds.slice(0, 2),
    }),
  );
  page!.unmount();
  await open();
  await nextTick();
  const editable = slider();
  expect(editable.disabled).toBe(false);
  editable.focus();
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  moveSlider(0);
  releaseSlider();
  await nextTick();
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
  button('稍后').focus();
  await nextTick();
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([0, 100]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['algorithms']);
  expect(percent('fundamentals').disabled).toBe(true);
  lockButton('algorithms').click();
  await nextTick();
  expect(slider().disabled).toBe(false);
  expect(percent('fundamentals').disabled).toBe(false);
});

async function reviewWithOmissions(...titles: string[]) {
  seedGroup();
  await open();
  await select(project.id);
  for (const title of titles) await subtask(title).setValue(false);
  await click('开始专注');
  await advance(60_000);
  await click('结束并记录');
}

async function pressReview(label: string) {
  const el = document.querySelector<HTMLButtonElement>(
    '.allocation-modal [aria-label="' + label + '"]',
  );
  expect(el).not.toBeNull();
  el!.click();
  await flushPromises();
}

it('补选只列同组未完成项，保留锁定、总时长和下轮设置，稍后刷新仍可均分', async () => {
  seedTask({ id: 'other', title: '其他项目' });
  localStorage.setItem(
    focusTaskPrefix + 'finished',
    JSON.stringify({
      id: 'finished',
      title: '已完成',
      parentId: project.id,
      createdAt: Date.now(),
      completedAt: Date.now(),
    }),
  );
  await reviewWithOmissions('整理面经');
  moveSlider(60);
  releaseSlider();
  await click('补选子任务（1）');
  await pressReview('添加「整理面经」');
  expect(stored().pending?.allocations?.map((r) => r.percent)).toEqual([60, 40, 0]);
  expect(pick('interviews').getAttribute('aria-pressed')).toBe('true');
  expect(slider().value).toBe('0');
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['algorithms']);
  expect(document.querySelector('#supplement-toggle')).toBeNull();
  expect(roundSummary().items).toEqual(testTasks.map((t) => t.title));
  await click('稍后');
  page!.unmount();
  await open();
  await click('继续分配');
  expect(stored().allocationDraft?.addedTaskIds).toEqual(['interviews']);
  await click('均分剩余');
  await click('保存记录');
  expect(stored().records).toHaveLength(1);
  expect(stored().records[0].allocations?.map((r) => r.percent)).toEqual([60, 20, 20]);
  expect(stored().records[0].elapsedMs).toBe(60_000);
  expect(stored().excludedSubtaskIds).toEqual(['interviews']);
});

it('单项可连续补选和撤销，未分配时二次确认，撤销后还原单项', async () => {
  await reviewWithOmissions('复习八股', '整理面经');
  await setDuration('minutes', '10');
  await confirmDuration();
  await click('补选子任务（2）');
  await pressReview('添加「复习八股」');
  await pressReview('添加「整理面经」');
  expect(stored().pending?.allocations?.map((r) => r.percent)).toEqual([100, 0, 0]);
  await click('保存记录');
  expect(stored().records).toHaveLength(0);
  await click('返回调整');
  await setPercent('interviews', '30');
  await nextTick();
  expect(stored().pending?.allocations?.map((r) => r.percent)).toEqual([70, 0, 30]);
  await pressReview('撤销补选「整理面经」');
  expect(stored().pending?.allocations?.map((r) => r.percent)).toEqual([100, 0]);
  await pressReview('撤销补选「复习八股」');
  expect(stored().allocationDraft).toBeUndefined();
  expect(stored().pending?.task).toEqual(testTasks[0]);
  expect(durationReadout().textContent?.trim()).toBe('10 分钟');
  await click('保存记录');
  expect(stored().records[0].elapsedMs).toBe(10 * minuteMs);
  expect(stored().records[0].allocations).toBeUndefined();
});

it('允许确认零比例补选，已有的 100% 锁定不会被自动解锁', async () => {
  await reviewWithOmissions('整理面经');
  moveSlider(100);
  releaseSlider();
  await click('补选子任务（1）');
  await pressReview('添加「整理面经」');
  expect(allocation()?.textContent).toContain('请先解锁');
  expect(percent('interviews').disabled).toBe(true);
  await click('保存记录');
  await click('继续保存');
  expect(stored().records[0].allocations?.map((r) => r.percent)).toEqual([100, 0, 0]);
});

it('游客补选的任务被删除时保留草稿，撤销补选后可重试', async () => {
  await reviewWithOmissions('整理面经');
  await click('补选子任务（1）');
  await pressReview('添加「整理面经」');
  await click('平均分配');
  localStorage.removeItem(focusTaskPrefix + 'interviews');
  await click('保存记录');
  expect(stored().records).toHaveLength(0);
  expect(allocation()?.textContent).toContain('已不可用');
  await pressReview('撤销补选「整理面经」');
  await click('保存记录');
  expect(stored().records[0].allocations).toHaveLength(2);
});

it('控制条按实际参与项计数，展开查看分组和直接计时任务，关闭不改变本轮', async () => {
  seedGroup(['algorithms', 'fundamentals']);
  await open();
  await pickMode('多任务');
  await select(project.id);
  await select('interviews');
  await nextTick();
  await subtask('刷算法题').setValue(false);
  await click('开始专注');
  const round = stored().round;
  const details = page!.get<HTMLDetailsElement>('.focus-dock details');
  const trigger = details.get('summary');
  expect(trigger.get('.task-names').text()).toBe('项目练习 · 整理面经');
  expect(trigger.get('.task-count').text()).toBe('2 项任务');
  expect(details.element.open).toBe(false);
  await trigger.trigger('click');
  expect(details.element.open).toBe(true);
  expect(details.findAll('.focus-task-summary-heading').map((group) => group.text())).toEqual([
    '项目练习复习八股',
    '整理面经直接计时',
  ]);
  await details.trigger('keydown', { key: 'Escape' });
  expect(details.element.open).toBe(false);
  expect(document.activeElement).toBe(trigger.element);
  await trigger.trigger('click');
  await details.trigger('toggle');
  await page!.get('[role="timer"]').trigger('pointerdown');
  expect(details.element.open).toBe(false);
  expect(stored().round).toEqual(round);
});

it('多任务独立记忆，分组全选、补选、刷新和保存仍对应原父任务', async () => {
  seedGroup(['algorithms', 'fundamentals']);
  const resume = { id: 'resume', title: '简历' };
  seedTask(resume);
  seedTask({ ...testTasks[2], ...{ parentId: resume.id } });
  await open();
  await select(project.id);
  await pickMode('多任务');
  expect(button('开始专注').disabled).toBe(false);
  await click('开始专注');
  expectNotice('多任务模式下，请至少选择两个父任务。');
  expect(stored().round).toBeNull();
  await openPicker('tasks');
  await select(project.id);
  await select(resume.id);
  await nextTick();
  expect(document.querySelectorAll('.parent-option input:checked')).toHaveLength(2);
  await new DOMWrapper(document.querySelector<HTMLInputElement>('.group-toggle input')!).setValue(
    false,
  );
  expect(button('开始专注').disabled).toBe(false);
  await click('开始专注');
  expectNotice(`请为「${project.title}」至少勾选一项子任务。`);
  expect(stored().round).toBeNull();
  await openPicker('tasks');
  await subtask('刷算法题').setValue(true);
  await pickMode('单任务');
  expect(stored().selectedTaskId).toBe(project.id);
  await pickMode('多任务');
  expect(stored().multiExcludedSubtaskIds).toEqual(['fundamentals']);
  await click('开始专注');
  expect(stored().round?.tasks?.map((task) => task.parentTask?.id)).toEqual([
    project.id,
    resume.id,
  ]);
  await advance(60000);
  await click('结束并记录');
  expect(shares()).toEqual([50, 50]);
  await click('补选子任务（1）');
  await pressReview('添加「项目练习 / 复习八股」');
  expect(shares()).toEqual([50, 50, 0]);
  await click('稍后');
  page!.unmount();
  await open();
  await click('继续分配');
  expect(stored().allocationDraft?.addedTaskIds).toEqual(['fundamentals']);
  await setPercent('fundamentals', '20');
  const headers = allocation()!.querySelectorAll('.allocation-group');
  expect(Array.from(headers, (header) => header.querySelector('span')?.textContent)).toEqual([
    '60%',
    '40%',
  ]);
  expect(allocation()?.querySelectorAll('.task-time')).toHaveLength(3);
  expect(durationReadout().textContent?.trim()).toBe('1 分钟');
  await click('保存记录');
  expect(stored().records).toHaveLength(1);
  expect(
    stored().records[0].allocations?.map((item) => [item.parentTask?.id, item.percent]),
  ).toEqual([
    [project.id, 40],
    [resume.id, 40],
    [project.id, 20],
  ]);
  expect(stored().multiExcludedSubtaskIds).toEqual(['fundamentals']);
  sessionStorage.clear();
  expect(readFocusSession().selectedParentIds).toEqual([project.id, resume.id]);
});

it('多任务倒计时自然结束保留直接计时的父任务并进入结算', async () => {
  await open();
  await pickMode('番茄倒计时');
  await pickMode('多任务');
  for (const id of taskIds.slice(0, 2)) await select(id);
  await nextTick();
  await click('开始专注');
  await advance(25 * 60000);
  expect(stored().pending?.allocations?.map((row) => row.parentTask?.id)).toEqual(
    taskIds.slice(0, 2),
  );
  expect(stored().records).toHaveLength(0);
  await click('保存记录');
  expect(stored().records).toHaveLength(1);
  expect(stored().records[0].reward?.count).toBe(1);
});

it('进位显示后打开编辑器，未改动时保留毫秒和原始奖励', async () => {
  await open();
  await click('开始专注');
  await advance(24 * minuteMs + 40_321);
  await click('结束并记录');
  expect(durationReadout().textContent?.trim()).toBe('25 分钟');
  durationReadout().click();
  await nextTick();
  expect(durationField('hours').value).toBe('00');
  expect(durationField('minutes').value).toBe('25');
  await confirmDuration();
  await click('保存记录');
  expect(stored().records[0]).toMatchObject({
    elapsedMs: 24 * minuteMs + 40_321,
    reward: { count: 0.5 },
  });
});

it('保留未编辑的短时记录，只允许修改为至少一分钟，可输入超过一天的用时', async () => {
  await open();
  await click('开始专注');
  await advance(59_999);
  await click('结束并记录');
  durationReadout().click();
  await nextTick();
  await confirmDuration();
  await click('保存记录');
  expect(stored().records[0].elapsedMs).toBe(59_999);
  await click('开始专注');
  await advance(59 * minuteMs + 30_000);
  await click('结束并记录');
  expect(durationReadout().textContent?.trim()).toBe('1 小时');
  await setDuration('hours', '0');
  expect(button('保存记录').disabled).toBe(true);
  await setDuration('hours', '27');
  await setDuration('minutes', '13');
  await confirmDuration();
  expect(durationReadout().textContent?.trim()).toBe('27 小时 13 分钟');
  await click('保存记录');
  expect(stored().records[0].elapsedMs).toBe((27 * 60 + 13) * minuteMs);
});

async function renderedShares() {
  await new Promise(requestAnimationFrame);
  await nextTick();
  return taskIds.map((id) => Number(percent(id).value));
}

function ringPointer() {
  const svg = allocation()!.querySelector<SVGSVGElement>('.allocation-ring svg')!;
  svg.setPointerCapture = vi.fn();
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 260, 260));
  return async (type: string, position: number, selector?: string) => {
    const rad = (position * Math.PI) / 50;
    const event = new MouseEvent(type, {
      bubbles: true,
      clientX: 130 + 103 * Math.sin(rad),
      clientY: 130 - 103 * Math.cos(rad),
    });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    (selector ? svg.querySelector(selector)! : svg).dispatchEvent(event);
    await nextTick();
  };
}

it('拖动圆环跨过十二点，经过 100% 再回拉沿用初始权重，取消或回到原值不锁定', async () => {
  await openAllocation();
  await setPercent('algorithms', '40');
  await setPercent('fundamentals', '30');
  const pointer = ringPointer();
  await pointer('pointerdown', 95, '.slice');
  await pointer('pointermove', 5);
  expect(await renderedShares()).toEqual([50, 25, 25]);
  expect(shares()).toEqual([40, 30, 30]); // Preview is not committed during a drag.
  await pointer('pointercancel', 5);
  expect(shares()).toEqual([40, 30, 30]);
  await pointer('pointerdown', 40, '.grip');
  await pointer('pointermove', 75);
  await pointer('pointermove', 0);
  expect(await renderedShares()).toEqual([100, 0, 0]);
  await pointer('pointermove', 65);
  await pointer('pointermove', 40);
  await pointer('pointerup', 40);
  expect(shares()).toEqual([40, 30, 30]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
});
it('拖动未选中的扇区，保持已锁比例，松手后仅锁本项，末项自动补足', async () => {
  await openAllocation();
  await setPercent('interviews', '10');
  lockButton('interviews').click();
  await nextTick();
  const pointer = ringPointer();
  const initial = shares()!;
  await pointer('pointerdown', 70, '.slice:nth-child(2)');
  await pointer('pointermove', 80);
  expect(await renderedShares()).toEqual([initial[0] - 10, initial[1] + 10, 10]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['interviews']);
  await pointer('pointerup', 80);
  expect(shares()).toEqual([initial[0] - 10, initial[1] + 10, 10]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['interviews', 'fundamentals']);
  expect(allocation()!.querySelector('.grip')).toBeNull();
});

it('四项从 40:30:20:10 拖至 50:24:16:10，锁定项不变，分钟数守恒', async () => {
  seedTask({ id: 'writing', title: '写笔记' });
  await openAllocation([...taskIds, 'writing'], 179 * minuteMs);
  await setPercent('writing', '10');
  lockButton('writing').click();
  await nextTick();
  await setPercent('algorithms', '40');
  lockButton('algorithms').click();
  await nextTick();
  await setPercent('fundamentals', '30');
  lockButton('algorithms').click();
  await nextTick();
  expect(shares()).toEqual([40, 30, 20, 10]);
  const pointer = ringPointer();
  await pointer('pointerdown', 40, '.grip');
  await pointer('pointermove', 45);
  await pointer('pointermove', 50);
  await pointer('pointerup', 50);
  expect(shares()).toEqual([50, 24, 16, 10]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['writing', 'algorithms']);
  expect([...allocation()!.querySelectorAll('.task-time')].map((el) => el.textContent)).toEqual([
    '1 小时 29 分钟',
    '43 分钟',
    '29 分钟',
    '18 分钟',
  ]);
});
