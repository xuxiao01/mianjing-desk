import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_NOTEBOOK_COVER, type NotebookCover } from './notebookCovers';
import {
  createNotebookRepository,
  normalizeNotebookName,
  NOTEBOOK_STORAGE_KEY,
} from './repository';

function fixture() {
  const values = new Map<string, string>([
    ['mianjing.auth.token', 'keep-auth'],
    ['mianjing.filters.v1', 'keep-filters'],
  ]);
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
  };
  let id = 0,
    tick = 0;
  const repo = createNotebookRepository(
    () => storage,
    () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`,
    () => new Date(Date.UTC(2026, 10, 25, 0, 0, tick++)).toISOString(),
  );
  return { values, storage, repo };
}
describe('本地做题本仓储', () => {
  it('首次使用为空，不预填题本或写入存储', () => {
    const { repo, storage } = fixture();
    expect(repo.read().items).toEqual([]);
    expect(storage.setItem).not.toHaveBeenCalled();
  });
  it('新建去首尾空白、允许同名且分配不同ID，新实例恢复全部题本', () => {
    const { repo, storage, values } = fixture();
    const first = repo.create('  算法练习  ').notebook;
    const second = repo.create('算法练习').notebook;
    expect(first.name).toBe('算法练习');
    expect(first.id).not.toBe(second.id);
    expect(first.createdAt).toBe(first.updatedAt);
    expect(createNotebookRepository(() => storage).read().items).toEqual([second, first]);
    expect(JSON.parse(values.get(NOTEBOOK_STORAGE_KEY)!)).toEqual({
      version: 2,
      items: [second, first],
      problemTypes: [],
    });
    expect(values.get('mianjing.auth.token')).toBe('keep-auth');
    expect(values.get('mianjing.filters.v1')).toBe('keep-filters');
  });
  it('改名只改目标名称与更新时间，不改变ID、创建时间、顺序或其他题本', () => {
    const { repo } = fixture();
    const first = repo.create('一刷').notebook;
    const second = repo.create('二刷').notebook;
    const result = repo.update(first.id, '  面试算法  ').items;
    expect(result).toEqual([
      second,
      { ...first, name: '面试算法', updatedAt: '2026-11-25T00:00:02.000Z' },
    ]);
    expect(repo.read().items).toEqual(result);
  });
  it('删除只移除目标，删除最后一个保留合法的空集合', () => {
    const { repo, values } = fixture();
    const first = repo.create('算法').notebook;
    const second = repo.create('算法').notebook;
    expect(repo.remove(first.id).items).toEqual([second]);
    expect(repo.remove(second.id).items).toEqual([]);
    expect(JSON.parse(values.get(NOTEBOOK_STORAGE_KEY)!)).toEqual({
      version: 2,
      items: [],
      problemTypes: [],
    });
  });
  it.each(['', ' \n ', '题'.repeat(101)])('无效名称不产生存储写入：%s', (name) => {
    const { repo, storage } = fixture();
    expect(() => repo.create(name)).toThrow();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(repo.read().items).toEqual([]);
  });
  it('100字名称及HTML字面内容可以保存，不改写内容', () => {
    expect(normalizeNotebookName('题'.repeat(100))).toHaveLength(100);
    const { repo } = fixture();
    expect(repo.create('<script>alert(1)</script>').notebook.name).toBe(
      '<script>alert(1)</script>',
    );
  });
  it('无效或已删除ID拒绝修改，不写入存储', () => {
    const { repo, storage } = fixture();
    expect(() => repo.update('missing', '新名称')).toThrow('已不存在');
    expect(() => repo.remove('missing')).toThrow('已不存在');
    expect(storage.setItem).not.toHaveBeenCalled();
  });
  it.each(['{broken', 'null', '[]', '{"version":3,"items":[]}', '{"version":1,"items":[{}]}'])(
    '损坏或未知版本不自动覆盖：%s',
    (raw) => {
      const { repo, storage, values } = fixture();
      values.set(NOTEBOOK_STORAGE_KEY, raw);
      expect(() => repo.read().items).toThrow('无法读取');
      expect(() => repo.create('新题本')).toThrow('无法读取');
      expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(raw);
      expect(storage.setItem).not.toHaveBeenCalled();
    },
  );
  it('重复ID和无效时间拒绝读取，保留原数据', () => {
    const { repo, values } = fixture();
    const book = repo.create('算法').notebook;
    for (const items of [[book, book], [{ ...book, createdAt: 'invalid' }]]) {
      const raw = JSON.stringify({ version: 1, items });
      values.set(NOTEBOOK_STORAGE_KEY, raw);
      expect(() => repo.read().items).toThrow('无法读取');
      expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(raw);
    }
  });
  it('存储读取被禁用时不回退成空集合，也不尝试覆盖', () => {
    const repo = createNotebookRepository(() => {
      throw Error('blocked');
    });
    expect(() => repo.read().items).toThrow('无法读取');
    expect(() => repo.create('算法')).toThrow('无法读取');
  });
  it('新建、改名和删除写入失败均不留下部分修改，修复后可重试', () => {
    const { repo, storage, values } = fixture();
    const book = repo.create('算法').notebook;
    const raw = values.get(NOTEBOOK_STORAGE_KEY);
    storage.setItem.mockImplementationOnce(() => {
      throw Error('quota');
    });
    expect(() => repo.create('新本')).toThrow('无法保存');
    storage.setItem.mockImplementationOnce(() => {
      throw Error('quota');
    });
    expect(() => repo.update(book.id, '改名')).toThrow('无法保存');
    storage.setItem.mockImplementationOnce(() => {
      throw Error('quota');
    });
    expect(() => repo.remove(book.id)).toThrow('无法保存');
    expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(raw);
    expect(repo.read().items).toEqual([book]);
    expect(repo.update(book.id, '改名').items[0]?.name).toBe('改名');
  });
  it('每次操作读取最新集合，其他实例新建的题本不会被旧页面覆盖', () => {
    const { repo, storage } = fixture();
    const first = repo.create('原题本').notebook;
    const other = createNotebookRepository(() => storage);
    const second = other.create('另一个标签页新建').notebook;
    expect(repo.update(first.id, '改名').items).toEqual([
      second,
      expect.objectContaining({ id: first.id, name: '改名' }),
    ]);
  });
});

const globalProblem = {
  title: '合并区间',
  url: 'https://leetcode.com/problems/merge-intervals/',
  typeId: null,
};

describe('本地题目和题目类型', () => {
  it('读取原有 v1 题本无需写入，首次新增后题目与类型都可恢复', () => {
    const { repo, storage, values } = fixture();
    const { problems: originalProblems, ...oldNotebook } = repo.create('原有题本').notebook;
    const original = JSON.stringify({ version: 1, items: [oldNotebook] });
    values.set(NOTEBOOK_STORAGE_KEY, original);
    storage.setItem.mockClear();

    expect(repo.read()).toEqual({
      version: 2,
      items: [{ ...oldNotebook, problems: originalProblems }],
      problemTypes: [],
    });
    expect(storage.setItem).not.toHaveBeenCalled();
    const { items, problemTypes } = repo.addProblem(oldNotebook.id, globalProblem);
    expect(items[0]?.id).toBe(oldNotebook.id);
    expect(items[0]?.createdAt).toBe(oldNotebook.createdAt);
    expect(items[0]?.problems).toEqual([expect.objectContaining(globalProblem)]);
    expect(problemTypes).toEqual([]);
    expect(createNotebookRepository(() => storage).read().items).toEqual(items);
  });

  it('在指定题本末尾追加，保留标题字面文本和官方链接的子路由、查询、锚点', () => {
    const { repo } = fixture();
    const book = repo.create('第一本').notebook;
    const other = repo.create('第二本').notebook;
    const url = 'https://leetcode.cn/problems/two-sum/description/?envType=study-plan#example';
    repo.addProblem(book.id, { title: '  <两数之和>  ', url: ' ' + url + ' ', typeId: null });
    const { items } = repo.addProblem(book.id, globalProblem);
    expect(items[0]).toEqual(other);
    expect(items[1]?.problems).toEqual([
      expect.objectContaining({ title: '<两数之和>', url, typeId: null }),
      expect.objectContaining(globalProblem),
    ]);
  });

  it.each([
    '',
    'leetcode.cn/problems/two-sum/',
    'http://leetcode.cn/problems/two-sum/',
    'javascript:alert(1)',
    'https://leetcode.cn.other.test/problems/two-sum/',
    'https://leetcode.cn@other.test/problems/two-sum/',
    'https://other.test@leetcode.cn/problems/two-sum/',
    'https://leetcode.com:4001/problems/two-sum/',
    'https://leetcode.cn/problemset/',
    'https://leetcode.cn/problems/',
  ])('非正式 HTTPS 题目链接写入前拒绝：%s', (url) => {
    const { repo, storage } = fixture();
    const book = repo.create('算法').notebook;
    storage.setItem.mockClear();
    expect(() => repo.addProblem(book.id, { ...globalProblem, url })).toThrow('力扣');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('空白和超长题名、未知类型或题本不会生成记录', () => {
    const { repo, storage } = fixture();
    const book = repo.create('算法').notebook;
    storage.setItem.mockClear();
    expect(() => repo.addProblem(book.id, { ...globalProblem, title: '   ' })).toThrow('题目名');
    expect(() => repo.addProblem(book.id, { ...globalProblem, title: '题'.repeat(101) })).toThrow(
      '100',
    );
    expect(() => repo.addProblem(book.id, { ...globalProblem, typeId: 'missing' })).toThrow(
      '类型已不存在',
    );
    expect(() => repo.addProblem('missing', globalProblem)).toThrow('做题本已不存在');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('类型名称去空白且跨类型唯一，改名保留 ID 和顺序', () => {
    const { repo, storage } = fixture();
    const first = repo.addProblemType('  BFS  ').problemTypes[0]!;
    const second = repo.addProblemType('动态规划').problemTypes[1]!;
    storage.setItem.mockClear();
    expect(first.name).toBe('BFS');
    expect(() => repo.addProblemType(' bfs ')).toThrow('同名');
    expect(() => repo.addProblemType('  ')).toThrow('题目类型名称');
    expect(() => repo.addProblemType('题'.repeat(101))).toThrow('100');
    expect(() => repo.renameProblemType(second.id, 'BFS')).toThrow('同名');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(repo.renameProblemType(first.id, ' 广度优先 ').problemTypes).toEqual([
      { ...first, name: '广度优先' },
      second,
    ]);
  });

  it('重命名后跨本引用不变，删除在一次写入中清除关联，保留其他标签和题目', () => {
    const { repo, storage, values } = fixture();
    const book = repo.create('第一本').notebook;
    const other = repo.create('第二本').notebook;
    const type = repo.addProblemType('数组').problemTypes[0]!;
    const otherType = repo.addProblemType('搜索').problemTypes[1]!;
    repo.addProblem(book.id, { ...globalProblem, typeId: type.id });
    repo.addProblem(other.id, { ...globalProblem, typeId: type.id });
    repo.addProblem(other.id, { ...globalProblem, typeId: otherType.id });
    const before = repo.read();
    expect(repo.renameProblemType(type.id, '双指针').items).toEqual(before.items);
    const renamed = values.get(NOTEBOOK_STORAGE_KEY);
    storage.setItem.mockClear();
    storage.setItem.mockImplementationOnce(() => {
      throw new Error('quota');
    });
    expect(() => repo.removeProblemType(type.id)).toThrow('无法保存');
    expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(renamed);

    storage.setItem.mockClear();
    expect(repo.removeProblemType(type.id)).toEqual({
      ...before,
      items: before.items.map((item) => ({
        ...item,
        problems: item.problems.map((problem) =>
          problem.typeId === type.id ? { ...problem, typeId: null, typeIds: [] } : problem,
        ),
      })),
      problemTypes: [otherType],
    });
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(() => repo.addProblem(book.id, { ...globalProblem, typeId: type.id })).toThrow(
      '类型已不存在',
    );
    expect(repo.read().items).toHaveLength(2);
  });

  it('保留包含不可用链接或悬空类型的损坏数据，不发布危险链接或覆盖存储', () => {
    const { repo, storage, values } = fixture();
    const book = repo.create('算法').notebook;
    const collection = repo.addProblem(book.id, globalProblem);
    const problem = collection.items[0]!.problems[0]!;
    for (const replacement of [
      { ...problem, url: 'javascript:alert(1)' },
      { ...problem, typeId: '00000000-0000-4000-8000-012345678901' },
    ]) {
      const raw = JSON.stringify({ ...collection, items: [{ ...book, problems: [replacement] }] });
      values.set(NOTEBOOK_STORAGE_KEY, raw);
      storage.setItem.mockClear();
      expect(() => repo.read()).toThrow('无法读取');
      expect(() => repo.addProblem(book.id, globalProblem)).toThrow('无法读取');
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(raw);
    }
  });
});

describe('题本刷题进度', () => {
  it('旧题目读取时补齐默认进度，原有字段和数据保留', () => {
    const { repo, storage, values } = fixture();
    const book = repo.create('旧题本').notebook;
    const legacyProblem = { id: '00000000-0000-4000-8000-000000000002', ...globalProblem };
    const raw = JSON.stringify({
      version: 1,
      items: [{ ...book, problems: [legacyProblem] }],
      problemTypes: [],
    });
    values.set(NOTEBOOK_STORAGE_KEY, raw);
    storage.setItem.mockClear();

    expect(repo.read().items[0]?.problems).toEqual([
      { ...legacyProblem, typeIds: [], leetcodeNumber: null, practiceCount: 0, mastery: null },
    ]);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(raw);
    repo.updateProblemProgress(book.id, legacyProblem.id, { kind: 'increment' });
    expect(repo.read().items[0]?.problems).toEqual([
      { ...legacyProblem, typeIds: [], leetcodeNumber: null, practiceCount: 1, mastery: null },
    ]);
  });

  it('读取最新次数再加一，改等级、补填和清空只修改目标字段', () => {
    const { repo, storage } = fixture();
    const book = repo.create('算法').notebook;
    const first = repo.addProblem(book.id, globalProblem).items[0]!.problems[0]!;
    const second = repo.addProblem(book.id, globalProblem).items[0]!.problems[1]!;
    expect(first).toMatchObject({ practiceCount: 0, mastery: null });

    const other = createNotebookRepository(() => storage);
    other.updateProblemProgress(book.id, first.id, { kind: 'count', count: 4 });
    repo.updateProblemProgress(book.id, first.id, { kind: 'increment' });
    repo.updateProblemProgress(book.id, first.id, { kind: 'mastery', mastery: 'good' });
    expect(other.read().items[0]?.problems).toEqual([
      { ...first, practiceCount: 5, mastery: 'good' },
      second,
    ]);

    repo.updateProblemProgress(book.id, first.id, { kind: 'count', count: 0 });
    expect(other.read().items[0]?.problems[0]).toMatchObject({ practiceCount: 0, mastery: 'good' });
    repo.updateProblemProgress(book.id, first.id, { kind: 'mastery', mastery: null });
    expect(other.read().items[0]?.problems).toEqual([first, second]);
  });

  it('超出范围、非法次数、写入失败或题目不存在时保留存储数据', () => {
    const { repo, storage, values } = fixture();
    const book = repo.create('算法').notebook;
    const problem = repo.addProblem(book.id, globalProblem).items[0]!.problems[0]!;
    const original = values.get(NOTEBOOK_STORAGE_KEY);
    storage.setItem.mockClear();
    for (const count of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() =>
        repo.updateProblemProgress(book.id, problem.id, { kind: 'count', count }),
      ).toThrow('整数');
    }
    expect(() => repo.updateProblemProgress(book.id, 'gone', { kind: 'increment' })).toThrow(
      '题目已不存在',
    );
    expect(storage.setItem).not.toHaveBeenCalled();

    storage.setItem.mockImplementationOnce(() => {
      throw new Error('quota');
    });
    expect(() =>
      repo.updateProblemProgress(book.id, problem.id, { kind: 'mastery', mastery: 'poor' }),
    ).toThrow('无法保存');
    expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(original);

    repo.updateProblemProgress(book.id, problem.id, {
      kind: 'count',
      count: Number.MAX_SAFE_INTEGER,
    });
    const capped = values.get(NOTEBOOK_STORAGE_KEY);
    expect(() => repo.updateProblemProgress(book.id, problem.id, { kind: 'increment' })).toThrow(
      '上限',
    );
    expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(capped);
  });
});

describe('做题本封面', () => {
  it.each([undefined, 'unknown'])('旧题本缺少或无法识别封面时使用默认封面：%s', (cover) => {
    const { repo, storage, values } = fixture();
    const book = repo.create('旧题本').notebook;
    const raw = JSON.stringify({ version: 1, items: [{ ...book, cover }], problemTypes: [] });
    values.set(NOTEBOOK_STORAGE_KEY, raw);
    storage.setItem.mockClear();

    expect(repo.read().items[0]).toEqual({ ...book, cover: DEFAULT_NOTEBOOK_COVER });
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(raw);
  });

  it('选中的封面随题本保存，换封面保留 ID、题目和刷题进度', () => {
    const { repo, storage } = fixture();
    const book = repo.create('算法练习', 'mars').notebook;
    const problem = repo.addProblem(book.id, globalProblem).items[0]!.problems[0]!;
    repo.updateProblemProgress(book.id, problem.id, { kind: 'count', count: 3 });
    const other = createNotebookRepository(() => storage);
    const saved = other.read().items[0]!;
    expect(saved.cover).toBe('mars');
    repo.update(book.id, book.name, 'neptune');
    expect(other.read().items[0]).toMatchObject({
      id: book.id,
      name: book.name,
      cover: 'neptune',
      createdAt: book.createdAt,
      problems: [{ ...problem, practiceCount: 3 }],
    });
  });

  it('非法封面在写入前被拒绝，保存失败保留现有封面', () => {
    const { repo, storage, values } = fixture();
    const book = repo.create('算法').notebook;
    const raw = values.get(NOTEBOOK_STORAGE_KEY);
    const invalid = 'toString' as NotebookCover;
    storage.setItem.mockClear();
    expect(() => repo.create('算法', invalid)).toThrow('预设封面');
    expect(() => repo.update(book.id, book.name, invalid)).toThrow('预设封面');
    expect(storage.setItem).not.toHaveBeenCalled();
    storage.setItem.mockImplementationOnce(() => {
      throw new Error('quota');
    });
    expect(() => repo.update(book.id, book.name, 'nebula')).toThrow('无法保存');
    expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(raw);
    expect(repo.read().items[0]?.cover).toBe(DEFAULT_NOTEBOOK_COVER);
  });
});

describe('题目类型与力扣序号', () => {
  const url = 'https://leetcode.cn/problems/two-sum/';
  it('升级单类型和缺少类型的旧题，手动清空后不再推断，保留标题和进度', () => {
    const { repo, storage, values } = fixture();
    const book = repo.create('算法').notebook;
    const problemTypes = repo.addProblemType('排序').problemTypes;
    const typeId = problemTypes[0]!.id;
    const first = {
      id: crypto.randomUUID(),
      title: '补充题4. 手撕快排（力扣 912）',
      url,
      typeId,
      mastery: 'good',
      practiceCount: 5,
    };
    const second = { id: crypto.randomUUID(), title: '215. 数组（力扣 141）', url };
    const raw = JSON.stringify({
      version: 1,
      items: [{ ...book, problems: [first, second] }],
      problemTypes,
    });
    values.set(NOTEBOOK_STORAGE_KEY, raw);
    expect(repo.read().items[0]!.problems).toMatchObject([
      { ...first, typeIds: [typeId], leetcodeNumber: 912 },
      { ...second, typeIds: [], leetcodeNumber: null },
    ]);
    expect(values.get(NOTEBOOK_STORAGE_KEY)).toBe(raw);
    repo.updateProblem(book.id, first.id, { leetcodeNumber: null });
    repo.updateProblem(book.id, second.id, { typeIds: [typeId] });
    expect(createNotebookRepository(() => storage).read().items[0]!.problems).toMatchObject([
      { ...first, typeIds: [typeId], leetcodeNumber: null },
      { ...second, typeIds: [typeId], leetcodeNumber: null },
    ]);
  });
  it('拒绝重复、失效、过量类型和非法序号，删除首个类型保留其余顺序', () => {
    const { repo, storage } = fixture();
    const book = repo.create('算法').notebook;
    const ids = ['数组', '链表', '排序', '哈希'].map(
      (name) => repo.addProblemType(name).problemTypes.at(-1)!.id,
    );
    const problem = repo.addProblem(book.id, {
      title: '两数之和',
      url,
      leetcodeNumber: 1,
      typeIds: ids.slice(0, 3),
    }).items[0]!.problems[0]!;
    storage.setItem.mockClear();
    for (const typeIds of [ids, [ids[0]!, ids[0]!], [crypto.randomUUID()]])
      expect(() => repo.updateProblem(book.id, problem.id, { typeIds })).toThrow();
    for (const leetcodeNumber of [0, 2.5, 2147483648])
      expect(() => repo.updateProblem(book.id, problem.id, { leetcodeNumber })).toThrow();
    expect(storage.setItem).not.toHaveBeenCalled();
    repo.removeProblemType(ids[0]!);
    expect(repo.read().items[0]!.problems[0]).toMatchObject({
      typeId: ids[1],
      typeIds: ids.slice(1, 3),
      leetcodeNumber: 1,
    });
  });
});
