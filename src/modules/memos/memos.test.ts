import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemo, memoKey, memoStore, prepareMemo, reorder } from './memos';

const guest = memoKey('local');
afterEach(() => {
  vi.restoreAllMocks();
  for (const key of [guest, memoKey(1), memoKey(2)]) localStorage.removeItem(key);
});

describe('备忘录的本地存储', () => {
  it('首次放置示例，刷新保留日期和顺序，删空后不再填充', () => {
    const board = memoStore(guest);
    const initial = board.read();
    expect(initial).toHaveLength(3);
    expect(memoStore(guest).read()).toEqual(initial);
    board.write(reorder(initial, 0, 2));
    expect(memoStore(guest).read()).toEqual([initial[1], initial[2], initial[0]]);
    board.write([]);
    expect(memoStore(guest).read()).toEqual([]);
  });
  it('仅更新未编辑的旧引导文字，保留原始颜色和用户编辑', () => {
    const line = '点纸条就能改字，抓住上面的胶带，还可以把我挪到第一张。';
    const hint = createMemo(line, '小 X 的留言', '#CCF0D4');
    const edited = { ...hint, id: 'edited', updatedAt: hint.createdAt + 1 };
    localStorage.setItem(guest, JSON.stringify([hint, edited]));
    const [fresh, original] = memoStore(guest).read();
    expect(fresh.lines[0].text).toContain('六个小点');
    expect(fresh.color).toBe(hint.color);
    expect(original).toEqual(edited);
  });
  it('按账号隔离，游客和不同用户各有一块黑板', () => {
    const scopes = [guest, memoKey(1), memoKey(2)];
    for (const key of scopes) {
      const store = memoStore(key);
      store.read();
      store.write([createMemo(key)]);
    }
    for (const key of scopes) expect(memoStore(key).read()[0].lines[0].text).toBe(key);
  });
  it('阻止旧标签页覆盖新内容', () => {
    const a = memoStore(guest),
      b = memoStore(guest);
    const items = a.read();
    b.read();
    a.write([]);
    expect(() => b.write(items)).toThrow(/其他窗口/);
    expect(b.read()).toEqual([]);
  });
  it('写入失败保留原内容，恢复后可重试', () => {
    const board = memoStore(guest);
    const original = board.read();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(() => board.write([])).toThrow();
    expect(memoStore(guest).read()).toEqual(original);
    board.write([]);
    expect(board.read()).toEqual([]);
  });
  it('无效日期、重复 ID 或 JSON 损坏时不覆盖原值', () => {
    const item = createMemo('test');
    for (const raw of [
      '{',
      'null',
      JSON.stringify([item, item]),
      JSON.stringify([{ ...item, updatedAt: 1e25 }]),
      JSON.stringify([{ ...item, archivedAt: 'yesterday' }]),
    ]) {
      localStorage.setItem(guest, raw);
      expect(() => memoStore(guest).read()).toThrow();
      expect(localStorage.getItem(guest)).toBe(raw);
    }
  });
});
describe('便签操作', () => {
  it('文字保留空行，清单只保留有效项和勾选状态', () => {
    const draft = createMemo('周一\n  \n周三', '  计划 ');
    draft.lines[2].done = true;
    expect(prepareMemo(draft).lines).toHaveLength(3);
    const list = prepareMemo({ ...draft, mode: 'list' });
    expect(list.title).toBe('计划');
    expect(list.lines).toEqual([draft.lines[0], { text: '周三', done: true }]);
    expect(prepareMemo(list).createdAt).toBe(draft.createdAt);
  });
  it.each(['list', 'text'] as const)('拒绝内容为空的 %s', (mode) => {
    expect(() => prepareMemo({ ...createMemo(' \n  ', '标题'), mode })).toThrow();
  });
  it('拖动预览不改变原顺序，越界时保持不动', () => {
    const a = createMemo('A'),
      b = createMemo('B');
    const items = [a, b];
    expect(reorder(items, 1, 0)).toEqual([b, a]);
    expect(reorder(items, -1, 0)).toBe(items);
    expect(reorder(items, 0, 2)).toBe(items);
    expect(items).toEqual([a, b]);
  });
});
