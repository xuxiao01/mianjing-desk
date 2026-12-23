import { describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { mount, flushPromises } from '@vue/test-utils';
import { NDropdown } from 'naive-ui';
import { router as appRouter } from './router';
import DeskLayout from '@/layouts/DeskLayout.vue';
import { canEdit, identity } from '@/modules/auth/session';

vi.mock('@/modules/auth/session', async () => {
  const { ref } = await import('vue');
  return { canEdit: ref(true), identity: ref(null) };
});

function makeRouter(base = '/') {
  return createRouter({
    history: createMemoryHistory(base),
    routes: appRouter.options.routes.map((record) =>
      'redirect' in record && record.redirect
        ? record
        : { path: record.path, meta: record.meta, component: { render: () => null } },
    ),
  });
}
describe('精简导航与旧链接兼容', () => {
  it('子路径导航和品牌图标不会跳出应用前缀', async () => {
    vi.stubEnv('BASE_URL', '/mianjing/');
    const router = makeRouter('/mianjing/');
    await router.push('/questions');
    const wrapper = mount(DeskLayout, {
      global: { plugins: [router], stubs: { RouterView: true } },
    });
    try {
      expect(wrapper.get('.brand').text()).toBe('X²');
      expect(wrapper.get('.mobile-brand').text()).toBe('X²');
      for (const selector of ['.brand img', '.mobile-topbar img']) {
        expect(wrapper.get(selector).attributes('src')).toMatch(
          /^\/mianjing\/brand\/x2-penguins-256\.png\?v=[a-f0-9]+$/,
        );
      }
      expect(wrapper.findAll('nav a').map((link) => link.attributes('href'))).toEqual([
        '/mianjing/questions',
        '/mianjing/notebooks',
        '/mianjing/time-records',
        '/mianjing/memos',
        '/mianjing/settings',
        '/mianjing/preferences',
      ]);
      await wrapper.get('nav a[href="/mianjing/time-records"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.path).toBe('/time-records');
    } finally {
      wrapper.unmount();
      vi.unstubAllEnvs();
    }
  });
  it.each(['/experiences?questionId=q-1', '/reviews#history'])(
    '旧地址 %s 返回干净题库地址',
    async (path) => {
      const router = makeRouter();
      await router.push(path);
      expect(router.currentRoute.value.fullPath).toBe('/questions');
      expect(router.currentRoute.value.matched.at(-1)?.meta.title).toBe('我的题库');
    },
  );
  it('JS 练习台直达解析为独立页面并保留子路径前缀', async () => {
    const router = makeRouter('/mianjing/');
    const path = '/notebooks/book-1/playground';
    await router.push(path);
    expect(router.currentRoute.value.params.id).toBe('book-1');
    expect(router.currentRoute.value.meta).toEqual({
      title: 'JavaScript 练习台',
      standalone: true,
    });
    expect(router.resolve(path).href).toBe('/mianjing' + path);
  });
  it.each([
    ['/time-records/stats', '数据统计'],
    ['/time-records/tasks', '任务清单'],
  ])('%s 直达时保留子路径并选中时间记录导航', async (path, title) => {
    const router = makeRouter('/mianjing/');
    await router.push(path);
    const wrapper = mount(DeskLayout, {
      global: { plugins: [router], stubs: { RouterView: true } },
    });
    try {
      expect(router.currentRoute.value.meta).toEqual({ title, localTimeRecords: true });
      expect(router.resolve(path).href).toBe('/mianjing' + path);
      expect(wrapper.get('nav a[href="/mianjing/time-records"]').classes()).toContain('active');
    } finally {
      wrapper.unmount();
    }
  });
  it('桌面默认图标栏，展开偏好跨路由和重新挂载保留', async () => {
    const router = makeRouter();
    await router.push('/time-records/stats');
    const render = () =>
      mount(DeskLayout, { global: { plugins: [router], stubs: { RouterView: true } } });
    const key = 'x2.sidebar.collapsed';
    localStorage.removeItem(key);
    let wrapper = render();
    try {
      expect(wrapper.classes()).toContain('is-compact');
      expect(wrapper.get('nav a[aria-current="page"]').attributes('aria-label')).toBe('时间记录');
      expect(wrapper.findAll('nav .sidebar-icon.is-active')).toHaveLength(1);
      await wrapper.get('[aria-label="展开侧栏"]').trigger('click');
      expect(localStorage.getItem(key)).toBe('false');
      await router.push('/notebooks/book-2');
      expect(wrapper.get('nav a.active').attributes('aria-label')).toBe('算法做题本');
      expect(wrapper.classes()).not.toContain('is-compact');
      wrapper.unmount();
      wrapper = render();
      expect(wrapper.get('.sidebar-toggle').attributes('aria-expanded')).toBe('true');
      await wrapper.get('[aria-label="收起侧栏"]').trigger('click');
      expect(localStorage.getItem(key)).toBe('true');
      expect(wrapper.classes()).toContain('is-compact');
    } finally {
      wrapper.unmount();
      localStorage.removeItem(key);
    }
  });

  it('桌面账号菜单仅保留退出，侧栏收起和展开时均向右打开', async () => {
    const router = makeRouter();
    await router.push('/time-records');
    identity.value = { role: 'guest', user: null, canEdit: false, isAdmin: false };
    const key = 'x2.sidebar.collapsed';
    localStorage.setItem(key, 'true');
    const wrapper = mount(DeskLayout, {
      global: { plugins: [router], stubs: { RouterView: true } },
    });
    try {
      const account = wrapper.get('[aria-label="当前账号，游客 · 本地记录"]');
      const menu = wrapper.getComponent(NDropdown);
      expect(menu.props('placement')).toBe('right');
      await wrapper.get('[aria-label="展开侧栏"]').trigger('click');
      expect(menu.props('placement')).toBe('right');
      await account.trigger('click');
      await flushPromises();
      expect(account.attributes('aria-expanded')).toBe('true');
      expect(document.querySelector('[role="menu"]')?.textContent?.trim()).toBe('退出登录');
      await account.trigger('keydown', { key: 'Escape' });
      expect(account.attributes('aria-expanded')).toBe('false');
      expect(router.currentRoute.value.path).toBe('/time-records');
    } finally {
      wrapper.unmount();
      identity.value = null;
      localStorage.removeItem(key);
    }
  });

  it('浏览器禁用存储时仍能切换侧栏', async () => {
    const router = makeRouter();
    await router.push('/questions');
    const denied = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied);
    const wrapper = mount(DeskLayout, {
      global: { plugins: [router], stubs: { RouterView: true } },
    });
    try {
      await wrapper.get('[aria-label="展开侧栏"]').trigger('click');
      expect(wrapper.classes()).not.toContain('is-compact');
      expect(write).toHaveBeenCalledWith('x2.sidebar.collapsed', 'false');
    } finally {
      read.mockRestore();
      write.mockRestore();
      wrapper.unmount();
    }
  });

  it('移动端抽屉始终显示文字，不会覆盖桌面偏好', async () => {
    const router = makeRouter();
    await router.push('/questions');
    const media = new EventTarget();
    vi.stubGlobal('matchMedia', () => Object.assign(media, { matches: true }));
    const key = 'x2.sidebar.collapsed';
    localStorage.setItem(key, 'true');
    const wrapper = mount(DeskLayout, {
      global: { plugins: [router], stubs: { RouterView: true } },
    });
    try {
      expect(wrapper.classes()).not.toContain('is-compact');
      expect(wrapper.find('.sidebar-toggle').exists()).toBe(false);
      await wrapper.get('[aria-label="打开导航"]').trigger('click');
      expect(wrapper.get('aside').classes()).toContain('is-open');
      await wrapper.get('aside').trigger('keydown', { key: 'Escape' });
      expect(wrapper.get('aside').classes()).not.toContain('is-open');
      await wrapper.get('[aria-label="打开导航"]').trigger('click');
      media.dispatchEvent(Object.assign(new Event('change'), { matches: false }));
      await flushPromises();
      expect(wrapper.get('aside').classes()).not.toContain('is-open');
      expect(wrapper.classes()).toContain('is-compact');
      expect(localStorage.getItem(key)).toBe('true');
    } finally {
      wrapper.unmount();
      localStorage.removeItem(key);
      vi.unstubAllGlobals();
    }
  });

  it('导航增加本地做题本，窄屏菜单仍可打开并在切换后关闭', async () => {
    const router = makeRouter();
    await router.push('/questions');
    const wrapper = mount(DeskLayout, {
      global: { plugins: [router], stubs: { RouterView: true } },
    });
    expect(wrapper.findAll('nav a').map((link) => link.text())).toEqual([
      '我的题库',
      '算法做题本',
      '时间记录',
      '备忘录',
      '数据管理',
      '设置',
    ]);
    expect(wrapper.text()).not.toMatch(/面经记录|今日复习/);
    await wrapper.find('[aria-label="打开导航"]').trigger('click');
    expect(wrapper.find('aside').classes()).toContain('is-open');
    await wrapper.get('nav a[href="/preferences"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/preferences');
    expect(wrapper.get('nav a[href="/preferences"]').classes()).toContain('active');
    expect(wrapper.find('aside').classes()).not.toContain('is-open');
    wrapper.unmount();
  });
  it('游客可使用设置，数据管理仍仅向管理员展示', async () => {
    const access = vi.spyOn(canEdit, 'value', 'get').mockReturnValue(false);
    try {
      const router = makeRouter();
      await router.push('/preferences');
      const wrapper = mount(DeskLayout, {
        global: { plugins: [router], stubs: { RouterView: true } },
      });
      expect(wrapper.find('nav a[href="/settings"]').exists()).toBe(false);
      await wrapper.get('nav a[href="/memos"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.meta).toEqual({ title: '备忘录', localMemos: true });
      expect(wrapper.get('nav a[href="/memos"]').classes()).toContain('active');
      await router.push('/preferences');
      expect(wrapper.get('nav a[href="/preferences"]').classes()).toContain('active');
      expect(router.currentRoute.value.meta.admin).toBeUndefined();
      wrapper.unmount();
    } finally {
      access.mockRestore();
    }
  });
});
