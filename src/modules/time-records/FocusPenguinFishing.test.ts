import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FocusPenguinFishing from './FocusPenguinFishing.vue';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it.each(['idle', 'running'] as const)(
  '钓鱼只播放一次，连点不会延长动画或移动浮冰 (%s)',
  async (state) => {
    const view = mount(FocusPenguinFishing, { props: { state } });
    const button = view.get('button');
    const child = view.get('.child-slot').element;
    expect(button.attributes('disabled')).toBeUndefined();
    await button.trigger('click');
    expect(view.classes()).toContain('catching');
    await vi.advanceTimersByTimeAsync(1250);
    await button.trigger('click');
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(750);
    expect(view.classes()).not.toContain('catching');
    expect(view.get('.child-slot').element).toBe(child);
    await button.trigger('click');
    expect(view.classes()).toContain('catching');
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  },
);

it.each(['paused', 'finished'] as const)(
  '切换到 %s 时立即收竿，恢复后可以重新钓鱼',
  async (state) => {
    const view = mount(FocusPenguinFishing, { props: { state: 'running' } });
    const button = view.get('button');
    await button.trigger('click');
    await view.setProps({ state });
    expect(view.attributes('data-state')).toBe(state);
    expect(button.attributes('disabled')).toBeDefined();
    expect(view.classes()).not.toContain('catching');
    expect(vi.getTimerCount()).toBe(0);
    await view.setProps({ state: 'running' });
    expect(view.classes()).not.toContain('catching');
    await button.trigger('click');
    expect(view.classes()).toContain('catching');
    view.unmount();
  },
);

it('企鹅滚出视口后暂停，回到视口后恢复并释放观察器', async () => {
  let notify!: (entries: { isIntersecting: boolean }[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: typeof notify) {
        notify = cb;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  try {
    const view = mount(FocusPenguinFishing, { props: { state: 'running' } });
    notify([{ isIntersecting: false }]);
    await view.vm.$nextTick();
    expect(view.classes()).toContain('suspended');
    notify([{ isIntersecting: true }]);
    await view.vm.$nextTick();
    expect(view.classes()).not.toContain('suspended');
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
