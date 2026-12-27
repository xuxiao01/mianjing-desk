import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import SettingsPage from '@/modules/cloud/SettingsPage.vue';
import { NDialogProvider, NMessageProvider } from 'naive-ui';
import DeskLayout from '@/layouts/DeskLayout.vue';
import { identity } from '@/modules/auth/session';
import { queryClient } from '@/app/query-client';
import { personalApi, type NotebookDetail, type PersonalProblemType } from '@/modules/personal/api';
import NotebooksPage from './NotebooksPage.vue';
import { createNotebookRepository, NOTEBOOK_STORAGE_KEY } from './repository';
import { NOTEBOOK_COVERS, type NotebookCover } from './notebookCovers';

vi.mock('@/modules/auth/session', async () => {
  const { ref, computed } = await import('vue');
  const identity = ref({ role: 'guest', user: null, isAdmin: false, canEdit: false });
  return {
    identity,
    canEdit: computed(() => identity.value?.canEdit === true),
    clearSession: vi.fn(),
  };
});
vi.mock('@/modules/cloud/api', () => ({
  cloud: {
    list: async () => ({ items: [], total: 0, page: 1, pageSize: 10, usedCompanyIds: [] }),
    catalog: async () => ({ items: [] }),
  },
}));
let wrapper: VueWrapper, router: Router;
const settle = async () => {
  await flushPromises();
  await nextTick();
};
const repo = createNotebookRepository();
const admin = {
  role: 'admin',
  user: { id: 2, email: 'test@example.test', username: '管理员' },
  isAdmin: true,
  canEdit: true,
} as const;
const originalScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
const buttons = () => [
  ...[...document.querySelectorAll('.n-dialog')]
    .reverse()
    .flatMap((dialog) => [...dialog.querySelectorAll<HTMLButtonElement>('button')]),
  ...document.querySelectorAll<HTMLButtonElement>('button'),
];
async function click(name: string) {
  const button = buttons().find(
    (el) => el.getAttribute('aria-label') === name || el.textContent?.trim() === name,
  );
  expect(button, name).toBeTruthy();
  button!.click();
  await settle();
}
async function fillInput(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}
const typeName = (value: string) => fillInput('input[aria-label="做题本名称"]', value);
const problemTypeName = (value: string) => fillInput('input[aria-label="题目类型名称"]', value);
const coverOption = (cover: NotebookCover) =>
  document.querySelector<HTMLInputElement>(`input[name="notebook-cover"][value="${cover}"]`)!;
async function chooseCover(cover: NotebookCover) {
  coverOption(cover).click();
  await settle();
}
async function create(name: string) {
  await click('新建做题本');
  await typeName(name);
  await click('创建');
}
async function boot(path = '/notebooks', base = '/') {
  router = createRouter({
    history: createMemoryHistory(base),
    routes: [
      { path: '/notebooks/:id?', component: NotebooksPage, meta: { localNotebooks: true } },
      {
        path: '/notebooks/:id/playground',
        name: 'notebook-playground',
        component: { render: () => null },
      },
      { path: '/questions', component: { render: () => h('p', '云端题库') } },
      { path: '/settings', component: SettingsPage, meta: { admin: true } },
      { path: '/preferences', component: { render: () => null } },
      { path: '/time-records', component: { render: () => null } },
      { path: '/memos', component: { render: () => null } },
      { path: '/login', component: { render: () => null }, meta: { public: true } },
    ],
  });
  await router.push(path);
  wrapper = mount(NDialogProvider, {
    attachTo: document.body,
    slots: { default: () => h(NMessageProvider, null, { default: () => h(DeskLayout) }) },
    global: {
      plugins: [
        router,
        [
          VueQueryPlugin,
          { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        ],
      ],
      stubs: { transition: false, 'transition-group': false },
    },
  });
  await settle();
}
beforeEach(() => {
  queryClient.clear();
  localStorage.removeItem(NOTEBOOK_STORAGE_KEY);
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  wrapper?.unmount();
  queryClient.clear();
  localStorage.removeItem(NOTEBOOK_STORAGE_KEY);
  if (originalScrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', originalScrollTo);
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('本地算法做题本界面', () => {
  it('空状态没有示例，游客可新建，本地身份说明不改变云端只读权限', async () => {
    await boot();
    expect(wrapper.text()).toContain('暂无做题本');
    expect(wrapper.get('.session-role').text()).toBe('游客');
    expect(wrapper.get('.session-context').text()).toBe('本地题本');
    expect(wrapper.findAll('nav a').map((a) => a.text())).toEqual([
      '我的题库',
      '算法做题本',
      '时间记录',
      '备忘录',
      '设置',
    ]);
    expect(localStorage.getItem(NOTEBOOK_STORAGE_KEY)).toBeNull();
    await create('  面试算法  ');
    expect(repo.read().items[0]?.name).toBe('面试算法');
    expect(router.currentRoute.value.path).toBe('/notebooks');
    expect(wrapper.findAll('.notebook-card')).toHaveLength(1);
    await router.push('/questions');
    await settle();
    expect(wrapper.get('.session-role').text()).toBe('游客');
    expect(wrapper.get('.session-context').text()).toBe('只读');
  });
  it('管理员只维护云端题本，改名保留地址和顺序，游客继续看原来的本地题本', async () => {
    repo.create('浏览器旧题本');
    const before = localStorage.getItem(NOTEBOOK_STORAGE_KEY);
    const first: NotebookDetail = {
      id: crypto.randomUUID(),
      name: '第一本',
      cover: 'saturn',
      createdAt: '2026-12-05T00:00:00Z',
      problemCount: 0,
      problems: [],
    };
    const second = {
      ...first,
      id: crypto.randomUUID(),
      name: '第二本',
      createdAt: '2026-12-06T00:00:00Z',
    };
    vi.spyOn(personalApi, 'notebook').mockImplementation(async () => ({ ...first }));
    vi.spyOn(personalApi, 'notebooks').mockImplementation(async () => [second, first]);
    vi.spyOn(personalApi, 'types').mockResolvedValue([]);
    const update = vi
      .spyOn(personalApi, 'updateNotebook')
      .mockImplementation(async (id, name, cover) => {
        Object.assign(first, { id, name, cover });
        return { ...first };
      });
    identity.value = admin;
    await boot('/notebooks/' + first.id);
    expect(wrapper.get('.session-role').text()).toBe('管理员');
    await vi.waitFor(() => expect(wrapper.find('h1').text()).toBe('第一本'));
    await click('第一本的更多操作');
    await click('编辑');
    await typeName('新的名字');
    await click('保存');
    await vi.waitFor(() => expect(wrapper.find('h1').text()).toBe('新的名字'));
    expect(update).toHaveBeenCalledWith(first.id, '新的名字', 'saturn');
    expect(router.currentRoute.value.params.id).toBe(first.id);
    await router.push('/notebooks');
    await vi.waitFor(() =>
      expect(wrapper.findAll('.notebook-card-name').map((el) => el.text())).toEqual([
        '第二本',
        '新的名字',
      ]),
    );
    expect(localStorage.getItem(NOTEBOOK_STORAGE_KEY)).toBe(before);
    identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
    await settle();
    expect(wrapper.findAll('.notebook-card-name').map((el) => el.text())).toEqual(['浏览器旧题本']);
  });
  it('新建和编辑可从四张星球封面选择，取消或失败保留原封面，保存后刷新恢复', async () => {
    await boot();
    await click('新建做题本');
    expect(document.querySelectorAll('input[name="notebook-cover"]')).toHaveLength(4);
    expect(coverOption('saturn').checked).toBe(true);
    await chooseCover('mars');
    await typeName('星球题本');
    await click('创建');

    const book = repo.read().items[0]!;
    const cardCover = () => wrapper.get('.notebook-card-cover').attributes('src');
    expect(book.cover).toBe('mars');
    expect(cardCover()).toBe(NOTEBOOK_COVERS.mars.src);
    await click('星球题本的更多操作');
    await click('编辑');
    expect(document.querySelector('[role="dialog"][aria-label="编辑做题本"]')).not.toBeNull();
    expect(coverOption('mars').checked).toBe(true);
    await chooseCover('nebula');
    await click('取消');
    expect(cardCover()).toBe(NOTEBOOK_COVERS.mars.src);

    await click('星球题本的更多操作');
    await click('编辑');
    expect(coverOption('mars').checked).toBe(true);
    await chooseCover('neptune');
    const failed = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('quota');
    });
    await click('保存');
    expect(document.body.textContent).toContain('无法保存到本地');
    expect(coverOption('neptune').checked).toBe(true);
    expect(cardCover()).toBe(NOTEBOOK_COVERS.mars.src);
    failed.mockRestore();
    await click('保存');
    expect(repo.read().items[0]).toMatchObject({ id: book.id, name: book.name, cover: 'neptune' });
    expect(cardCover()).toBe(NOTEBOOK_COVERS.neptune.src);

    wrapper.unmount();
    await boot();
    expect(cardCover()).toBe(NOTEBOOK_COVERS.neptune.src);
  });
  it('书架分层显示中文副标题，打开和编辑仍使用完整名称', async () => {
    const name = 'CodeTop高频算法题-基础题';
    repo.create(name, 'saturn');
    await boot();
    const link = wrapper.get('.notebook-card-link');
    expect(link.get('.notebook-card-name').text()).toBe('CodeTop高频算法题');
    expect(link.get('.book-subtitle').text()).toBe('基础题');
    expect(link.attributes('aria-label')).toBe('打开做题本：' + name);
    expect(link.attributes('title')).toBe(name);
    await click(name + '的更多操作');
    await click('编辑');
    expect(document.querySelector<HTMLInputElement>('input[aria-label="做题本名称"]')?.value).toBe(
      name,
    );
    await typeName('Front-end');
    await click('保存');
    expect(link.get('.notebook-card-name').text()).toBe('Front-end');
    expect(link.find('.book-subtitle').exists()).toBe(false);
  });
  it('同名题本可分别打开；子路径链接不丢前缀，刷新后恢复原题本', async () => {
    const first = repo.create('算法').notebook;
    const second = repo.create('算法').notebook;
    await boot('/notebooks', '/mianjing/');
    expect(wrapper.findAll('.notebook-card-link').map((a) => a.attributes('href'))).toEqual([
      '/mianjing/notebooks/' + second.id,
      '/mianjing/notebooks/' + first.id,
    ]);
    await wrapper.findAll('.notebook-card-link')[1]!.trigger('click');
    await settle();
    expect(router.currentRoute.value.params.id).toBe(first.id);
    expect(wrapper.text()).toContain('暂无题目');
    wrapper.unmount();
    await boot('/notebooks/' + first.id, '/mianjing/');
    expect(wrapper.find('h1').text()).toBe('算法');
    expect(wrapper.text()).toContain('暂无题目');
    const playground = wrapper.get<HTMLAnchorElement>('.notebook-detail-actions a');
    expect(playground.text()).toBe('JS 练习台');
    expect(playground.attributes()).toMatchObject({
      href: '/mianjing/notebooks/' + first.id + '/playground',
      target: '_blank',
      rel: 'noopener',
    });
    expect(repo.read().items).toHaveLength(2);
  });
  it('更多操作不进入题本，删除取消不写入；确认后只删除目标，最后一项回到空状态', async () => {
    const first = repo.create('第一本').notebook;
    const second = repo.create('第二本').notebook;
    await boot();
    await click('第一本的更多操作');
    await click('删除');
    expect(router.currentRoute.value.path).toBe('/notebooks');
    expect(document.body.textContent).toContain('删除“第一本”后无法恢复');
    const before = localStorage.getItem(NOTEBOOK_STORAGE_KEY);
    await click('取消');
    expect(localStorage.getItem(NOTEBOOK_STORAGE_KEY)).toBe(before);
    await settle();
    // The confirmation transition completes before another delete can start.
    await vi.waitFor(
      () => expect(document.querySelector('.notebook-menu-trigger:disabled')).toBeNull(),
      { timeout: 1500 },
    );
    await settle();
    await router.push('/notebooks/' + first.id);
    await settle();
    await click('第一本的更多操作');
    await click('删除');
    await click('删除');
    expect(router.currentRoute.value.path).toBe('/notebooks');
    expect(repo.read().items.map((item) => item.id)).toEqual([second.id]);
    await vi.waitFor(
      () => expect(document.querySelector('.notebook-menu-trigger:disabled')).toBeNull(),
      { timeout: 1500 },
    );
    await settle();
    await click('第二本的更多操作');
    await click('删除');
    await click('删除');
    expect(repo.read().items).toEqual([]);
    expect(wrapper.text()).toContain('暂无做题本');
  });
  it('空白名称校验、取消和Esc不保存草稿，超长名称受限，HTML名称安全显示', async () => {
    await boot();
    await click('新建做题本');
    await typeName('   ');
    await click('创建');
    expect(document.body.textContent).toContain('请填写做题本名称');
    expect(repo.read().items).toEqual([]);
    expect(document.querySelector('input')?.getAttribute('maxlength')).toBe('100');
    await typeName('未保存');
    document
      .querySelector('input')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(repo.read().items).toEqual([]);
    await create('<img src=x onerror=alert(1)>');
    expect(wrapper.find('.notebook-card-name').text()).toBe('<img src=x onerror=alert(1)>');
    expect(wrapper.find('.notebook-card-name img').exists()).toBe(false);
  });
  it('新建与改名失败保留输入和原值，修复存储后可重试且重复提交不生成多本', async () => {
    await boot();
    await click('新建做题本');
    await typeName('我的算法');
    const original = Storage.prototype.setItem;
    const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw Error('quota');
    });
    await click('创建');
    expect(document.querySelector<HTMLInputElement>('input')?.value).toBe('我的算法');
    expect(repo.read().items).toHaveLength(0);
    expect(document.body.textContent).toContain('无法保存到本地');
    fail.mockImplementation(original);
    const form = document.querySelector('form')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(repo.read().items).toHaveLength(1);
    await click('我的算法的更多操作');
    await click('编辑');
    await typeName('改名草稿');
    fail.mockImplementation(() => {
      throw Error('quota');
    });
    await click('保存');
    expect(repo.read().items[0]?.name).toBe('我的算法');
    expect(wrapper.find('.notebook-card-name').text()).toBe('我的算法');
    expect(document.querySelector<HTMLInputElement>('input')?.value).toBe('改名草稿');
    fail.mockImplementation(original);
    await click('保存');
    expect(repo.read().items[0]?.name).toBe('改名草稿');
  });
  it('坏存储不会覆盖，显示重试并禁用新建；恢复后重试可读', async () => {
    localStorage.setItem(NOTEBOOK_STORAGE_KEY, '{broken');
    await boot();
    expect(wrapper.text()).toContain('原有数据未被修改');
    expect(wrapper.find('.notebook-create-button').attributes('disabled')).toBeDefined();
    expect(localStorage.getItem(NOTEBOOK_STORAGE_KEY)).toBe('{broken');
    localStorage.setItem(NOTEBOOK_STORAGE_KEY, JSON.stringify({ version: 1, items: [] }));
    await click('重试');
    expect(wrapper.text()).toContain('暂无做题本');
    expect(wrapper.find('.notebook-create-button').attributes('disabled')).toBeUndefined();
  });
  it('不存在或已删除的ID不展示管理菜单，有返回入口', async () => {
    await boot('/notebooks/unknown');
    expect(wrapper.text()).toContain('这个做题本不存在或已被删除');
    expect(wrapper.find('.notebook-menu-trigger').exists()).toBe(false);
    expect(wrapper.find('a[aria-label="在新标签页打开 JS 练习台"]').exists()).toBe(false);
    await wrapper.find('.notebook-back').trigger('click');
    await settle();
    expect(router.currentRoute.value.path).toBe('/notebooks');
  });
  it('同浏览器题本变化更新页面，不响应其他存储键', async () => {
    await boot();
    repo.create('另一个页面');
    window.dispatchEvent(new StorageEvent('storage', { key: 'mianjing.filters.v1' }));
    await settle();
    expect(wrapper.findAll('.notebook-card')).toHaveLength(0);
    window.dispatchEvent(new StorageEvent('storage', { key: NOTEBOOK_STORAGE_KEY }));
    await settle();
    expect(wrapper.findAll('.notebook-card')).toHaveLength(1);
  });
  it('菜单支持方向键与Esc，原菜单位置可恢复且列表不会跳页', async () => {
    repo.create('算法');
    await boot();
    const trigger = wrapper.find('.notebook-menu-trigger');
    await trigger.trigger('keydown', { key: 'ArrowDown' });
    await settle();
    expect(trigger.attributes('aria-expanded')).toBe('true');
    const items = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    items[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settle();
    expect(focus.mock.instances).toContain(items[1]);
    items[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(focus.mock.instances).toContain(trigger.element);
    expect(router.currentRoute.value.path).toBe('/notebooks');
  });
});

describe('题本内的力扣链接及本地类型', () => {
  const problemUrl = 'https://leetcode.cn/problems/two-sum/description/?envType=study-plan#example';

  const linkText = '215. 数组中的第K个最大元素';
  const linkedUrl =
    'https://leetcode.cn/problems/kth-largest-element-in-an-array/description/?envType=study-plan#example';

  async function pasteHyperlink(html: string, plain: string) {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: { getData: (mime: string) => (mime === 'text/html' ? html : plain) },
    });
    document.querySelector('#notebook-problem-url')!.dispatchEvent(event);
    await settle();
    return event.defaultPrevented;
  }

  it.each([
    {
      format: '富文本链接',
      html: `<div><a href="${linkedUrl}"><span>${linkText}</span></a></div>`,
      plain: linkText,
      expected: linkText,
    },
    { format: 'Markdown 链接', html: '', plain: `[${linkText}](${linkedUrl})`, expected: linkText },
    { format: '纯网址', html: '', plain: linkedUrl, expected: linkedUrl },
  ])(
    '粘贴 $format 后在弹窗显示可点击的超链接，题目名独立填写',
    async ({ html, plain, expected }) => {
      const book = repo.create('算法').notebook;
      await boot('/notebooks/' + book.id);
      await click('添加题目');
      await fillInput('#notebook-problem-title', '我手写的题名');

      expect(await pasteHyperlink(html, plain)).toBe(true);
      const link = document.querySelector<HTMLAnchorElement>('.notebook-link-preview a');
      expect(link?.textContent).toBe(expected);
      expect(link?.getAttribute('href')).toBe(linkedUrl);
      expect(link?.target).toBe('_blank');
      expect(link?.rel).toBe('noopener noreferrer');
      expect(document.activeElement).toBe(link);
      expect(document.querySelector<HTMLInputElement>('#notebook-problem-title')?.value).toBe(
        '我手写的题名',
      );
      expect(repo.read().items[0]?.problems).toEqual([]);

      await click('添加');
      const savedLink = wrapper.get('.notebook-problem-link');
      expect(savedLink.text()).toBe('我手写的题名');
      expect(savedLink.attributes('href')).toBe(linkedUrl);
    },
  );

  it('修改超链接时恢复地址输入，失焦后显示更新后的链接', async () => {
    const book = repo.create('算法').notebook;
    await boot('/notebooks/' + book.id);
    await click('添加题目');
    await pasteHyperlink(`<a href="${linkedUrl}">${linkText}</a>`, linkText);
    expect(document.querySelector<HTMLInputElement>('#notebook-problem-title')?.value).toBe('');
    await click('修改力扣超链接');
    const input = document.querySelector<HTMLInputElement>('#notebook-problem-url')!;
    expect(input.value).toBe(linkedUrl);
    expect(document.activeElement).toBe(input);
    await fillInput('#notebook-problem-url', problemUrl);
    input.blur();
    await settle();
    const link = document.querySelector<HTMLAnchorElement>('.notebook-link-preview a');
    expect(link?.textContent).toBe(problemUrl);
    expect(link?.getAttribute('href')).toBe(problemUrl);
    expect(repo.read().items[0]?.problems).toEqual([]);
  });

  it('未识别的剪贴板链接沿用文本粘贴，不渲染为超链接', async () => {
    const book = repo.create('算法').notebook;
    await boot('/notebooks/' + book.id);
    await click('添加题目');
    expect(
      await pasteHyperlink(
        '<a href="https://example.test/problems/two-sum">两数之和</a>',
        '两数之和',
      ),
    ).toBe(false);
    expect(document.querySelector('.notebook-link-preview a')).toBeNull();
    expect(document.querySelector<HTMLInputElement>('#notebook-problem-title')?.value).toBe('');
  });

  it('游客不设置类型也可新增，错误时保留草稿，成功后标题是新标签页链接', async () => {
    const book = repo.create('两数专题').notebook;
    const route = '/notebooks/' + book.id;
    await boot(route);
    await click('添加题目');
    expect(document.body.textContent).toContain('暂无题目类型');
    await fillInput('#notebook-problem-title', '  <两数之和>  ');
    await fillInput('#notebook-problem-url', 'https://leetcode.cn.other.test/problems/two-sum/');
    await click('添加');
    expect(document.body.textContent).toContain('HTTPS 题目链接');
    expect(repo.read().items[0]?.problems).toEqual([]);
    await fillInput('#notebook-problem-url', problemUrl);

    const failure = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw Error('quota');
    });
    await click('添加');
    expect(document.querySelector<HTMLInputElement>('#notebook-problem-title')?.value).toContain(
      '两数之和',
    );
    expect(document.querySelector<HTMLInputElement>('#notebook-problem-url')?.value).toBe(
      problemUrl,
    );
    expect(document.body.textContent).toContain('无法保存到本地');
    expect(wrapper.findAll('.notebook-problem-link')).toHaveLength(0);
    failure.mockRestore();

    const form = document.querySelector('[aria-label="添加题目"] form')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(wrapper.get('.notebook-add-problem').element);
    expect(repo.read().items[0]?.problems).toHaveLength(1);
    expect(wrapper.find('.notebook-problem-type').exists()).toBe(false);

    wrapper.unmount();
    await boot(route);
    const link = wrapper.get('.notebook-problem-link');
    expect(link.text()).toBe('<两数之和>');
    expect(link.attributes('href')).toBe(problemUrl);
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('rel')).toBe('noopener noreferrer');
  });

  it('管理员维护云端类型，取消删除保留数据，游客仍可选择旧的本地类型', async () => {
    const book = repo.create('本地算法').notebook;
    const localType = repo.addProblemType('本地双指针').problemTypes[0]!;
    let cloudTypes: PersonalProblemType[] = [];
    vi.spyOn(personalApi, 'types').mockImplementation(async () => [...cloudTypes]);
    const created = vi.spyOn(personalApi, 'createType').mockImplementation(async (name) => {
      const row = { id: crypto.randomUUID(), name: name.trim(), problemCount: 2 };
      cloudTypes.push(row);
      return row;
    });
    const renamed = vi.spyOn(personalApi, 'renameType').mockImplementation(async (id, name) => {
      const type = { id, name, problemCount: 2 };
      cloudTypes = [type];
      return type;
    });
    const removed = vi.spyOn(personalApi, 'deleteType').mockImplementation(async () => {
      cloudTypes = [];
      return null;
    });
    identity.value = admin;
    await boot('/settings');
    await vi.waitFor(() => expect(wrapper.text()).toContain('暂无题目类型'));
    await click('新增类型');
    await problemTypeName('  数组 ');
    await click('保存');
    await vi.waitFor(() => expect(wrapper.text()).toContain('数组'));
    expect(created).toHaveBeenCalledTimes(1);
    const id = cloudTypes[0]!.id;
    const originalDot = wrapper.get('.type-dot').attributes('style');
    await click('数组的更多操作');
    await click('改名');
    await problemTypeName('双指针');
    await click('保存');
    await vi.waitFor(() => expect(wrapper.text()).toContain('双指针'));
    expect(renamed).toHaveBeenCalledWith(id, '双指针');
    expect(wrapper.get('.type-dot').attributes('style')).toBe(originalDot);
    expect(repo.read().problemTypes).toEqual([localType]);

    await click('双指针的更多操作');
    await click('删除');
    expect(document.body.textContent).toContain('将从 2 道题目中移除此标签');
    await click('取消');
    expect(removed).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.querySelector('.n-dialog')).toBeNull());
    await click('双指针的更多操作');
    await click('删除');
    await click('删除');
    await vi.waitFor(() => expect(wrapper.text()).toContain('暂无题目类型'));

    identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
    await settle();
    expect(wrapper.text()).not.toContain('算法题类型');
    await router.push('/notebooks/' + book.id);
    await settle();
    await click('添加题目');
    await fillInput('#notebook-problem-title', '两数之和');
    await fillInput('#notebook-problem-url', problemUrl);
    await click('选择题目类型');
    document.querySelector<HTMLInputElement>('.type-choice input')!.click();
    await settle();
    await click('完成');
    await click('添加');
    expect(wrapper.get('.notebook-problem-type').text()).toBe(localType.name);
    expect(repo.read().problemTypes).toEqual([localType]);
  });
});

describe('刷题本进度与筛选', () => {
  const url = 'https://leetcode.cn/problems/two-sum/';

  function addProblem(bookId: string, title: string, typeId: string | null = null) {
    const snapshot = repo.addProblem(bookId, { title, url, typeId });
    return snapshot.items.find((item) => item.id === bookId)!.problems.at(-1)!;
  }

  const numbers = () =>
    wrapper.findAll('.notebook-problems tbody .problem-number').map((cell) => cell.text());
  const titles = () => wrapper.findAll('.notebook-problem-link').map((link) => link.text());
  const countFilter = () => wrapper.get<HTMLButtonElement>('[aria-label="筛选刷题次数"]');

  async function choose(menu: string, option: string) {
    await click(menu);
    if (menu === '筛选题目类型') {
      const target = [...document.querySelectorAll<HTMLButtonElement>('.filter-choice')].find(
        (el) => el.textContent?.trim() === option,
      );
      expect(target, option).toBeTruthy();
      target!.click();
      await settle();
    } else await click(option);
  }

  async function chooseMastery(title: string, label: string) {
    await click('编辑' + title + '的掌握程度');
    const option = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find(
      (candidate) => candidate.querySelector('.mastery-badge')?.textContent?.trim() === label,
    );
    expect(option, label).toBeTruthy();
    option!.click();
    await settle();
  }

  const choice = (name: string) =>
    document.querySelector<HTMLInputElement>('.type-choice input[aria-label="' + name + '"]')!;
  it('未分类旧题在筛选中可连续勾选和新建，最多三项，筛选能命中第三项', async () => {
    const book = repo.create('算法').notebook;
    for (const name of ['链表', '数组', '排序']) repo.addProblemType(name);
    addProblem(book.id, '环形链表');
    addProblem(book.id, '两数之和');
    await boot('/notebooks/' + book.id);
    await choose('筛选题目类型', '未分类');
    await click('修改「环形链表」的题目类型');
    choice('链表').click();
    await settle();
    choice('数组').click();
    await settle();
    await fillInput('.type-search input', '快慢指针');
    await click('新建「快慢指针」');
    expect(choice('排序').disabled).toBe(true);
    expect(choice('快慢指针').checked).toBe(true);
    await click('完成');
    expect(titles()).toEqual(['两数之和']);
    await choose('筛选题目类型', '快慢指针');
    expect(titles()).toEqual(['环形链表']);
    await click('修改「环形链表」的题目类型');
    await click('清空');
    expect(repo.read().items[0]!.problems[0]!.typeIds).toEqual([]);
  });
  it('行内修改、取消和清空力扣序号，搜索也能命中手动录入的编号', async () => {
    const book = repo.create('算法').notebook;
    addProblem(book.id, '环形链表');
    addProblem(book.id, '两数之和');
    await boot('/notebooks/' + book.id);
    const cell = () => wrapper.get('.leetcode-number');
    const edit = async (value: string) => {
      await cell().trigger('click');
      await wrapper.get('.number-input').setValue(value);
    };
    await edit('141');
    await wrapper.get('.number-input').trigger('keydown', { key: 'Enter' });
    await settle();
    expect(cell().text()).toBe('141');
    await fillInput('input[placeholder*="搜索题目"]', '141');
    expect(titles()).toEqual(['环形链表']);
    await edit('142');
    await wrapper.get('.number-input').trigger('keydown', { key: 'Escape' });
    await settle();
    expect(cell().text()).toBe('141');
    await edit('');
    await wrapper.get('.number-input').trigger('blur');
    await settle();
    expect(repo.read().items[0]!.problems[0]!.leetcodeNumber).toBeNull();
    expect(titles()).toEqual([]);
  });
  it('刷题加一次立即预览，失败恢复，成功只改本题且不再拉取全本', async () => {
    const book = repo.create('算法').notebook;
    const problem = addProblem(book.id, '两数之和');
    vi.spyOn(personalApi, 'types').mockResolvedValue([]);
    const detail = vi.spyOn(personalApi, 'notebook').mockResolvedValue({
      ...book,
      problemCount: 1,
      problems: [problem],
    });
    const save = vi.spyOn(personalApi, 'progress');
    let reject!: (error: Error) => void;
    save
      .mockImplementationOnce(
        () =>
          new Promise((_, fail) => {
            reject = fail;
          }),
      )
      .mockResolvedValueOnce({ ...problem, practiceCount: 2 });
    identity.value = admin;
    await boot('/notebooks/' + book.id);
    const count = () => wrapper.get('.notebook-count-value').text();
    await vi.waitFor(() => expect(count()).toBe('0'));
    await click('「两数之和」的刷题次数加 1');
    expect(count()).toBe('1');
    reject(new Error('保存失败'));
    await vi.waitFor(() => expect(count()).toBe('0'));
    await click('「两数之和」的刷题次数加 1');
    await vi.waitFor(() => expect(count()).toBe('2'));
    expect(detail).toHaveBeenCalledTimes(1);
  });

  it('云端连续勾选按次序提交，保存失败回退到最后成功的选择', async () => {
    const book = repo.create('算法').notebook;
    const problem = addProblem(book.id, '两数之和');
    const types = ['数组', '哈希'].map((name) => ({
      name,
      id: crypto.randomUUID(),
      problemCount: 0,
    }));
    vi.spyOn(personalApi, 'types').mockResolvedValue(types);
    vi.spyOn(personalApi, 'notebook').mockImplementation(async () => ({
      ...book,
      problemCount: 1,
      problems: [{ ...problem }],
    }));
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const update = vi
      .spyOn(personalApi, 'updateProblem')
      .mockImplementationOnce(async (_id, _problemId, patch) => {
        await pending;
        Object.assign(problem, patch, { typeId: types[0]!.id });
        return problem;
      })
      .mockRejectedValueOnce(new Error('修改失败'));
    identity.value = admin;
    await boot('/notebooks/' + book.id);
    await vi.waitFor(() => expect(wrapper.find('.type-trigger').exists()).toBe(true));
    await click('修改「两数之和」的题目类型');
    choice('数组').click();
    await settle();
    choice('哈希').click();
    await settle();
    expect(update).toHaveBeenCalledTimes(1);
    expect(wrapper.findAll('.type-tags .notebook-problem-type')).toHaveLength(2);
    release();
    await vi.waitFor(() =>
      expect(update).toHaveBeenLastCalledWith(book.id, problem.id, {
        typeIds: types.map((t) => t.id),
      }),
    );
    await vi.waitFor(() => expect(wrapper.get('.type-tags').text()).toBe('数组'));
    expect(document.body.textContent).toContain('修改失败');
  });
  it('新建时自动识别明确编号，冲突留空，手动修改优先', async () => {
    const book = repo.create('算法').notebook;
    await boot('/notebooks/' + book.id);
    await click('添加题目');
    const number = () =>
      document.querySelector<HTMLInputElement>('#notebook-leetcode-number')!.value;
    await fillInput('#notebook-problem-title', '215. 数组');
    expect(number()).toBe('215');
    await fillInput('#notebook-problem-title', '215. 数组（LeetCode #141）');
    expect(number()).toBe('');
    await fillInput('#notebook-leetcode-number', '123');
    await fillInput('#notebook-problem-title', '1. 两数之和');
    await fillInput('#notebook-problem-url', url);
    await click('添加');
    expect(repo.read().items[0]!.problems[0]).toMatchObject({
      title: '1. 两数之和',
      leetcodeNumber: 123,
    });
  });

  it('游客可计次、评定、清空和刷新恢复，打开原题不会计次', async () => {
    const book = repo.create('算法').notebook;
    const problem = addProblem(book.id, '两数之和');
    const path = '/notebooks/' + book.id;
    await boot(path);
    const anchor = wrapper.get<HTMLAnchorElement>('.notebook-problem-link');
    anchor.element.addEventListener('click', (event) => event.preventDefault(), { once: true });
    await anchor.trigger('click');
    expect(repo.read().items[0]?.problems[0]).toEqual(problem);
    expect(wrapper.get('.notebook-count-value').text()).toBe('0');
    expect(wrapper.get('.mastery-edit .mastery-badge').text()).toBe('—');

    await click('「两数之和」的刷题次数加 1');
    await click('「两数之和」的刷题次数加 1');
    expect(wrapper.get('.notebook-count-value .frequency-badge').classes()).toContain('low');
    await chooseMastery('两数之和', '中');
    expect(wrapper.get('.mastery-edit .mastery-badge').classes()).toContain('uncertain');
    expect(document.activeElement).toBe(wrapper.get('.mastery-edit').element);
    expect(repo.read().items[0]?.problems[0]).toEqual({
      ...problem,
      practiceCount: 2,
      mastery: 'fair',
    });

    wrapper.unmount();
    await boot(path);
    expect(wrapper.get('.notebook-count-value').text()).toBe('2');
    expect(wrapper.get('.mastery-edit .mastery-badge').text()).toBe('中');
    await chooseMastery('两数之和', '未标记');
    expect(wrapper.get('.mastery-edit .mastery-badge').text()).toBe('—');
    expect(repo.read().items[0]?.problems[0]).toMatchObject({ practiceCount: 2, mastery: null });
  });

  it('手动纠正验证整数，失败保留草稿，可保存重试，Esc 返回原按钮', async () => {
    const book = repo.create('算法').notebook;
    const problem = addProblem(book.id, '两数之和');
    await boot('/notebooks/' + book.id);
    const trigger = wrapper.get('.notebook-count-value').element;
    await click('修改「两数之和」的刷题次数，当前 0 次');
    const selector = '#notebook-practice-count';
    const input = document.querySelector<HTMLInputElement>(selector)!;
    expect(document.activeElement).toBe(input);
    await fillInput(selector, '-1');
    await click('保存');
    expect(document.body.textContent).toContain('非负整数');
    expect(repo.read().items[0]?.problems[0]).toEqual(problem);
    await fillInput(selector, '7');
    const broken = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    await click('保存');
    expect(document.body.textContent).toContain('无法保存到本地');
    expect(input.value).toBe('7');
    expect(wrapper.get('.notebook-count-value').text()).toBe('0');
    broken.mockRestore();
    const form = input.closest('form')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(wrapper.get('.notebook-count-value').text()).toBe('7');
    expect(document.activeElement).toBe(trigger);
    await click('修改「两数之和」的刷题次数，当前 7 次');
    await fillInput(selector, '8');
    document
      .querySelector(selector)!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(document.querySelector(selector)).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(repo.read().items[0]?.problems[0]).toMatchObject({ practiceCount: 7 });
  });

  it('组合筛选保留序号，可清除条件，换题本恢复全部', async () => {
    const book = repo.create('算法').notebook;
    const anotherBook = repo.create('另一册').notebook;
    const array = repo.addProblemType('数组').problemTypes[0]!;
    const stack = repo.addProblemType('栈').problemTypes[1]!;
    repo.addProblemType('未使用的类型');
    addProblem(book.id, '有效括号', stack.id);
    const second = addProblem(book.id, '两数之和', array.id);
    const third = addProblem(book.id, '三数之和', array.id);
    addProblem(book.id, '合并区间');
    addProblem(anotherBook.id, '爬楼梯');
    repo.updateProblemProgress(book.id, second.id, { kind: 'count', count: 1 });
    repo.updateProblemProgress(book.id, third.id, { kind: 'count', count: 3 });
    repo.updateProblemProgress(book.id, third.id, { kind: 'mastery', mastery: 'good' });

    await boot('/notebooks/' + book.id);
    expect(numbers()).toEqual(['1', '2', '3', '4']);
    expect(wrapper.find('.filter-category-tabs').exists()).toBe(false);
    await click('筛选题目类型');
    const typeMenu = document.querySelector('[role="dialog"][aria-label="筛选题目类型"]')!;
    expect(
      [...typeMenu.querySelectorAll('.filter-choice')].map((option) => option.textContent?.trim()),
    ).toEqual(['全部题目类型', '数组', '栈', '未分类']);
    const arrayOption = [...typeMenu.querySelectorAll<HTMLButtonElement>('.filter-choice')].find(
      (button) => button.textContent?.trim() === '数组',
    );
    arrayOption!.click();
    await settle();
    expect(numbers()).toEqual(['2', '3']);
    await choose('筛选刷题次数', '2 次及以上');
    expect(titles()).toEqual(['三数之和']);
    await choose('筛选掌握程度', '差');
    expect(wrapper.text()).toContain('没有符合条件的题目');
    await choose('编辑掌握程度筛选：差', '优');
    expect(numbers()).toEqual(['3']);
    await choose('排序', '次数从多到少');
    await click('移除掌握程度筛选');
    expect(numbers()).toEqual(['3']);
    expect(wrapper.get('.filter-condition-row').text()).toContain('刷题次数');
    await click('清除筛选');
    expect(numbers()).toEqual(['3', '2']);
    expect(wrapper.find('.filter-condition-row').exists()).toBe(false);
    expect(wrapper.get('[aria-label="排序"]').text()).toContain('次数从多到少');

    await choose('筛选题目类型', '未分类');
    await choose('筛选刷题次数', '0 次');
    await choose('筛选掌握程度', '未标记');
    expect(titles()).toEqual(['合并区间']);
    expect(numbers()).toEqual(['4']);
    await router.push('/notebooks/' + anotherBook.id);
    await settle();
    expect(titles()).toEqual(['爬楼梯']);
    expect(numbers()).toEqual(['1']);
    expect(countFilter().text()).toContain('刷题次数');
    expect(wrapper.get('[aria-label="排序"]').text()).toContain('录入顺序');
    expect(wrapper.find('.filter-condition-row').exists()).toBe(false);
  });

  it('修改进度导致某题离开结果时保留条件并返回筛选控件', async () => {
    const book = repo.create('算法').notebook;
    addProblem(book.id, '两数之和');
    await boot('/notebooks/' + book.id);
    await choose('筛选刷题次数', '0 次');
    wrapper.get<HTMLButtonElement>('.notebook-count-add').element.focus();
    await click('「两数之和」的刷题次数加 1');
    expect(wrapper.text()).toContain('没有符合条件的题目');
    expect(countFilter().text()).toContain('0 次');
    expect(document.activeElement).toBe(countFilter().element);
    await choose('筛选刷题次数', '1 次');
    expect(titles()).toEqual(['两数之和']);
    expect(numbers()).toEqual(['1']);
  });

  it('搜索按空白拆词并高亮，次数排序按原序号处理相同次数', async () => {
    const book = repo.create('算法').notebook;
    const first = addProblem(book.id, 'JavaScript 字符串搜索');
    addProblem(book.id, 'JavaScript 二分查找');
    const third = addProblem(book.id, 'JavaScript 二分字符串查找');
    addProblem(book.id, '实现二分搜索');
    repo.updateProblemProgress(book.id, first.id, { kind: 'count', count: 4 });
    repo.updateProblemProgress(book.id, third.id, { kind: 'count', count: 4 });
    await boot('/notebooks/' + book.id);

    const search = wrapper.get<HTMLInputElement>('.filter-search-input input').element;
    const slash = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
    document.body.dispatchEvent(slash);
    expect(slash.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(search);
    await fillInput('.filter-search-input input', ' 二分 JAVASCRIPT ');
    expect(numbers()).toEqual(['2', '3']);
    expect(wrapper.findAll('mark').map((mark) => mark.text())).toEqual([
      'JavaScript',
      '二分',
      'JavaScript',
      '二分',
    ]);
    await choose('排序', '次数从多到少');
    expect(numbers()).toEqual(['3', '2']);
    await click('移除关键词筛选');
    expect(numbers()).toEqual(['1', '3', '2', '4']);
    expect(wrapper.find('mark').exists()).toBe(false);
    await choose('排序', '次数从少到多');
    expect(numbers()).toEqual(['2', '4', '1', '3']);
    expect(repo.read().items[0]?.problems.map((problem) => problem.title)).toEqual([
      'JavaScript 字符串搜索',
      'JavaScript 二分查找',
      'JavaScript 二分字符串查找',
      '实现二分搜索',
    ]);
  });

  it('筛选弹层打开时拦截范围正确，Esc 关闭并恢复焦点', async () => {
    const book = repo.create('算法').notebook;
    addProblem(book.id, '两数之和');
    await boot('/notebooks/' + book.id);
    const filter = countFilter();
    filter.element.focus();
    await filter.trigger('keydown', { key: 'ArrowDown' });
    await settle();
    expect(filter.attributes('aria-expanded')).toBe('true');
    expect(document.activeElement?.textContent?.trim()).toBe('全部刷题次数');

    const slash = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(slash);
    expect(slash.defaultPrevented).toBe(false);
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    await settle();
    expect(filter.attributes('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(filter.element);

    await click('添加题目');
    const whenEditing = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
    document.body.dispatchEvent(whenEditing);
    expect(whenEditing.defaultPrevented).toBe(false);
  });
});
