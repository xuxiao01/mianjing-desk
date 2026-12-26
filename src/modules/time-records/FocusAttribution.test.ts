import { mount } from '@vue/test-utils';
import { NMessageProvider } from 'naive-ui';
import { h, ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import FocusAttribution from './FocusAttribution.vue';
import { request } from '@/shared/api/http';
import type { useFocusTimer } from './useFocusTimer';

vi.mock('@/shared/api/http', () => ({ request: vi.fn() }));
vi.mock('@/modules/auth/session', () => ({ identity: { value: { user: { id: 1 } } } }));

function page() {
  const reviewRecord = ref({
    id: 'round',
    elapsedMs: 10764340,
    allocations: ['a', 'b', 'c', 'd'].map((id) => ({ id, percent: 25 })),
  });
  const applyShares = vi.fn((values: number[]) => {
    reviewRecord.value.allocations.forEach((r, i) => {
      r.percent = values[i];
    });
  });
  const timer = {
    reviewRecord,
    reviewRange: ref({ fromMs: 1000, toMs: 10765340 }),
    reviewOpen: ref(true),
    allocationDraft: ref({ fixedTaskIds: [] }),
    reviewLocked: ref(false),
    canAdjustShares: ref(true),
    fixedShares: ref(new Set<number>()),
    revision: () => 1,
    applyShares,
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
    if (!weights) return { status: 'model_timeout', result: null };
    const [a, b, c, d] = weights;
    return { status: 'done', result: { draftVersion, projects: [{ weights: { a, b, c, d } }] } };
  });
  return {
    wrapper,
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
    succeed([1, 1, 1, 1]);
    await analyze();
    expect(wrapper.text()).toContain('AI 建议与当前比例一致');
    wrapper.unmount();
  });
});
