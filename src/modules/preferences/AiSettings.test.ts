import { mount, flushPromises } from '@vue/test-utils';
import { NMessageProvider, NDialogProvider, NDropdown, NSwitch } from 'naive-ui';
import { h } from 'vue';
import { it, expect, vi, afterEach } from 'vitest';
import { request } from '@/shared/api/http';
import AiSettings from './AiSettings.vue';

vi.mock('@/shared/api/http', () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const base = '/mianjing/ai/configs';
const active = {
  id: '1',
  name: '百炼',
  model: 'model-01',
  baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  approved: true,
  enabled: true,
  last4: 'A7K2',
};
const backup = {
  ...active,
  id: '2',
  name: 'OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  model: 'model-02',
};
async function page(rows = [active, backup]) {
  api.mockImplementation(async (path) =>
    path === base ? rows : path.endsWith('/test') ? { ms: 32 } : null,
  );
  const wrapper = mount({
    render: () =>
      h(NDialogProvider, null, {
        default: () => h(NMessageProvider, null, { default: () => h(AiSettings) }),
      }),
  });
  await flushPromises();
  return wrapper;
}
afterEach(() => vi.clearAllMocks());
it('显示服务商与独立尾号，隐藏 URL 并只标记首个已启用模型', async () => {
  const wrapper = await page([
    { ...active, id: 'off', enabled: false, baseUrl: 'https://api.openai.com.example.org/v1' },
    active,
    backup,
  ]);
  expect(wrapper.findAll('.badge').map((el) => el.text())).toEqual(['已停用', '首选', '备用']);
  expect(wrapper.findAll('.provider').map((el) => el.classes()[1])).toEqual([
    'custom',
    'bailian',
    'openai',
  ]);
  expect(wrapper.get('.key-tail').text()).toContain('A7K2');
  expect(wrapper.text()).not.toContain('https://');
  expect(wrapper.text()).not.toContain('删除');
  expect(wrapper.get('.test').attributes('disabled')).toBeDefined();
  wrapper.unmount();
});
it('更多菜单与拖动使用相同排序接口，保留所有配置', async () => {
  const wrapper = await page();
  const menu = wrapper.findAllComponents(NDropdown)[1];
  expect(menu.props('options')).toContainEqual({ key: 'primary', label: '设为首选' });
  menu.vm.$emit('select', 'primary');
  await flushPromises();
  const order = { method: 'PUT', body: JSON.stringify({ ids: ['2', '1'] }) };
  expect(api).toHaveBeenCalledWith(base + '/order', order);
  api.mockClear();
  await wrapper.get('.grip').trigger('dragstart');
  await wrapper.findAll('.config')[1].trigger('drop');
  await flushPromises();
  expect(api).toHaveBeenCalledWith(base + '/order', order);
  wrapper.unmount();
});
it('测试只调用当前配置，开关不回传密钥', async () => {
  const wrapper = await page();
  api.mockClear();
  await wrapper.get('.test').trigger('click');
  await flushPromises();
  expect(api).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith(base + '/1/test', { method: 'POST' });
  wrapper.getComponent(NSwitch).vm.$emit('update:value', false);
  await flushPromises();
  const patch = api.mock.calls.find(([, options]) => options?.method === 'PATCH');
  expect(patch?.[0]).toBe(base + '/1');
  expect(JSON.parse(String(patch?.[1]?.body))).toEqual({
    name: active.name,
    baseUrl: active.baseUrl,
    model: active.model,
    approved: true,
    enabled: false,
  });
  wrapper.unmount();
});
