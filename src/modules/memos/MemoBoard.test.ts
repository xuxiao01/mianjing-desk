import { afterEach, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { createRouter, createMemoryHistory, RouterView } from 'vue-router';
import { mount, flushPromises } from '@vue/test-utils';
import { NDialogProvider, NMessageProvider, NPagination } from 'naive-ui';
import MemoBoard from './MemoBoard.vue';
import MemoArchive from './MemoArchive.vue';
import { memoApi } from './memoApi';
import { ApiError } from '@/shared/api/http';
import { queryClient } from '@/app/query-client';
import { identity } from '@/modules/auth/session';
import { personalApi } from '@/modules/personal/api';
import { focusTaskPrefix } from '@/modules/time-records/focusTasks';
import { createMemo, memoKey, memoStore, type Memo } from './memos';

const key = memoKey('local');
const read = () => memoStore(key).read();
async function openBoard(memos: Memo[] = [], scope: 'local' | number = 'local') {
  localStorage.setItem(memoKey(scope), JSON.stringify(memos));
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/memos', component: MemoBoard, props: { scope } },
      { path: '/other', component: { render: () => null } },
    ],
  });
  await router.push('/memos');
  const wrapper = mount(NDialogProvider, {
    attachTo: document.body,
    slots: { default: () => h(NMessageProvider, null, { default: () => h(RouterView) }) },
    global: { plugins: [router], stubs: { teleport: true } },
  });
  return wrapper;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  identity.value = null;
  queryClient.clear();
  localStorage.clear();
});
it('新建默认清单、回车新增、勾选和撤销撕下都同步到本地', async () => {
  const wrapper = await openBoard();
  try {
    await wrapper.get('.write-memo').trigger('click');
    expect(wrapper.get('.modes [aria-pressed=true]').text()).toBe('清单');
    await wrapper.get('.line-text').setValue('收拾桌面');
    await wrapper.get('.line-text').trigger('keydown', { key: 'Enter' });
    await wrapper.findAll('.line-text')[1].setValue('晒太阳');
    await wrapper.get('.save').trigger('click');
    await flushPromises();
    expect(read()[0].lines.map((l) => l.text)).toEqual(['收拾桌面', '晒太阳']);
    await wrapper.get('.tick').trigger('click');
    expect(read()[0].lines[0].done).toBe(true);
    await wrapper.get('.memo-peel').trigger('click');
    await flushPromises();
    expect(read()[0].archivedAt).toEqual(expect.any(Number));
    expect(wrapper.find('.memo-paper').exists()).toBe(false);
    await wrapper.get('.memo-undo button').trigger('click');
    expect(read()[0].archivedAt).toBeUndefined();
    expect(read()[0].lines[0].done).toBe(true);
  } finally {
    wrapper.unmount();
  }
});

it('兼容旧便签，排序只改变未撕下的便签，撤销回原位，跨刷新贴回第一张', async () => {
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((label) => createMemo('正文', label));
  const old = { ...d, archivedAt: 100 };
  const page = await openBoard([a, old, b, c]);
  try {
    await page.get('.memo-sort select').setValue('manual');
    expect(page.get('.memo-count').text()).toBe('3 张');
    await page.findAll('.memo-peel')[1].trigger('click');
    await page.get('.memo-undo button').trigger('click');
    expect(read()).toEqual([a, b, c, old]);
    await page.findAll('.memo-peel')[1].trigger('click');
    page.findAllComponents({ name: 'MemoCard' })[1].vm.$emit('move', -1);
    await flushPromises();
    expect(read().map((item) => item.title)).toEqual(['C', 'A', 'B', 'D']);
  } finally {
    page.unmount();
  }
  const reloaded = await openBoard(read());
  try {
    const drawer = reloaded.getComponent(MemoArchive);
    expect(drawer.props('memos').map((m) => m.title)).toEqual(['B', 'D']);
    drawer.vm.$emit('restore', b.id);
    expect(read()).toEqual([b, c, a, old]);
  } finally {
    reloaded.unmount();
  }
});

const tasks = [
  { id: 'parent', title: '求职', createdAt: 1, completedAt: null },
  { id: 'active', title: '简历优化', parentId: 'parent', createdAt: 2, completedAt: null },
  { id: 'finished', title: '投递', parentId: 'parent', createdAt: 3, completedAt: 5 },
];
it('游客按父子名称搜索，已完成默认收起，复制后可独立改名', async () => {
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
  const cloud = vi.spyOn(personalApi, 'tasks').mockResolvedValue([]);
  for (const task of tasks) localStorage.setItem(focusTaskPrefix + task.id, JSON.stringify(task));
  const wrapper = await openBoard();
  try {
    await wrapper.get('.write-memo').trigger('click');
    await wrapper.get('.modes button:last-child').trigger('click');
    await wrapper.get('textarea').setValue('正文');
    await wrapper.get('.task-trigger').trigger('click');
    expect(wrapper.findAll('.task-choice').map((el) => el.text())).toEqual(['简历优化']);
    await wrapper.get('.finished').trigger('click');
    expect(wrapper.findAll('.task-choice')).toHaveLength(2);
    const search = wrapper.get('.memo-task-picker input');
    await search.setValue('求职');
    expect(wrapper.findAll('.task-choice')).toHaveLength(2);
    await search.setValue('投递');
    expect(wrapper.findAll('.task-choice')).toHaveLength(1);
    await wrapper.get('.task-choice').trigger('click');
    expect(wrapper.find('.memo-task-picker').exists()).toBe(false);
    expect(wrapper.get<HTMLInputElement>('.note-title').element.value).toBe('投递');
    await wrapper.get('.note-title').setValue('我的投递');
    await wrapper.get('.save').trigger('click');
    expect(read()[0].title).toBe('我的投递');
    expect(JSON.parse(localStorage.getItem(focusTaskPrefix + 'finished')!)).toEqual(tasks[2]);
    expect(cloud).not.toHaveBeenCalled();
  } finally {
    wrapper.unmount();
  }
});
it('账号编辑时按需读取任务，失败时仍能手写标题并保留原正文', async () => {
  identity.value = {
    role: 'admin',
    user: { id: 42, email: 'memo@example.test', username: 'memo' },
    isAdmin: true,
    canEdit: true,
  };
  const cloud = vi
    .spyOn(personalApi, 'tasks')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(tasks);
  const remote = { ...createMemo('保留正文', '原标题'), position: 0 };
  vi.spyOn(memoApi, 'list').mockResolvedValue({ items: [remote], total: 1, page: 1, pageSize: 12 });
  const edit = vi.spyOn(memoApi, 'edit').mockResolvedValue(remote);
  const previous = createMemo('本地正文', '旧数据');
  const wrapper = await openBoard([previous], 42);
  await vi.waitFor(() => expect(wrapper.find('.memo-open').exists()).toBe(true));
  try {
    await wrapper.get('.memo-open').trigger('click');
    expect(cloud).not.toHaveBeenCalled();
    await wrapper.get('.task-trigger').trigger('click');
    await vi.waitFor(() => expect(wrapper.text()).toContain('任务读取失败'));
    await wrapper.get('.task-results p button').trigger('click');
    await vi.waitFor(() => expect(wrapper.find('.task-choice').exists()).toBe(true));
    await wrapper.get('.task-choice').trigger('click');
    expect(wrapper.get<HTMLInputElement>('.note-title').element.value).toBe('简历优化');
    expect(edit).toHaveBeenCalledOnce();
    expect(edit.mock.calls[0][1].title).toBe('简历优化');
    await wrapper.get('.note-title').setValue('手写标题');
    await wrapper.get('[aria-label="关闭便签"]').trigger('click');
    await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(2));
    expect(edit.mock.calls[0][0]).toEqual(remote);
    expect(edit.mock.calls[1][1]).toMatchObject({
      title: '手写标题',
      lines: [{ text: '保留正文', done: false }],
    });
    expect(memoStore(memoKey(42)).read()).toEqual([previous]);
    expect(localStorage.getItem(key)).toBeNull();
  } finally {
    wrapper.unmount();
  }
});

it('仅详情显示创建时间，编辑和勾选不改变创建顺序', async () => {
  const t = new Date(2026, 5, 12, 9, 5).getTime();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(t);
  const page = await openBoard();
  try {
    await page.get('.board-empty button').trigger('click');
    expect(page.get('.modes [aria-pressed=true]').text()).toBe('清单');
    expect(page.find('.memo-editor time').exists()).toBe(false);
    await page.get('.line-text').setValue('清单事项');
    clock.mockReturnValue(t + 60000);
    await page.get('.save').trigger('click');
    expect(read()[0].createdAt).toBe(t + 60000);
    await page.get('.write-memo').trigger('click');
    await page.get('.line-text').setValue('文字正文');
    await page.get('.modes button:last-child').trigger('click');
    expect(page.get<HTMLTextAreaElement>('textarea').element.value).toBe('文字正文');
    clock.mockReturnValue(t + 120000);
    await page.get('.save').trigger('click');
    clock.mockReturnValue(t + 180000);
    await page.get('.tick').trigger('click');
    await page.findAll('.memo-open')[1].trigger('click');
    expect(page.get('.memo-editor time').text()).toBe('创建于 2026/06/12 09:06');
    await page.get('.note-title').setValue('编辑旧清单');
    await page.get('[aria-label="关闭便签"]').trigger('click');
    await flushPromises();
    expect(page.find('.memo-paper time').exists()).toBe(false);
    expect(page.get('.memo-progress').text()).toBe('1/1');
    expect(read()[1].createdAt).toBe(t + 60000);
    await page.get('.memo-open').trigger('click');
    expect(page.get('.modes [aria-pressed=true]').text()).toBe('文字');
    expect(page.get('.memo-editor time').text()).toBe('创建于 2026/06/12 09:07');
  } finally {
    page.unmount();
  }
});

it('旧便签默认按创建时间排序，撕下和贴回按 ID 定位，保留手动顺序', async () => {
  const [a, b, c] = [100, 300, 200].map((createdAt, i) => ({
    ...createMemo('内容', 'ABC'[i]),
    createdAt,
    updatedAt: 1000 - i,
  }));
  const page = await openBoard([a, b, c]);
  const order = () =>
    page
      .findAll('.memo-paper h3')
      .map((el) => el.text())
      .join('');
  try {
    expect(order()).toBe('BCA');
    expect(page.find('.memo-grip').exists()).toBe(false);
    await page.findAll('.memo-peel')[1].trigger('click');
    expect(order()).toBe('BA');
    const drawer = page.getComponent(MemoArchive);
    expect(drawer.props('memos')[0].id).toBe(c.id);
    drawer.vm.$emit('restore', c.id);
    await flushPromises();
    expect(order()).toBe('BCA');
    await page.get('.memo-sort select').setValue('manual');
    expect(order()).toBe('CAB');
    expect(page.find('.memo-grip').exists()).toBe(true);
    await page.get('.memo-sort select').setValue('newest');
    expect(order()).toBe('BCA');
  } finally {
    page.unmount();
  }
});

function notes(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    ...createMemo('正文', '便签' + (i + 1)),
    createdAt: 1000 - i,
  }));
}

type Board = Awaited<ReturnType<typeof openBoard>>;
async function goToPage(board: Board, page: number) {
  board.getComponent(NPagination).vm.$emit('update:page', page);
  await flushPromises();
}
const titles = (board: Board) => board.findAll('.memo-paper h3').map((el) => el.text());

it.each([0, 1, 12, 13, 25])('桌面端 %i 张便签每页最多 12 张，仅多页显示翻页栏', async (count) => {
  const board = await openBoard(notes(count));
  try {
    expect(titles(board)).toHaveLength(Math.min(12, count));
    expect(board.find('.memo-pagination').exists()).toBe(count > 12);
    if (count > 12) {
      expect(board.get('.memo-pagination span').text()).toBe('共 ' + count + ' 张');
      await goToPage(board, Math.ceil(count / 12));
      expect(titles(board)).toEqual(['便签' + count]);
    }
  } finally {
    board.unmount();
  }
});

it('手机每页 6 张，切换布局时保留原页首张便签，卸载时移除监听', async () => {
  const media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal('matchMedia', (query: string) =>
    query.includes('760px') ? media : Object.assign(new EventTarget(), { matches: false }),
  );
  const remove = vi.spyOn(media, 'removeEventListener');
  const board = await openBoard(notes(7));
  try {
    expect(titles(board)).toHaveLength(6);
    await goToPage(board, 2);
    expect(titles(board)).toEqual(['便签7']);
    await board.get('.memo-peel').trigger('click');
    expect(titles(board)).toHaveLength(6);
    expect(board.find('.memo-pagination').exists()).toBe(false);
    await board.get('.memo-undo button').trigger('click');
    expect(titles(board)).toEqual(['便签7']);
    media.dispatchEvent(Object.assign(new Event('change'), { matches: false }));
    await flushPromises();
    expect(titles(board)).toHaveLength(7);
    expect(board.find('.memo-pagination').exists()).toBe(false);
  } finally {
    board.unmount();
  }
  expect(remove).toHaveBeenCalledWith('change', expect.any(Function));
});

it('编辑、勾选保留页码，撕下末页唯一一张回退，撤销和贴回定位到对应页', async () => {
  const data = notes(13);
  const last = data[12];
  last.mode = 'list';
  const board = await openBoard(data);
  try {
    await goToPage(board, 2);
    await board.get('.tick').trigger('click');
    await board.get('.memo-open').trigger('click');
    await board.get('.note-title').setValue('末页清单');
    await board.get('[aria-label="关闭便签"]').trigger('click');
    await flushPromises();
    expect(titles(board)).toEqual(['末页清单']);
    expect(read()[12].lines[0].done).toBe(true);
    await board.get('.memo-peel').trigger('click');
    expect(board.find('.memo-pagination').exists()).toBe(false);
    expect(titles(board)).toHaveLength(12);
    await board.get('.memo-undo button').trigger('click');
    expect(titles(board)).toEqual(['末页清单']);
    await board.get('.memo-peel').trigger('click');
    await board.get('.memo-search input').setValue('便签1');
    board.getComponent(MemoArchive).vm.$emit('restore', last.id);
    await flushPromises();
    expect(titles(board)).toEqual(['末页清单']);
    expect(board.get<HTMLInputElement>('.memo-search input').element.value).toBe('');
  } finally {
    board.unmount();
  }
});

it('搜索全部页的标题、正文和隐藏清单项，排除已撕下，清空或新建回首页', async () => {
  const data = notes(25);
  data[0].title = 'Tea';
  for (const memo of data.slice(1, 12)) memo.lines[0].text = 'Tea time';
  data[24] = {
    ...createMemo('一\n二\n三\n四\n五\n六\nTEA', '深处', undefined, 'list'),
    createdAt: 1,
  };
  const old = { ...createMemo('tea'), archivedAt: 5 };
  const board = await openBoard([...data, old]);
  try {
    await goToPage(board, 3);
    const input = board.get<HTMLInputElement>('.memo-search input');
    await input.setValue(' tea ');
    expect(board.get('.memo-count').text()).toBe('13 张');
    expect(titles(board)[0]).toBe('Tea');
    await goToPage(board, 2);
    expect(titles(board)).toEqual(['深处']);
    await input.setValue('无匹配');
    expect(board.get('.board-empty').text()).toContain('没有找到相关便签');
    expect(board.find('.memo-pagination').exists()).toBe(false);
    await board.get('.board-empty button').trigger('click');
    expect(titles(board)).toHaveLength(12);
    expect(read()).toEqual([...data, old]);
    await input.setValue('tea');
    await goToPage(board, 2);
    await board.get('.write-memo').trigger('click');
    await board.get('.note-title').setValue('新增');
    await board.get('.line-text').setValue('事项');
    await board.get('.save').trigger('click');
    expect(input.element.value).toBe('');
    expect(titles(board)[0]).toBe('新增');
    expect(board.get('.memo-count').text()).toBe('26 张');
  } finally {
    board.unmount();
  }
});

it('手动排序使用全局位置，跨页前移和后移后跟随便签，搜索时禁用移动', async () => {
  const data = notes(25);
  const board = await openBoard(data);
  const move = async (index: number, delta: number) => {
    board.findAllComponents({ name: 'MemoCard' })[index].vm.$emit('move', delta);
    await flushPromises();
  };
  try {
    await board.get('.memo-sort select').setValue('manual');
    await goToPage(board, 2);
    await move(0, 1);
    expect(titles(board).slice(0, 2)).toEqual(['便签14', '便签13']);
    await move(0, -1);
    expect(titles(board)[11]).toBe('便签14');
    await move(11, 1);
    expect(titles(board)[0]).toBe('便签14');
    await move(11, 1);
    expect(titles(board)).toEqual(['便签24']);
    const order = read();
    expect(order.slice(0, 12)).toEqual(data.slice(0, 12));
    expect(order[24]).toEqual(data[23]);
    const input = board.get('.memo-search input');
    await input.setValue('便签1');
    expect(board.find('.memo-grip').exists()).toBe(false);
    await move(0, 1);
    await input.setValue('');
    expect(board.find('.memo-grip').exists()).toBe(true);
    expect(read()).toEqual(order);
  } finally {
    board.unmount();
  }
});

it('账号列表与浏览器旧数据隔离，失败显示重试，搜索和分页交给 API', async () => {
  const old = createMemo('不应上传', '本地便签');
  const data = notes(13).map((memo, position) => ({ ...memo, position }));
  const list = vi
    .spyOn(memoApi, 'list')
    .mockRejectedValueOnce(new ApiError('无法联网', 0))
    .mockImplementation(async ({ page, pageSize, keyword }) => {
      const rows = data.filter((m) => m.title.includes(keyword));
      return {
        items: rows.slice((page - 1) * pageSize, page * pageSize),
        total: rows.length,
        page,
        pageSize,
      };
    });
  const create = vi.spyOn(memoApi, 'create');
  const board = await openBoard([old], 42);
  try {
    await vi.waitFor(() => expect(board.text()).toContain('无法联网'));
    expect(titles(board)).toEqual([]);
    await board.get('.board-empty button').trigger('click');
    await vi.waitFor(() => expect(titles(board)).toHaveLength(12));
    expect(board.text()).toContain('保存在当前账号');
    await goToPage(board, 2);
    await vi.waitFor(() => expect(titles(board)).toEqual(['便签13']));
    await board.get('.memo-search input').setValue('便签11');
    await vi.waitFor(() => expect(titles(board)).toEqual(['便签11']));
    expect(list).toHaveBeenLastCalledWith(
      { page: 1, pageSize: 12, keyword: '便签11', sort: 'newest', archived: false },
      expect.anything(),
    );
    expect(create).not.toHaveBeenCalled();
    expect(memoStore(memoKey(42)).read()).toEqual([old]);
  } finally {
    board.unmount();
  }
});

it('账号撕下使用服务器版本撤销，末页为空时回退，恢复后定位', async () => {
  const data = notes(13).map((memo, position) => ({ ...memo, position }));
  const last = data[12];
  const torn = { ...last, updatedAt: last.updatedAt + 1, archivedAt: Date.now() };
  let archived = false;
  vi.spyOn(memoApi, 'list').mockImplementation(async ({ page, pageSize }) => {
    const rows = archived ? data.slice(0, 12) : data;
    return {
      items: rows.slice((page - 1) * pageSize, page * pageSize),
      total: rows.length,
      page,
      pageSize,
    };
  });
  vi.spyOn(memoApi, 'archive').mockImplementation(async () => {
    archived = true;
    return torn;
  });
  const restore = vi.spyOn(memoApi, 'restore').mockImplementation(async () => {
    archived = false;
    return last;
  });
  const board = await openBoard([], 42);
  try {
    await vi.waitFor(() => expect(titles(board)).toHaveLength(12));
    await goToPage(board, 2);
    await vi.waitFor(() => expect(titles(board)).toEqual(['便签13']));
    await board.get('.memo-peel').trigger('click');
    await vi.waitFor(() => expect(titles(board)).toHaveLength(12));
    expect(board.find('.memo-pagination').exists()).toBe(false);
    await board.get('.memo-undo button').trigger('click');
    await vi.waitFor(() => expect(titles(board)).toEqual(['便签13']));
    expect(restore).toHaveBeenCalledWith(torn, 'original');
  } finally {
    board.unmount();
  }
});

it('账号保存失败保留草稿，冲突后展示最新版本，确认覆盖才重新提交', async () => {
  const note = { ...createMemo('初稿', '便签'), position: 0 };
  const latest = { ...note, title: '其他设备', updatedAt: note.updatedAt + 20 };
  vi.spyOn(memoApi, 'list').mockResolvedValue({ items: [note], total: 1, page: 1, pageSize: 12 });
  const edit = vi
    .spyOn(memoApi, 'edit')
    .mockRejectedValueOnce(new ApiError('保存失败', 0))
    .mockRejectedValueOnce(new ApiError('冲突', 409))
    .mockResolvedValue(latest);
  vi.spyOn(memoApi, 'get').mockResolvedValue(latest);
  const board = await openBoard([], 42);
  try {
    await vi.waitFor(() => expect(titles(board)).toHaveLength(1));
    await board.get('.memo-open').trigger('click');
    await board.get('.note-title').setValue('本次修改');
    await board.get('.memo-editor').trigger('keydown', { key: 'Escape' });
    await vi.waitFor(() => expect(board.text()).toContain('保存失败'));
    await board.get('.memo-recovery .retry').trigger('click');
    await vi.waitFor(() => expect(board.get('.memo-conflict').text()).toContain('其他设备'));
    expect(board.get<HTMLInputElement>('.note-title').element.value).toBe('本次修改');
    expect(board.get('.memo-conflict button').text()).toContain('确认覆盖');
    await board.get('.memo-editor .swatches button:last-child').trigger('click');
    await board.get('[aria-label="关闭便签"]').trigger('click');
    expect(edit).toHaveBeenCalledTimes(2);
    await board.get('.memo-conflict button').trigger('click');
    await vi.waitFor(() => expect(board.find('.memo-editor').exists()).toBe(false));
    expect(edit).toHaveBeenLastCalledWith(latest, expect.objectContaining({ title: '本次修改' }));
  } finally {
    board.unmount();
  }
});

it('已有便签点击即保存，空白项只在编辑器显示，清空正文保留上次内容', async () => {
  const note = createMemo('整理资料\n发邮件', '计划', undefined, 'list');
  const board = await openBoard([note]);
  try {
    await board.get('.memo-open').trigger('click');
    expect(board.find('.memo-editor .save').exists()).toBe(false);
    await board.get('.memo-editor input[type="checkbox"]').setValue(true);
    await flushPromises();
    expect(read()[0].lines[0].done).toBe(true);
    expect(board.get('.memo-meta').text()).toContain('已保存');
    await board.get('.append').trigger('click');
    await board.get('.memo-editor [aria-label="樱花粉"]').trigger('click');
    await flushPromises();
    expect(read()[0]).toMatchObject({ id: note.id, createdAt: note.createdAt, color: '#FFD6DF' });
    expect(read()[0].lines).toHaveLength(2);
    expect(board.findAll('.line-text')).toHaveLength(3);
    await board.get('[aria-label="删除第 2 项"]').trigger('click');
    await flushPromises();
    expect(read()[0].lines).toEqual([{ text: '整理资料', done: true }]);
    await board.get('.modes button:last-child').trigger('click');
    await flushPromises();
    expect(read()[0].mode).toBe('text');
    await board.get('textarea').setValue('');
    await board.get('[aria-label="关闭便签"]').trigger('click');
    await flushPromises();
    expect(board.get('.memo-editor [role="alert"]').text()).toContain('先写点内容');
    expect(read()[0].lines[0].text).toBe('整理资料');
    await board.get('textarea').setValue('恢复正文');
    await board.get('textarea').trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(read()[0].lines[0].text).toBe('恢复正文');
    expect(board.find('.memo-editor').exists()).toBe(false);
  } finally {
    board.unmount();
  }
});

it('输入法组字期间不提交，标题和正文共享 500ms 延迟，切页前保存最后一次输入', async () => {
  const board = await openBoard([createMemo('原文', '原题')]);
  try {
    await board.get('.memo-open').trigger('click');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const title = board.get<HTMLInputElement>('.note-title');
    await title.trigger('compositionstart');
    title.element.value = 'bi';
    await title.trigger('input', { isComposing: true });
    await vi.advanceTimersByTimeAsync(600);
    expect(read()[0].title).toBe('原题');
    title.element.value = '笔记';
    await title.trigger('compositionend');
    await vi.advanceTimersByTimeAsync(400);
    await board.get('textarea').setValue('正文');
    await vi.advanceTimersByTimeAsync(499);
    expect(read()[0].title).toBe('原题');
    await vi.advanceTimersByTimeAsync(1);
    expect(read()[0]).toMatchObject({ title: '笔记', lines: [{ text: '正文' }] });
    await vi.advanceTimersByTimeAsync(1900);
    expect(board.get('.memo-meta [role=status]').text()).toBe('');
    await board.get('textarea').setValue('离开前最后一次输入');
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    await board.vm.$router.push('/other');
    expect(read()[0].lines[0].text).toBe('离开前最后一次输入');
    expect(board.find('.memo-editor').exists()).toBe(false);
  } finally {
    vi.useRealTimers();
    board.unmount();
  }
});

it('慢请求期间可以继续编辑，合并连续点击并以响应版本提交，关窗等待全部写入', async () => {
  const note = { ...createMemo('一\n二', '任务', undefined, 'list'), position: 0 };
  const ack = { ...note, updatedAt: note.updatedAt + 1000 };
  vi.spyOn(memoApi, 'list').mockResolvedValue({ items: [note], total: 1, page: 1, pageSize: 12 });
  let resolve!: (value: typeof note) => void;
  const first = new Promise<typeof note>((done) => {
    resolve = done;
  });
  const edit = vi.spyOn(memoApi, 'edit').mockReturnValueOnce(first).mockResolvedValue(ack);
  const board = await openBoard([], 42);
  try {
    await vi.waitFor(() => expect(board.find('.memo-open').exists()).toBe(true));
    await board.get('.memo-open').trigger('click');
    await board.get('.memo-editor input[type=checkbox]').setValue(true);
    expect(board.get('.memo-meta').text()).toContain('保存中');
    expect(board.get('.memo-editor').attributes('inert')).toBeUndefined();
    await board.get('.line-text').setValue('修改第一项');
    await board.get('.memo-editor [aria-label="雾蓝"]').trigger('click');
    await board.get('.memo-editor [aria-label="薄荷绿"]').trigger('click');
    await board.get('.note-title').setValue('最新标题');
    await board.get('[aria-label="关闭便签"]').trigger('click');
    expect(board.find('.memo-editor').exists()).toBe(true);
    expect(edit).toHaveBeenCalledOnce();
    expect(edit.mock.calls[0][1].lines[0]).toEqual({ text: '一', done: true });
    resolve(ack);
    await vi.waitFor(() => expect(board.find('.memo-editor').exists()).toBe(false));
    expect(edit).toHaveBeenCalledTimes(2);
    expect(edit.mock.calls[1][0].updatedAt).toBe(ack.updatedAt);
    expect(edit.mock.calls[1][1]).toMatchObject({
      title: '最新标题',
      color: '#CCF0D4',
      lines: [
        { text: '修改第一项', done: true },
        { text: '二', done: false },
      ],
    });
  } finally {
    board.unmount();
  }
});

it('账号便签已删除时停止自动提交，仅在明确另存时创建新便签', async () => {
  const note = { ...createMemo('草稿', '原名'), position: 0 };
  vi.spyOn(memoApi, 'list').mockResolvedValue({ items: [note], total: 1, page: 1, pageSize: 12 });
  const edit = vi.spyOn(memoApi, 'edit').mockRejectedValue(new ApiError('已删除', 404));
  const create = vi.spyOn(memoApi, 'create').mockResolvedValue({ ...note, id: 'copy' });
  const board = await openBoard([], 42);
  try {
    await vi.waitFor(() => expect(board.find('.memo-open').exists()).toBe(true));
    await board.get('.memo-open').trigger('click');
    await board.get('.memo-editor [aria-label="雾蓝"]').trigger('click');
    await vi.waitFor(() => expect(board.find('.memo-conflict').exists()).toBe(true));
    expect(board.get('.memo-conflict').text()).not.toContain('确认覆盖');
    await board.get('textarea').setValue('保留我的修改');
    await board.get('.memo-editor [aria-label="樱花粉"]').trigger('click');
    expect(edit).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
    await board.get('.memo-conflict button').trigger('click');
    await vi.waitFor(() => expect(board.find('.memo-editor').exists()).toBe(false));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ color: '#FFD6DF', lines: [{ text: '保留我的修改', done: false }] }),
    );
  } finally {
    board.unmount();
  }
});

it('本地存储写入失败保留修改，重试保存成功后继续编辑', async () => {
  const note = createMemo('原文', '原题');
  const board = await openBoard([note]);
  try {
    await board.get('.memo-open').trigger('click');
    const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await board.get('.note-title').setValue('新题');
    await board.get('[aria-label="关闭便签"]').trigger('click');
    await flushPromises();
    expect(board.get('.memo-editor [role=alert]').text()).toContain('保存失败');
    expect(read()[0].title).toBe('原题');
    fail.mockRestore();
    await board.get('.memo-recovery .retry').trigger('click');
    await flushPromises();
    expect(read()[0].title).toBe('新题');
    expect(board.find('.memo-editor [role=alert]').exists()).toBe(false);
    expect(board.find('.memo-editor').exists()).toBe(true);
  } finally {
    board.unmount();
  }
});
