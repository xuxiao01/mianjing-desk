import { mount } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider } from 'naive-ui';
import { h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PreferencesPage from './PreferencesPage.vue';

function mockPlatform(platform: string, maxTouchPoints = 0) {
  vi.stubGlobal('navigator', { platform, maxTouchPoints, userAgent: navigator.userAgent });
}

afterEach(() => vi.unstubAllGlobals());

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
