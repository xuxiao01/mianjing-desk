import { mount } from '@vue/test-utils';
import { NMessageProvider } from 'naive-ui';
import { h, ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { analysisJob } from './focusAnalysis';
import { readSources } from './focusMappings';
import FocusAttribution from './FocusAttribution.vue';
import { request } from '@/shared/api/http';
import type { useFocusTimer } from './useFocusTimer';

vi.mock('@/shared/api/http', () => ({ request: vi.fn() }));
vi.mock('@/modules/auth/session', () => ({ identity: { value: { user: { id: 1 } } } }));

function page(analysis?: Record<string, unknown>) {
  const reviewRecord = ref({
    id: 'round',
    elapsedMs: 10764340,
    allocations: ['a', 'b', 'c', 'd'].map((id) => ({ id, title: id, percent: 25 })),
  });
  const applyShares = vi.fn((values: number[]) => {
    reviewRecord.value.allocations.forEach((r, i) => {
      r.percent = values[i];
    });
  });
  const session = ref({ pending: analysis ? reviewRecord.value : null });
  const allocationDraft = ref({ open: true, fixedTaskIds: [] as string[] });
  const reviewOpen = ref(true);
  const timer = {
    reviewRecord,
    session,
    reviewRange: ref({ fromMs: 1000, toMs: 10765340 }),
    reviewOpen,
    allocationDraft,
    reviewLocked: ref(false),
    canAdjustShares: ref(true),
    fixedShares: ref(new Set<number>()),
    revision: () => 1,
    applyShares,
    replaceReview(pending: typeof reviewRecord.value, draft: { fixedTaskIds: string[] }) {
      reviewRecord.value = pending;
      session.value.pending = pending;
      allocationDraft.value = { open: true, ...draft };
    },
  } as unknown as ReturnType<typeof useFocusTimer>;
  const component = ref<InstanceType<typeof FocusAttribution>>();
  const wrapper = mount({
    render: () =>
      h(NMessageProvider, null, { default: () => h(FocusAttribution, { ref: component, timer }) }),
  });
  let draftVersion = '';
  let weights: number[] | undefined;
  vi.mocked(request).mockImplementation(async (path, options) => {
    if (path.endsWith('/focus-devices')) return [{ id: 'mac', attribution: true }];
    if (path.endsWith('/ai/configs')) return [{ enabled: true, approved: true }];
    if (options?.method === 'POST') {
      draftVersion = JSON.parse(String(options.body)).draftVersion;
      return { jobId: 'test' };
    }
    if (options?.method === 'DELETE') return null;
    if (analysis) return { status: 'done', result: { draftVersion, ...analysis } };
    if (!weights) return { status: 'model_timeout', result: null };
    const [a, b, c, d] = weights;
    return { status: 'done', result: { draftVersion, projects: [{ weights: { a, b, c, d } }] } };
  });
  return {
    wrapper,
    reviewOpen,
    timer,
    component,
    applyShares,
    analyze: () => component.value!.analyze(),
    succeed: (next: number[]) => {
      weights = next;
    },
  };
}

describe('AI 归因反馈', () => {
  it('超时保留原比例和错误，重试成功后回填并可撤销', async () => {
    const { wrapper, applyShares, analyze, succeed } = page();
    await analyze();
    expect(applyShares).not.toHaveBeenCalled();
    expect(wrapper.get('[role=alert]').text()).toContain('模型响应超时');
    expect(wrapper.text()).toContain('未调整比例');
    succeed([0, 10, 20, 70]);
    await wrapper.get('[role=alert] button').trigger('click');
    await vi.waitFor(() => expect(wrapper.text()).toContain('查看分析依据'));
    expect(wrapper.find('[role=alert]').exists()).toBe(false);
    expect(applyShares).toHaveBeenCalledWith([0, 10, 20, 70]);
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '撤销')!
      .trigger('click');
    expect(applyShares).toHaveBeenLastCalledWith([25, 25, 25, 25], []);
    wrapper.unmount();
  });
  it('分析成功但比例相同时明确提示', async () => {
    const { wrapper, analyze, succeed } = page();
    const metrics = vi.spyOn(console, 'info').mockImplementation(() => {});
    succeed([1, 1, 1, 1]);
    await analyze();
    expect(wrapper.text()).toContain('AI 建议与当前比例一致');
    expect(metrics).toHaveBeenCalledWith('focus-analysis', {
      job: 'test',
      status: 'done',
      totalMs: expect.any(Number),
    });
    metrics.mockRestore();
    wrapper.unmount();
  });
});

it('多个目录合并时说明来源，按任务展示估算与连续阅读，不自动套用', async () => {
  const segment = {
    thread: '12345678',
    task: 'b',
    ms: 60000,
    at: 1,
    end: 2,
    kind: 'discuss',
    count: 1,
  };
  const { wrapper, analyze, applyShares } = page({
    auto: false,
    ambiguous: true,
    unverified: true,
    used: ['test'],
    total: 600000,
    direct: 120000,
    inferred: 60000,
    shared: 420000,
    unmatched: 0,
    interactions: 3,
    segments: [
      { ...segment, label: '目录甲', instructions: 1 },
      { ...segment, label: '目录乙', recovered: 1 },
      { ...segment, task: 'a', label: '复习', kind: 'learn', studyMs: 40000 },
    ],
  });
  await analyze();
  expect(wrapper.text()).toContain('目录甲、目录乙 都计入了「b」');
  expect(wrapper.text()).toContain('已匹配 3 分钟 / 10 分钟');
  expect(wrapper.text()).toContain('b 67%');
  expect(applyShares).not.toHaveBeenCalled();
  await wrapper
    .findAll('button')
    .find((b) => b.text() === '查看分析依据')!
    .trigger('click');
  expect(wrapper.text()).toContain('含连续阅读推算 1 分钟');
  expect(wrapper.text()).toContain('同一会话补回 1 条');
  expect(wrapper.text()).toContain('1 次短指令或确认');
  wrapper.unmount();
});

it('按会话一次保存、只改同用途的片段，取消记忆后仅调整本段', async () => {
  const thread = 'a'.repeat(64),
    project = 'b'.repeat(64),
    receipt = 'c'.repeat(64);
  const segment = {
    thread,
    project,
    receipt,
    label: '工作目录',
    task: 'b',
    ms: 60000,
    at: 10,
    end: 20,
    kind: 'discuss',
    count: 1,
  };
  const { wrapper, analyze } = page({
    auto: false,
    used: ['test'],
    total: 180000,
    direct: 180000,
    inferred: 0,
    unmatched: 0,
    interactions: 3,
    segments: [segment, { ...segment, at: 30, end: 40 }, { ...segment, task: 'd' }],
  });
  await analyze();
  expect(readSources(1)).toEqual([
    { thread, projectRef: project, receipt, roundId: 'round', at: 30, label: '工作目录' },
  ]);
  expect(readSources(2)).toEqual([]);
  await wrapper
    .findAll('button')
    .find((b) => b.text() === '查看分析依据')!
    .trigger('click');
  const selects = wrapper.findAll<HTMLSelectElement>('select[aria-label="纠正本段任务"]');
  vi.mocked(request).mockClear();
  await selects[0].setValue('a');
  await vi.waitFor(() => expect(selects.map((s) => s.element.value)).toEqual(['a', 'a', 'd']));
  expect(request).toHaveBeenCalledWith('/mianjing/focus-project-links/threads/' + thread, {
    method: 'PUT',
    body: JSON.stringify({ taskId: 'a', roundId: 'round', receipt }),
  });
  await wrapper.get('input[type=checkbox]').setValue(false);
  await selects[0].setValue('c');
  expect(selects.map((s) => s.element.value)).toEqual(['c', 'a', 'd']);
  expect(request).toHaveBeenCalledTimes(1);
  wrapper.unmount();
  localStorage.clear();
});

it('部分完成不回填，只对失败片段发起补算', async () => {
  const { wrapper, analyze, applyShares } = page({});
  const original = vi.mocked(request).getMockImplementation()!;
  const analysis = {
    auto: true,
    segments: [{ thread: 'one', task: 'a', ms: 60000, kind: 'build', at: 1, end: 2, count: 1 }],
    total: 60000,
  };
  let run = 1;
  vi.mocked(request).mockImplementation(async (path, opts) => {
    if (path.endsWith('/test/retry')) {
      expect(JSON.parse(String(opts?.body)).run).toBe(1);
      run++;
      return { jobId: 'test' };
    }
    if (path.endsWith('/test'))
      return {
        jobId: 'test',
        roundId: 'round',
        run,
        status: run === 1 ? 'partial' : 'done',
        canRetry: run === 1,
        progress: { completed: 4, total: 5, selective: true, ranges: [] },
        result: analysis,
      };
    return original(path, opts);
  });
  await analyze();
  expect(wrapper.text()).toContain('部分分析完成');
  expect(wrapper.text()).toContain('应用当前建议');
  expect(applyShares).not.toHaveBeenCalled();
  await wrapper
    .findAll('button')
    .find((b) => b.text() === '仅重试失败部分')!
    .trigger('click');
  await vi.waitFor(() => expect(wrapper.text()).not.toContain('部分分析完成'));
  expect(run).toBe(2);
  expect(applyShares).not.toHaveBeenCalled();
  wrapper.unmount();
});
it('关闭弹窗不会删除正在分析的任务', async () => {
  const { wrapper, analyze } = page();
  let got = false;
  const original = vi.mocked(request).getMockImplementation()!;
  vi.mocked(request)
    .mockClear()
    .mockImplementation(async (path, opts) => {
      if (path.endsWith('/test') && !opts?.method) {
        got = true;
        return new Promise((resolve) =>
          opts?.signal?.addEventListener('abort', () => resolve({ status: 'processing' })),
        );
      }
      return original(path, opts);
    });
  const pending = analyze();
  await vi.waitFor(() => expect(got).toBe(true));
  wrapper.unmount();
  await pending;
  expect(vi.mocked(request).mock.calls.some(([, opts]) => opts?.method === 'DELETE')).toBe(false);
});

it('切回 AI 不重复请求，保留分析期间手调，应用按最新锁定项计算并可撤销', async () => {
  const { wrapper, timer, component } = page({
    auto: true,
    interactions: 9,
    segments: ['a', 'b', 'c', 'd'].map((task, i) => ({
      task,
      thread: task,
      kind: 'build',
      count: 1,
      ms: [4000, 3000, 2000, 1000][i],
    })),
  });
  vi.mocked(request).mockClear();
  const job = component.value!.enter();
  void component.value!.enter();
  timer.reviewRecord.value!.allocations!.forEach((r, i) => {
    r.percent = [40, 20, 20, 20][i];
  });
  await job;
  expect(wrapper.text()).toContain('已保留你的手动调整');
  expect(component.value!.summary).toContain('70%');
  await component.value!.enter();
  expect(vi.mocked(request).mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(1);
  timer.reviewRecord.value!.allocations!.forEach((r, i) => {
    r.percent = [55, 15, 15, 15][i];
  });
  timer.allocationDraft.value!.fixedTaskIds = ['a'];
  const shares = () => timer.reviewRecord.value!.allocations!.map((r) => r.percent);
  await wrapper
    .findAll('button')
    .find((b) => b.text() === '应用建议')!
    .trigger('click');
  expect(shares()).toEqual([55, 23, 15, 7]);
  await wrapper
    .findAll('button')
    .find((b) => b.text() === '撤销')!
    .trigger('click');
  expect(shares()).toEqual([55, 15, 15, 15]);
  expect(timer.allocationDraft.value?.fixedTaskIds).toEqual(['a']);
  expect(wrapper.text()).toContain('应用建议');
  wrapper.unmount();
});

it('重新打开弹窗恢复已有结果，调整时段后不展示旧建议', async () => {
  const { wrapper, component, timer, reviewOpen } = page({});
  const original = vi.mocked(request).getMockImplementation()!;
  vi.mocked(request)
    .mockClear()
    .mockImplementation(async (path, options) => {
      if (path.endsWith('/test'))
        return {
          jobId: 'test',
          run: 1,
          roundId: 'round',
          status: 'done',
          expiresAt: Date.now() + 60000,
          fromMs: 1000,
          toMs: 10765340,
          elapsedMs: 10764340,
          result: { segments: [{ task: 'a', kind: 'learn', ms: 60000 }], total: 60000 },
        };
      return original(path, options);
    });
  try {
    await component.value!.enter();
    reviewOpen.value = false;
    await wrapper.vm.$nextTick();
    reviewOpen.value = true;
    await vi.waitFor(() => expect(wrapper.text()).toContain('应用建议'));
    expect(vi.mocked(request).mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(1);
    timer.reviewRange.value!.fromMs += 60000;
    await vi.waitFor(() => expect(wrapper.text()).toContain('时段或任务已变化'));
    expect(wrapper.text()).not.toContain('应用建议');
  } finally {
    wrapper.unmount();
    analysisJob.value = null;
  }
});
