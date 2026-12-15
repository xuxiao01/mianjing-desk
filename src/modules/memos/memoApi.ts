import { request } from '@/shared/api/http';
import { type Memo, isMemo } from './memos';

type Content = Pick<Memo, 'title' | 'mode' | 'color' | 'lines'>;
type Row = {
  id: string;
  content: Content;
  position: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};
export type CloudMemo = Memo & { position: number };
export type MemoSearch = {
  page: number;
  pageSize: number;
  keyword: string;
  sort: 'newest' | 'manual';
  archived: boolean;
};

const root = '/mianjing/memos';
const path = (id: string) => root + '/' + encodeURIComponent(id);
const version = (memo: Memo) => ({ updatedAt: new Date(memo.updatedAt).toISOString() });
const content = ({ title, mode, color, lines }: Content): Content => ({
  title,
  mode,
  color,
  lines,
});
function decode(row: Row): CloudMemo {
  const memo = {
    ...content(row.content),
    id: row.id,
    position: row.position,
    createdAt: Date.parse(row.createdAt),
    updatedAt: Date.parse(row.updatedAt),
    ...(row.archivedAt === null ? {} : { archivedAt: Date.parse(row.archivedAt) }),
  };
  if (!isMemo(memo) || !Number.isInteger(memo.position) || memo.position < 0)
    throw new Error('服务器返回的便签格式异常');
  return memo;
}

async function send(url: string, method: string, body: unknown) {
  return decode(await request<Row>(url, { method, body: JSON.stringify(body) }));
}
export const memoApi = {
  async list(params: MemoSearch, signal?: AbortSignal) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) query.set(key, String(value));
    const result = await request<{ items: Row[]; total: number; page: number; pageSize: number }>(
      root + '?' + query,
      { signal },
    );
    return { ...result, items: result.items.map(decode) };
  },
  async get(id: string, signal?: AbortSignal) {
    return decode(await request<Row>(path(id), { signal }));
  },
  create: (memo: Memo) => send(root, 'POST', { content: content(memo) }),
  edit: (original: Memo, draft: Memo) =>
    send(path(original.id), 'PATCH', { ...version(original), content: content(draft) }),
  move: (memo: Memo, position: number) =>
    send(path(memo.id) + '/position', 'PATCH', { ...version(memo), position }),
  archive: (memo: Memo) => send(path(memo.id) + '/archive', 'POST', version(memo)),
  restore: (memo: Memo, placement: 'original' | 'first') =>
    send(path(memo.id) + '/restore', 'POST', { ...version(memo), placement }),
  remove: (memo: Memo) =>
    request<null>(path(memo.id), { method: 'DELETE', body: JSON.stringify(version(memo)) }),
};
