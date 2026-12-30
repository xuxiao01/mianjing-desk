import { flushPromises, mount } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider } from 'naive-ui';
import { h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '@/app/query-client';
import { request } from '@/shared/api/http';
import PreferencesPage from './PreferencesPage.vue';

vi.mock('@/shared/api/http', () => ({ request: vi.fn(async () => []) }));
vi.mock('@/modules/auth/session', async () => {
  const { ref } = await import('vue');
  return { canEdit: ref(true), identity: ref({ user: { id: 123 } }) };
});

function mockPlatform(platform: string, maxTouchPoints = 0) {
  vi.stubGlobal('navigator', { platform, maxTouchPoints, userAgent: navigator.userAgent });
}

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function page() {
  return mount({
    render: () =>
      h(NMessageProvider, null, {
        default: () => h(NDialogProvider, null, { default: () => h(PreferencesPage) }),
      }),
  });
}

describe('Mac 菜单栏设置', () => {
  it('在 Mac 提供两条明确的本机操作', () => {
    mockPlatform('MacIntel');
    const wrapper = page();
    expect(wrapper.get('a[href="mianjing-launcher://show"]').text()).toBe('显示图标');
    expect(wrapper.get('a[href="mianjing-launcher://hide"]').text()).toBe('隐藏图标');
    expect(wrapper.text()).toContain('首次使用请先打开新版');
    wrapper.unmount();
  });

  it.each([
    ['Win32', 0],
    ['MacIntel', 5],
  ])('其他设备仅显示使用提示 (%s, %i)', (name, touches) => {
    mockPlatform(name, touches);
    const wrapper = page();
    expect(wrapper.text()).toContain('请在 Mac 上使用');
    expect(wrapper.findAll('a')).toHaveLength(0);
    wrapper.unmount();
  });
});

it('旧设备带有归因授权时，设置只加载模型与计时设备，不启动索引或映射查询', async () => {
  const api = vi.mocked(request);
  api.mockImplementation(async (path) =>
    path === '/mianjing/focus-devices'
      ? [
          {
            id: 'device-id',
            attribution: true,
            expiresAt: 1900000000000,
            workspace: { state: 'ready' },
          },
        ]
      : [],
  );
  const wrapper = page();
  try {
    await flushPromises();
    await vi.waitFor(() => expect(wrapper.text()).toContain('Mac · device'));
    expect(wrapper.text()).toContain('撤销授权');
    expect(wrapper.text()).toContain('AI 模型管理');
    expect(wrapper.text()).toContain('Mac 菜单栏图标');
    expect(wrapper.text()).not.toMatch(/归因|工作空间|索引|映射|Codex/);
    expect(api.mock.calls.map(([path]) => path).sort()).toEqual([
      '/mianjing/ai/configs',
      '/mianjing/focus-devices',
    ]);
  } finally {
    wrapper.unmount();
  }
});
