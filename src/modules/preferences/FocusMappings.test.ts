import { flushPromises, mount } from '@vue/test-utils';
import { h, ref } from 'vue';
import { it, expect, vi } from 'vitest';
import { NSelect, NMessageProvider } from 'naive-ui';
import FocusMappings from './FocusMappings.vue';
import { request } from '@/shared/api/http';
vi.mock('@/shared/api/http', () => ({ request: vi.fn() }));
vi.mock('@/modules/time-records/focusTasks', () => ({
  useFocusTasks: () => ({
    tasks: ref([
      { id: 'root', title: '工作', completedAt: null },
      { id: 'dev', parentId: 'root', title: '开发', completedAt: null },
      { id: 'cv', title: '简历', completedAt: null },
      { id: 'old', title: '旧项目', completedAt: 10 },
    ]),
  }),
}));
it('展示本人的可用任务，区分项目默认与会话例外，清除后回退', async () => {
  const projectRef = '1'.repeat(64),
    thread = '2'.repeat(64);
  vi.mocked(request)
    .mockResolvedValueOnce({
      projects: [{ projectRef, taskId: 'dev' }],
      threads: [],
      sources: [{ projectRef, thread, label: '项目甲', at: 123 }],
    })
    .mockResolvedValue(null);
  const page = mount({
    render: () => h(NMessageProvider, null, { default: () => h(FocusMappings, { owner: 3 }) }),
  });
  await flushPromises();
  const select = () => page.getComponent(NSelect);
  expect(select().props('value')).toBe('dev');
  expect(select().props('options')).toEqual([
    { value: 'dev', label: '工作 / 开发' },
    { value: 'cv', label: '简历' },
  ]);
  await page.get('button[aria-pressed="false"]').trigger('click');
  expect(select().props('placeholder')).toBe('沿用 工作 / 开发');
  select().vm.$emit('update:value', 'cv');
  await flushPromises();
  const path = '/mianjing/focus-project-links/threads/' + thread;
  expect(request).toHaveBeenLastCalledWith(path, {
    method: 'PUT',
    body: JSON.stringify({ taskId: 'cv' }),
  });
  expect(select().props('value')).toBe('cv');
  select().vm.$emit('update:value', null);
  await flushPromises();
  expect(request).toHaveBeenLastCalledWith(path, { method: 'DELETE' });
  expect(select().props('placeholder')).toBe('沿用 工作 / 开发');
  page.unmount();
});
