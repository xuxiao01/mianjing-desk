import { mount, flushPromises } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider } from 'naive-ui';
import { h } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { request } from '@/shared/api/http';
import type { FocusDevice } from '@/modules/time-records/focusAccount';
import MacWorkspace from './MacWorkspace.vue';

vi.mock('@/shared/api/http', () => ({ request: vi.fn() }));

function page(state?: NonNullable<FocusDevice['workspace']>['state']) {
  const device: FocusDevice = {
    id: 'mac-test',
    attribution: true,
    createdAt: 1,
    expiresAt: 2000000000000,
    workspace: state && {
      state,
      threads: 2,
      messages: 9,
      roots: 1,
      projects: 3,
      bytes: 28672,
      since: 1800000000000,
      updated: 1800000000100,
    },
  };
  return mount({
    render: () =>
      h(NMessageProvider, null, {
        default: () => h(NDialogProvider, null, { default: () => h(MacWorkspace, { device }) }),
      }),
  });
}

describe('本机工作空间', () => {
  it('旧客户端或离线时不发送索引命令', () => {
    const wrapper = page();
    expect(wrapper.text()).toContain('等待连接');
    expect(wrapper.text()).not.toContain('初始化工作空间');
    wrapper.unmount();
  });
  it.each([
    ['off', '初始化工作空间', 'initialize'],
    ['ready', '暂停索引', 'pause'],
    ['paused', '恢复索引', 'resume'],
  ] as const)('%s 只向指定设备提交操作', async (state, title, action) => {
    vi.mocked(request).mockResolvedValue(null);
    const wrapper = page(state);
    if (state === 'ready') expect(wrapper.text()).toContain('28 KB');
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes(title))!
      .trigger('click');
    await flushPromises();
    expect(request).toHaveBeenLastCalledWith('/mianjing/focus-devices/mac-test/workspace', {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    expect(wrapper.getComponent(MacWorkspace).emitted('changed')).toHaveLength(1);
    wrapper.unmount();
  });
});
