import { afterEach, expect, it, vi } from 'vitest';
import { request } from '@/shared/api/http';
import { memoApi } from './memoApi';

vi.mock('@/shared/api/http', () => ({ request: vi.fn() }));
afterEach(() => {
  vi.resetAllMocks();
});

const content = {
  mode: 'text',
  title: '标题',
  color: '#FFF1A8',
  lines: [{ text: '段落', done: false }],
};
const row = {
  id: '1234',
  position: 2,
  content,
  createdAt: '2026-12-15T07:00:00.023Z',
  updatedAt: '2026-12-15T08:00:00.456Z',
  archivedAt: null,
};

it('接口层只发送便签内容及原始毫秒版本，位置、撕下、贴回、永久删除均带版本', async () => {
  const send = vi.mocked(request).mockResolvedValue(row);
  const note = await memoApi.get(row.id);
  expect(note).toEqual({
    ...content,
    id: row.id,
    position: 2,
    createdAt: Date.parse(row.createdAt),
    updatedAt: Date.parse(row.updatedAt),
  });
  const changed = { ...note, updatedAt: 999, title: '编辑' };
  await memoApi.create(note);
  await memoApi.edit(note, changed);
  await memoApi.move(note, 12);
  await memoApi.archive(note);
  await memoApi.restore(note, 'first');
  await memoApi.remove(note);
  const version = { updatedAt: row.updatedAt };
  expect(
    send.mock.calls
      .slice(1)
      .map(([path, init]) => [path, init?.method, JSON.parse(String(init?.body))]),
  ).toEqual([
    ['/mianjing/memos', 'POST', { content }],
    ['/mianjing/memos/1234', 'PATCH', { content: { ...content, title: '编辑' }, ...version }],
    ['/mianjing/memos/1234/position', 'PATCH', { position: 12, ...version }],
    ['/mianjing/memos/1234/archive', 'POST', version],
    ['/mianjing/memos/1234/restore', 'POST', { placement: 'first', ...version }],
    ['/mianjing/memos/1234', 'DELETE', version],
  ]);
});
it('已撕下列表对搜索词编码，读取完整时间并支持取消请求', async () => {
  const send = vi.mocked(request).mockResolvedValue({
    items: [{ ...row, archivedAt: row.updatedAt }],
    page: 2,
    pageSize: 6,
    total: 7,
  });
  const params = {
    page: 2,
    pageSize: 6,
    sort: 'newest' as const,
    archived: true,
    keyword: '中文+tea&%',
  };
  const signal = new AbortController().signal;
  const result = await memoApi.list(params, signal);
  expect(result.items[0].archivedAt).toBe(Date.parse(row.updatedAt));
  const [path, init] = send.mock.calls[0];
  expect(new URL(path, 'http://localhost').searchParams.get('keyword')).toBe(params.keyword);
  expect(init?.signal).toBe(signal);
});
