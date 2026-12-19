import { DEFAULT_NOTEBOOK_COVER, isNotebookCover, type NotebookCover } from './notebookCovers';
import { inferLeetcodeNumber, isLeetcodeNumber, parseLeetCodeProblemUrl } from './problemLink';

export const NOTEBOOK_STORAGE_KEY = 'mianjing.algorithm-notebooks.v1';
export const NOTEBOOK_NAME_MAX_LENGTH = 100;
export const NOTEBOOK_PROBLEM_TITLE_MAX_LENGTH = 100;
export const NOTEBOOK_TYPE_NAME_MAX_LENGTH = 100;
export const NOTEBOOK_MASTERY_LABELS = { poor: '差', fair: '中', good: '优' } as const;
export const NOTEBOOK_PRACTICE_COUNT_ERROR = '请输入有效的非负整数';

export type NotebookMastery = keyof typeof NOTEBOOK_MASTERY_LABELS;
export type NotebookProgressChange =
  | { kind: 'increment' }
  | { kind: 'count'; count: number }
  | { kind: 'mastery'; mastery: NotebookMastery | null };

export const MAX_PROBLEM_TYPES = 3;
export interface NotebookProblemInput {
  title: string;
  url: string;
  typeIds: string[];
  leetcodeNumber: number | null;
}

export type NotebookProblemPatch = Partial<
  Pick<NotebookProblemInput, 'typeIds' | 'leetcodeNumber'>
>;
type LegacyProblemInput = Pick<NotebookProblemInput, 'title' | 'url'> & { typeId: string | null };

export interface NotebookProblem extends NotebookProblemInput {
  typeId: string | null;
  id: string;
  practiceCount: number;
  mastery: NotebookMastery | null;
}

export interface NotebookProblemType {
  id: string;
  name: string;
}

export interface Notebook {
  id: string;
  name: string;
  cover: NotebookCover;
  createdAt: string;
  updatedAt: string;
  problems: NotebookProblem[];
}

export interface NotebookCollection {
  version: 2;
  items: Notebook[];
  problemTypes: NotebookProblemType[];
}

type NotebookStorage = Pick<Storage, 'getItem' | 'setItem'>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPracticeCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isMastery(value: unknown): value is NotebookMastery | null {
  return (
    value === null || (typeof value === 'string' && Object.hasOwn(NOTEBOOK_MASTERY_LABELS, value))
  );
}

function normalizeName(value: string, field: string, limit: number) {
  const name = value.trim();
  if (!name) throw new Error(`请填写${field}`);
  if (name.length > limit) throw new Error(`${field}不能超过 ${limit} 字`);
  return name;
}

export function normalizeNotebookName(value: string) {
  return normalizeName(value, '做题本名称', NOTEBOOK_NAME_MAX_LENGTH);
}

function normalizeTypeName(value: string) {
  return normalizeName(value, '题目类型名称', NOTEBOOK_TYPE_NAME_MAX_LENGTH);
}

function normalizeProblemTitle(value: string) {
  return normalizeName(value, '题目名', NOTEBOOK_PROBLEM_TITLE_MAX_LENGTH);
}

function normalizeProblemUrl(value: string) {
  if (!value.trim()) throw new Error('请填写力扣超链接');
  const url = parseLeetCodeProblemUrl(value);
  if (!url) throw new Error('请输入力扣中国站或国际站的 HTTPS 题目链接');
  return url;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid');
  return value as Record<string, unknown>;
}

function decodeEntries<T>(
  raw: unknown,
  decodeEntry: (entry: Record<string, unknown>, id: string) => T,
): T[] {
  if (!Array.isArray(raw)) throw new Error('invalid');
  const ids = new Set<string>();
  return raw.map((item: unknown) => {
    const entry = asRecord(item);
    const { id } = entry;
    if (typeof id !== 'string' || !uuid.test(id) || ids.has(id)) throw new Error('invalid');
    ids.add(id);
    return decodeEntry(entry, id);
  });
}

function decode(raw: string | null): NotebookCollection {
  if (raw === null) return { version: 2, items: [], problemTypes: [] };
  const data = asRecord(JSON.parse(raw));
  if (data.version !== 1 && data.version !== 2) throw new Error('invalid');
  const typeNames = new Set<string>();
  const problemTypes = decodeEntries(
    data.problemTypes === undefined ? [] : data.problemTypes,
    (entry, id) => {
      const { name } = entry;
      if (
        typeof name !== 'string' ||
        normalizeTypeName(name) !== name ||
        typeNames.has(name.toLowerCase())
      ) {
        throw new Error('invalid');
      }
      typeNames.add(name.toLowerCase());
      return { id, name };
    },
  );
  const typeIds = new Set(problemTypes.map(({ id }) => id));
  const items = decodeEntries(data.items, (entry, id) => {
    const { name, cover, createdAt, updatedAt } = entry;
    if (
      typeof name !== 'string' ||
      normalizeNotebookName(name) !== name ||
      typeof createdAt !== 'string' ||
      !Number.isFinite(Date.parse(createdAt)) ||
      typeof updatedAt !== 'string' ||
      !Number.isFinite(Date.parse(updatedAt))
    )
      throw new Error('invalid');

    const problems = decodeEntries(
      entry.problems === undefined ? [] : entry.problems,
      (problem, problemId) => {
        const { title, url, typeId = null, practiceCount = 0, mastery = null } = problem;
        const ids = data.version === 1 ? (typeId === null ? [] : [typeId]) : problem.typeIds;
        const leetcodeNumber =
          data.version === 1 && typeof title === 'string'
            ? inferLeetcodeNumber(title)
            : problem.leetcodeNumber;
        if (
          typeof title !== 'string' ||
          normalizeProblemTitle(title) !== title ||
          typeof url !== 'string' ||
          !isPracticeCount(practiceCount) ||
          !isMastery(mastery) ||
          !Array.isArray(ids) ||
          ids.length > MAX_PROBLEM_TYPES ||
          new Set(ids).size !== ids.length ||
          ids.some((id) => typeof id !== 'string' || !typeIds.has(id)) ||
          (ids[0] ?? null) !== typeId ||
          (leetcodeNumber !== null && !isLeetcodeNumber(leetcodeNumber))
        )
          throw new Error('invalid');
        return {
          id: problemId,
          title,
          url: normalizeProblemUrl(url),
          typeId: ids[0] ?? null,
          typeIds: ids,
          leetcodeNumber,
          practiceCount,
          mastery,
        };
      },
    );
    return {
      id,
      name,
      cover: isNotebookCover(cover) ? cover : DEFAULT_NOTEBOOK_COVER,
      createdAt,
      updatedAt,
      problems,
    };
  });
  return { version: 2, items, problemTypes };
}

function requireNotebook(data: NotebookCollection, id: string) {
  const notebook = data.items.find((item) => item.id === id);
  if (!notebook) throw new Error('这个做题本已不存在');
  return notebook;
}

function requireProblemType(data: NotebookCollection, id: string) {
  const type = data.problemTypes.find((item) => item.id === id);
  if (!type) throw new Error('这个题目类型已不存在，请重新选择');
  return type;
}

function problemFields(data: NotebookCollection, ids: string[], leetcodeNumber: number | null) {
  if (!Array.isArray(ids) || ids.length > MAX_PROBLEM_TYPES || new Set(ids).size !== ids.length)
    throw new Error('最多选择 3 个不同的题目类型');
  for (const id of ids) requireProblemType(data, id);
  if (leetcodeNumber !== null && !isLeetcodeNumber(leetcodeNumber)) throw new Error('力扣序号无效');
  return { typeIds: [...ids], typeId: ids[0] ?? null, leetcodeNumber };
}

function checkUniqueTypeName(data: NotebookCollection, name: string, id?: string) {
  if (
    data.problemTypes.some(
      (item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    throw new Error('已存在同名题目类型');
  }
}

// Each mutation reads the latest collection and publishes state only after setItem succeeds.
export function createNotebookRepository(
  storage: () => NotebookStorage = () => localStorage,
  createId: () => string = () => crypto.randomUUID(),
  now: () => string = () => new Date().toISOString(),
) {
  function read(): NotebookCollection {
    try {
      return decode(storage().getItem(NOTEBOOK_STORAGE_KEY));
    } catch {
      throw new Error('无法读取本地做题本，请重试。原有数据未被修改。');
    }
  }

  function write(data: NotebookCollection) {
    try {
      storage().setItem(NOTEBOOK_STORAGE_KEY, JSON.stringify(data));
    } catch {
      throw new Error('无法保存到本地，请检查浏览器存储后重试。');
    }
    return data;
  }

  return {
    read,
    create(name: string, cover: NotebookCover = DEFAULT_NOTEBOOK_COVER) {
      const normalized = normalizeNotebookName(name);
      if (!isNotebookCover(cover)) throw new Error('请选择一个预设封面');
      const data = read();
      const time = now();
      const notebook: Notebook = {
        id: createId(),
        name: normalized,
        cover,
        createdAt: time,
        updatedAt: time,
        problems: [],
      };
      data.items.unshift(notebook);
      return { notebook, collection: write(data) };
    },
    update(id: string, name: string, cover?: NotebookCover) {
      const normalized = normalizeNotebookName(name);
      const data = read();
      const notebook = requireNotebook(data, id);
      const nextCover = cover === undefined ? notebook.cover : cover;
      if (!isNotebookCover(nextCover)) throw new Error('请选择一个预设封面');
      if (notebook.name === normalized && notebook.cover === nextCover) return data;
      notebook.name = normalized;
      notebook.cover = nextCover;
      notebook.updatedAt = now();
      return write(data);
    },
    remove(id: string) {
      const data = read();
      requireNotebook(data, id);
      data.items = data.items.filter((item) => item.id !== id);
      return write(data);
    },
    addProblem(notebookId: string, input: NotebookProblemInput | LegacyProblemInput) {
      const title = normalizeProblemTitle(input.title);
      const url = normalizeProblemUrl(input.url);
      const data = read();
      const notebook = requireNotebook(data, notebookId);
      const ids = 'typeIds' in input ? input.typeIds : input.typeId === null ? [] : [input.typeId];
      const number = 'leetcodeNumber' in input ? input.leetcodeNumber : inferLeetcodeNumber(title);
      notebook.problems.push({
        id: createId(),
        title,
        url,
        ...problemFields(data, ids, number),
        practiceCount: 0,
        mastery: null,
      });
      notebook.updatedAt = now();
      return write(data);
    },
    updateProblem(notebookId: string, problemId: string, patch: NotebookProblemPatch) {
      const data = read();
      const notebook = requireNotebook(data, notebookId);
      const problem = notebook.problems.find((item) => item.id === problemId);
      if (!problem) throw new Error('这道题目已不存在');
      if (patch.typeIds === undefined && patch.leetcodeNumber === undefined)
        throw new Error('至少提交一个修改字段');
      Object.assign(
        problem,
        problemFields(
          data,
          patch.typeIds === undefined ? problem.typeIds : patch.typeIds,
          patch.leetcodeNumber === undefined ? problem.leetcodeNumber : patch.leetcodeNumber,
        ),
      );
      notebook.updatedAt = now();
      return write(data);
    },
    updateProblemProgress(notebookId: string, problemId: string, change: NotebookProgressChange) {
      const data = read();
      const notebook = requireNotebook(data, notebookId);
      const problem = notebook.problems.find((item) => item.id === problemId);
      if (!problem) throw new Error('这道题目已不存在');

      if (change.kind === 'mastery') {
        if (!isMastery(change.mastery)) throw new Error('掌握程度无效');
        if (problem.mastery === change.mastery) return data;
        problem.mastery = change.mastery;
      } else {
        const count = change.kind === 'increment' ? problem.practiceCount + 1 : change.count;
        if (!isPracticeCount(count)) {
          throw new Error(
            change.kind === 'increment' ? '刷题次数已达到上限' : NOTEBOOK_PRACTICE_COUNT_ERROR,
          );
        }
        if (problem.practiceCount === count) return data;
        problem.practiceCount = count;
      }
      notebook.updatedAt = now();
      return write(data);
    },
    addProblemType(name: string) {
      const normalized = normalizeTypeName(name);
      const data = read();
      checkUniqueTypeName(data, normalized);
      data.problemTypes.push({ id: createId(), name: normalized });
      return write(data);
    },
    renameProblemType(id: string, name: string) {
      const normalized = normalizeTypeName(name);
      const data = read();
      const type = requireProblemType(data, id);
      if (type.name === normalized) return data;
      checkUniqueTypeName(data, normalized, id);
      type.name = normalized;
      return write(data);
    },
    removeProblemType(id: string) {
      const data = read();
      requireProblemType(data, id);
      data.problemTypes = data.problemTypes.filter((item) => item.id !== id);
      for (const notebook of data.items) {
        for (const problem of notebook.problems) {
          problem.typeIds = problem.typeIds.filter((typeId) => typeId !== id);
          problem.typeId = problem.typeIds[0] ?? null;
        }
      }
      return write(data);
    },
  };
}
