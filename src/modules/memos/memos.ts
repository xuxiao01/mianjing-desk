export const colors = [
  ['奶油黄', '#FFF1A8'],
  ['樱花粉', '#FFD6DF'],
  ['雾蓝', '#CDE7FF'],
  ['薄荷绿', '#CCF0D4'],
  ['香芋紫', '#E4D9FF'],
  ['蜜桃橙', '#FFD9B3'],
] as const;
export type Color = (typeof colors)[number][1];
export type Line = { text: string; done: boolean };
export type Memo = {
  id: string;
  title: string;
  color: Color;
  mode: 'text' | 'list';
  lines: Line[];
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
};

export function createMemo(
  text = '',
  title = '',
  color: Color = colors[0][1],
  mode: Memo['mode'] = 'text',
): Memo {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title,
    color,
    mode,
    lines: text.split('\n').map((text) => ({ text, done: false })),
    createdAt: now,
    updatedAt: now,
  };
}

const sortTip = '新便签会排在前面。切到手动排序，拖动顶部的六个小点就能调整位置。';
const gripTip = '点纸面可以改字。拖动顶部的六个小点，试试把我挪到第一张。';
const oldSortTip = '点纸条就能改字，抓住上面的胶带，还可以把我挪到第一张。';

function samples() {
  const today = createMemo(
    '喝一杯水\n专注 25 分钟\n出门散散步',
    '今天的小目标',
    colors[0][1],
    'list',
  );
  today.lines[0].done = true;
  return [
    today,
    createMemo(
      '让小企鹅陪我写代码。\n\n每写完一个功能，就奖励它一颗小番茄！',
      '突然想到…',
      colors[1][1],
    ),
    createMemo(sortTip, '小 X 的留言', colors[2][1]),
  ];
}

export function memoContent(memo: Memo) {
  const lines = memo.mode === 'list' ? memo.lines.filter((line) => line.text.trim()) : memo.lines;
  return { title: memo.title.trim(), mode: memo.mode, color: memo.color, lines };
}

export function prepareMemo(memo: Memo): Memo {
  const content = memoContent(memo);
  if (!content.lines.some((line) => line.text.trim()))
    throw new Error(memo.mode === 'text' ? '先写点内容吧' : '至少写一项清单吧');
  // A later keystroke must not mutate a pending request or an already saved card.
  return {
    ...memo,
    ...content,
    lines: content.lines.map((line) => ({ ...line })),
    updatedAt: Date.now(),
  };
}

export function reorder(items: Memo[], from: number, to: number) {
  if (from === to || !items[from] || !items[to]) return items;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function isMemo(value: Partial<Memo>) {
  return (
    value &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.title === 'string' &&
    colors.some(([, color]) => value.color === color) &&
    (value.mode === 'list' || value.mode === 'text') &&
    validDate(value.createdAt) &&
    validDate(value.updatedAt) &&
    (value.archivedAt === undefined || validDate(value.archivedAt)) &&
    Array.isArray(value.lines) &&
    value.lines.length > 0 &&
    value.lines.every(
      (line) => line && typeof line.text === 'string' && typeof line.done === 'boolean',
    )
  );
}

export function memoKey(scope: 'local' | number) {
  return 'x2.memos.v1.' + (scope === 'local' ? 'guest' : 'user.' + scope);
}

// Array order preserves manual sorting. Never overwrite an unreadable or stale snapshot.
export function memoStore(key: string) {
  let snapshot: string | null = null;
  function read(): Memo[] {
    const raw = localStorage.getItem(key);
    const items: Memo[] = raw === null ? samples() : JSON.parse(raw);
    if (
      !Array.isArray(items) ||
      !items.every(isMemo) ||
      new Set(items.map((m) => m.id)).size !== items.length
    ) {
      throw new Error('便签数据格式异常');
    }
    // Only refresh the untouched built-in hint when sorting controls change.
    for (const item of items) {
      if (
        item.title === '小 X 的留言' &&
        item.mode === 'text' &&
        item.createdAt === item.updatedAt &&
        item.lines.length === 1 &&
        [gripTip, oldSortTip].includes(item.lines[0].text)
      )
        item.lines[0].text = sortTip;
    }
    snapshot = raw;
    if (raw === null) write(items);
    return items;
  }
  function write(items: Memo[]) {
    const raw = JSON.stringify(items);
    if (localStorage.getItem(key) !== snapshot)
      throw new Error('便签已在其他窗口修改，请刷新后重试');
    localStorage.setItem(key, raw);
    snapshot = raw;
  }
  return { read, write };
}

function validDate(value: unknown) {
  return typeof value === 'number' && Number.isFinite(new Date(value).getTime());
}
