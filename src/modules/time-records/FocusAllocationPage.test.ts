import { identity } from '@/modules/auth/session';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider, NSelect } from 'naive-ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import TimeRecordsPage from './TimeRecordsPage.vue';
import { minuteMs } from './focusModel';
import { focusTaskPrefix } from './focusTasks';
import { readFocusRecords, readFocusSession, writeFocusSession } from './focusStorage';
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

async function select(ids: string) {
  page!.getComponent(NSelect).vm.$emit('update:value', ids);
  await nextTick();
}

async function advance(ms: number) {
  vi.setSystemTime(Date.now() + ms);
  window.dispatchEvent(new Event('pageshow'));
  await flushPromises();
}

function allocation() {
  return document.querySelector<HTMLElement>('[aria-labelledby="allocation-heading"]');
}

function durationField(field: 'minutes' | 'seconds') {
  return document.querySelector<HTMLInputElement>('#focus-record-' + field)!;
}

function durationReadout() {
  return document.querySelector<HTMLButtonElement>('.duration-readout')!;
}

async function setDuration(field: 'minutes' | 'seconds', value: string) {
  if (!durationField(field)) {
    durationReadout().click();
    await nextTick();
  }
  const input = durationField(field);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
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

function slider(id: string) {
  return document.querySelector<HTMLInputElement>('#allocation-' + id)!;
}

function moveSlider(id: string, value: number) {
  const input = slider(id);
  input.valueAsNumber = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function releaseSlider(id: string) {
  slider(id).dispatchEvent(new Event('change', { bubbles: true }));
}

function unlockButton(id: string) {
  return document.querySelector<HTMLButtonElement>('#unlock-allocation-' + id);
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
  const label = page!
    .findAll('.focus-subtask-options label')
    .find((option) => option.text() === title);
  expect(label, title).toBeDefined();
  return label!.get('input[type="checkbox"]');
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

it('默认单任务，可自由专注或选择一个任务，确认后才生成记录', async () => {
  await open();
  expect(page!.find('[aria-label="任务模式"]').exists()).toBe(false);
  expect(page!.find('select').exists()).toBe(false);
  expect(page!.getComponent(NSelect).props('options')).toEqual([
    { label: '自由专注', value: '' },
    ...testTasks.map(({ id, title }) => ({ label: title, value: id })),
  ]);
  expect(page!.getComponent(NSelect).props('value')).toBe('');
  await click('开始专注');
  expect(roundSummary()).toEqual({ title: '自由专注', items: [] });
  expect(page!.findComponent(NSelect).exists()).toBe(false);
  await advance(2000);
  await click('结束并记录');
  expect(stored().records).toHaveLength(0);
  expect(durationReadout().textContent?.trim()).toBe('00:02');
  await click('保存记录');
  expect(stored().records[0]?.elapsedMs).toBe(2000);
  expect(stored().records[0]?.task).toBeUndefined();

  await select('fundamentals');
  await click('开始专注');
  expect(roundSummary()).toEqual({ title: '复习八股', items: [] });
  await advance(5000);
  await click('结束并记录');
  await setDuration('seconds', '4');
  await click('保存记录');
  expect(page!.getComponent(NSelect).props('value')).toBe('fundamentals');
  expect(allocation()).toBeNull();
  expect(stored().records[0]).toMatchObject({
    task: { id: 'fundamentals', title: '复习八股' },
    elapsedMs: 4000,
  });
  expect(page!.get('.focus-metrics').text()).toContain('6 秒');
  expect(page!.findAll('.history-duration').map((cell) => cell.text())).toEqual(['4 秒', '2 秒']);

  await select('');
  expect(page!.getComponent(NSelect).props('value')).toBe('');
  expect(stored().selectedTaskId).toBeUndefined();
});

it('单任务用时可补长，无效输入不能提交，关闭和刷新保留输入', async () => {
  await open();
  await click('开始专注');
  const openedAt = Date.now();
  await advance(2000);
  const endedAt = Date.now();
  await click('结束并记录');
  for (const invalid of ['', '-1', '1.5', '60', '0']) {
    await setDuration('seconds', invalid);
    expect(button('保存记录').disabled).toBe(true);
    expect(durationField('seconds').getAttribute('aria-invalid')).toBe('true');
  }
  await setDuration('minutes', '26');
  await setDuration('seconds', '0');
  await click('稍后');
  await vi.waitFor(() => expect(durationField('minutes')).toBeNull());
  expect(stored().records).toHaveLength(0);
  page!.unmount();
  await open();
  await click('继续确认');
  expect(durationReadout().textContent?.trim()).toBe('26:00');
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

it('快捷增减以整秒调整并停在一秒，原位编辑支持撤销和键盘确认', async () => {
  await open();
  await click('开始专注');
  await advance(2100);
  await click('结束并记录');
  const action = (name: string) =>
    document.querySelector<HTMLButtonElement>(`.duration-adjustments [aria-label="${name}"]`)!;
  const activate = async (label: string) => {
    action(label).click();
    await nextTick();
  };
  await activate('减少 10 秒');
  expect(durationReadout().textContent?.trim()).toBe('00:01');
  expect(action('减少 10 秒').disabled).toBe(true);
  expect(action('减少 1 分钟').disabled).toBe(true);
  await activate('增加 1 分钟');
  await activate('增加 10 秒');
  expect(durationReadout().textContent?.trim()).toBe('01:11');
  await setDuration('seconds', '42');
  durationField('seconds').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
  await nextTick();
  expect(durationReadout().textContent?.trim()).toBe('01:11');
  await setDuration('seconds', '25');
  durationField('seconds').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
  await flushPromises();
  expect(durationReadout().textContent?.trim()).toBe('01:25');
  expect(document.activeElement).toBe(button('保存记录'));
  expect(stored().records).toHaveLength(0);
  await click('保存记录');
  expect(stored().records[0]?.elapsedMs).toBe(85_000);
});

it('可取消本轮子任务，零项禁止开始，一项仍计入父任务', async () => {
  seedGroup(taskIds.slice(0, 2));
  await open();
  await select(project.id);
  expect(subtask('刷算法题').element).toHaveProperty('checked', true);
  expect(subtask('复习八股').element).toHaveProperty('checked', true);
  await subtask('刷算法题').setValue(false);
  await subtask('复习八股').setValue(false);
  expect(button('开始专注').disabled).toBe(true);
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
  expect(page!.getComponent(NSelect).props('value')).toBe(project.id);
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
  expect(page!.find('.focus-subtasks').exists()).toBe(false);
  await click('开始专注');
  expect(roundSummary()).toEqual({ title: project.title, items: [] });
  await advance(5000);
  await click('结束并记录');
  await click('保存记录');
  expect(stored().records[0]?.task).toEqual(project);
  expect(stored().records[0]?.parentTask).toBeUndefined();
});

it('时长显示整秒，计时记录保留毫秒和半枚番茄', async () => {
  await openAllocation(taskIds, 9317);
  moveSlider('algorithms', 7);
  releaseSlider('algorithms');
  await nextTick();
  moveSlider('fundamentals', 19);
  releaseSlider('fundamentals');
  await nextTick();

  const expectedDurations = ['0 秒', '2 秒', '7 秒'];
  expect(durationReadout().textContent?.trim()).toBe('00:09');
  expect(
    Array.from(allocation()!.querySelectorAll('.allocation-values .muted'), (e) => e.textContent),
  ).toEqual(expectedDurations);
  await click('保存记录');
  expect(page!.get('.focus-metrics').text()).toContain('9 秒');
  expect(page!.get('.history-duration').text()).toBe('9 秒');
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
  expect(page!.findComponent(NSelect).exists()).toBe(false);
  expect(roundSummary()).toEqual({ title: project.title, items: selectedTitles });
  await advance(7000);
  await click('暂停');
  expect(roundSummary()).toEqual({ title: project.title, items: selectedTitles });
  await advance(200_000);
  await click('继续');
  await advance(3000);
  await click('结束并记录');
  expect(durationReadout().textContent?.trim()).toBe('00:10');
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([34, 33, 33]);
  expect(stored().records).toHaveLength(0);

  moveSlider('algorithms', 60);
  await nextTick();
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([60, 20, 20]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
  releaseSlider('algorithms');
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['algorithms']);
  await click('+10 秒');
  expect(durationReadout().textContent?.trim()).toBe('00:20');
  expect(allocation()?.querySelector('.allocation-values .muted')?.textContent).toBe('12 秒');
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
  expect(allocation()?.textContent).toContain('60%');
  expect(allocation()?.textContent).toContain('合计 100%');
  expect(slider('algorithms').disabled).toBe(true);
  expect(unlockButton('algorithms')?.getAttribute('aria-label')).toContain('刷算法题');

  const confirm = button('保存记录', allocation()!);
  confirm.click();
  confirm.click();
  await flushPromises();
  expect(stored().pending).toBeNull();
  expect(stored().records).toHaveLength(1);
  expect(stored().records[0]?.elapsedMs).toBe(20_000);
  expect(stored().records[0]?.allocations?.map(({ percent }) => percent)).toEqual([60, 20, 20]);
  expect(stored().records[0]).not.toHaveProperty('fixedTaskIds');
  expect(page!.get('.focus-metrics').text()).toContain('20 秒');
  expect(page!.get('.focus-metrics').text()).toContain('0.5 枚');
  expect(page!.get('.history-duration').text()).toBe('20 秒');
  expect(page!.findAll('.focus-history tbody tr')).toHaveLength(1);
});

it('倒计时自然结束按准确到点时间计算，提前结束不奖励，放弃需确认', async () => {
  seedGroup(taskIds.slice(0, 2));
  await open();
  await select(project.id);
  await click('番茄倒计时');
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
  expect(page!.get('.history-duration').text()).toBe('46 分钟');
  expect(stored().records[0]).toMatchObject({ status: 'ended-early', reward: null });
  expect(page!.get('.focus-metrics').text()).toContain('71 分钟');
  expect(page!.get('.focus-metrics').text()).toContain('1 枚');

  await click('开始专注');
  await advance(5000);
  await click('结束本轮');
  await click('稍后');
  await click('放弃本轮');
  await click('保留草稿');
  expect(stored().pending).not.toBeNull();
  await click('放弃本轮');
  await click('放弃本轮', document.querySelector('.n-dialog')!);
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
  moveSlider('algorithms', 75);
  releaseSlider('algorithms');
  await nextTick();
  await setDuration('seconds', '8');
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
  expect(stored().records).toHaveLength(1);
  expect(stored().records[0]?.elapsedMs).toBe(8000);
  expect(stored().records[0]?.allocations?.map(({ percent }) => percent)).toEqual([75, 25]);
});

it('松手固定 30%，键盘连续调整到 50% 后按 Enter 固定，剩余任务自动补足 20%', async () => {
  await openAllocation();
  moveSlider('interviews', 30);
  releaseSlider('interviews');
  await nextTick();
  expect(slider('interviews').disabled).toBe(true);
  expect(slider('fundamentals').max).toBe('70');
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['interviews']);

  const editable = slider('fundamentals');
  editable.focus();
  for (const value of [49, 50]) {
    editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    moveSlider('fundamentals', value);
    releaseSlider('fundamentals');
    await nextTick();
    expect(editable.disabled).toBe(false);
  }
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await nextTick();
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([20, 50, 30]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['interviews', 'fundamentals']);
  expect(document.activeElement).toBe(unlockButton('fundamentals'));
  expect(slider('algorithms').disabled).toBe(true);
  expect(allocation()?.textContent).toContain('自动补足');
  expect(button('均分剩余').disabled).toBe(true);

  unlockButton('interviews')!.click();
  await nextTick();
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([20, 50, 30]);
  expect(slider('interviews').max).toBe('50');
  expect(document.activeElement).toBe(slider('interviews'));
  await click('均分剩余');
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([25, 50, 25]);
});

it('触摸调整到 100% 并固定后其他滑块不可调，解锁后可把 0% 固定下来', async () => {
  await openAllocation();
  slider('algorithms').dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
  moveSlider('algorithms', 100);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
  releaseSlider('algorithms');
  await nextTick();
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([100, 0, 0]);
  expect(slider('fundamentals').disabled).toBe(true);
  expect(slider('interviews').disabled).toBe(true);

  unlockButton('algorithms')!.click();
  await nextTick();
  expect(slider('fundamentals').disabled).toBe(false);
  moveSlider('algorithms', 0);
  releaseSlider('algorithms');
  await nextTick();
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([0, 50, 50]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['algorithms']);
  expect(slider('fundamentals').disabled).toBe(false);
});

it('恢复未包含父任务和锁定字段的旧草稿，并在键盘焦点移开时固定', async () => {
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
  const editable = slider('algorithms');
  expect(editable.disabled).toBe(false);
  editable.focus();
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  moveSlider('algorithms', 0);
  releaseSlider('algorithms');
  await nextTick();
  expect(stored().allocationDraft?.fixedTaskIds).toEqual([]);
  button('稍后').focus();
  await nextTick();
  expect(stored().pending?.allocations?.map(({ percent }) => percent)).toEqual([0, 100]);
  expect(stored().allocationDraft?.fixedTaskIds).toEqual(['algorithms']);
  expect(slider('fundamentals').disabled).toBe(true);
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
  moveSlider('algorithms', 60);
  releaseSlider('algorithms');
  await click('补选子任务（1）');
  await pressReview('添加「整理面经」');
  expect(stored().pending?.allocations?.map((r) => r.percent)).toEqual([60, 40, 0]);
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
  await click('+10 秒');
  await click('补选子任务（2）');
  await pressReview('添加「复习八股」');
  await pressReview('添加「整理面经」');
  expect(stored().pending?.allocations?.map((r) => r.percent)).toEqual([100, 0, 0]);
  await click('保存记录');
  expect(stored().records).toHaveLength(0);
  await click('返回调整');
  moveSlider('interviews', 30);
  releaseSlider('interviews');
  await nextTick();
  expect(stored().pending?.allocations?.map((r) => r.percent)).toEqual([70, 0, 30]);
  await pressReview('撤销补选「整理面经」');
  expect(stored().pending?.allocations?.map((r) => r.percent)).toEqual([100, 0]);
  await pressReview('撤销补选「复习八股」');
  expect(stored().allocationDraft).toBeUndefined();
  expect(stored().pending?.task).toEqual(testTasks[0]);
  expect(durationReadout().textContent?.trim()).toBe('01:10');
  await click('保存记录');
  expect(stored().records[0].elapsedMs).toBe(70_000);
  expect(stored().records[0].allocations).toBeUndefined();
});

it('允许确认零比例补选，已有的 100% 锁定不会被自动解锁', async () => {
  await reviewWithOmissions('整理面经');
  moveSlider('algorithms', 100);
  releaseSlider('algorithms');
  await click('补选子任务（1）');
  await pressReview('添加「整理面经」');
  expect(allocation()?.textContent).toContain('请先解锁');
  expect(slider('interviews').disabled).toBe(true);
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
