import { expect, it } from 'vitest';
import type { FocusRecord, FocusTaskSnapshot } from './focusModel';
import { recordsOnFocusCalendar } from './focusStats';
import { summarizeTaskFocus } from './focusTaskStats';
import type { FocusTask } from './focusTasks';

const range = { start: 10, end: 20 };
const project = { id: 'project', title: '旧项目名' };
const notes = { id: 'notes', title: '旧笔记名' };
const archived = { id: 'archived', title: '已删除子任务的历史名称' };
const other = { id: 'other', title: '其他任务' };

function task(snapshot: FocusTaskSnapshot, parentId?: string): FocusTask {
  return { ...snapshot, parentId, createdAt: 0, completedAt: null };
}

function record(id: string, elapsedMs: number, options: Partial<FocusRecord> = {}): FocusRecord {
  return {
    id,
    elapsedMs,
    openedAt: null,
    endedAt: range.start,
    mode: 'count-up',
    status: 'completed',
    reward: null,
    ...options,
  };
}

it('按快照合并父任务、直接计时和子任务，改名合并且已删除子任务保留历史名称', () => {
  const groups = summarizeTaskFocus(
    [
      record('direct', 3050, { task: project }),
      record('child', 1970, { task: notes, parentTask: project }),
      record('allocated', 6001, {
        parentTask: project,
        allocations: [
          { ...notes, percent: 50 },
          { ...archived, percent: 50 },
        ],
      }),
      record('other', 1200, { task: other }),
      record('free', 1780),
      record('preceding', 10_000, { task: project, endedAt: range.start - 1 }),
      record('exclusive-end', 10_000, { task: project, endedAt: range.end }),
    ],
    range,
    [
      task({ ...project, title: '新项目名' }),
      task({ ...notes, title: '新笔记名' }, project.id),
      task(other),
    ],
  );

  expect(groups[0]).toMatchObject({
    title: '新项目名',
    seconds: 11,
    children: [
      { title: '直接计时', seconds: 3 },
      { title: '新笔记名', seconds: 5 },
      { title: archived.title, seconds: 3 },
    ],
  });
  expect(groups.slice(1).map(({ title, seconds }) => [title, seconds])).toEqual([
    ['自由专注', 2],
    ['其他任务', 1],
  ]);
  expect(groups.reduce((sum, group) => sum + group.seconds, 0)).toBe(14);
});

it('旧混合记录只计入保存的父任务份额，可从满额一侧确定余下的历史子项', () => {
  const mixed = record('mixed', 10_000, {
    parentTask: { ...project, elapsedMs: 4000 },
    allocations: [
      { ...archived, percent: 40 },
      { ...other, percent: 60 },
    ],
  });
  expect(summarizeTaskFocus([mixed], range, [task(other)])).toMatchObject([
    { title: other.title, seconds: 6, children: [] },
    { title: project.title, seconds: 4, children: [{ title: archived.title, seconds: 4 }] },
  ]);
});

it('旧混合记录只展开能确认的子项，从父任务和独立份额分别保留未知时长', () => {
  const mixed = record('partial-history', 10_000, {
    parentTask: { ...project, elapsedMs: 4000 },
    allocations: [
      { ...notes, percent: 20 },
      { ...archived, percent: 50 },
      { ...other, percent: 30 },
    ],
  });
  expect(summarizeTaskFocus([mixed], range, [task(notes, project.id), task(other)])).toMatchObject([
    {
      title: project.title,
      seconds: 4,
      children: [
        { title: notes.title, seconds: 2 },
        { title: '历史未分项', seconds: 2 },
      ],
    },
    { title: '历史未分项', seconds: 3, children: [] },
    { title: other.title, seconds: 3, children: [] },
  ]);
});

it('同名任务保留各自 ID，只有父任务直接用时也可以展开', () => {
  const items = [
    record('a', 2000, { task: project }),
    record('b', 3000, { task: { ...other, title: project.title } }),
  ];
  expect(summarizeTaskFocus(items, range, [task(notes, project.id)])).toMatchObject([
    { key: 'task:other', title: project.title, seconds: 3, children: [] },
    {
      key: 'task:project',
      title: project.title,
      seconds: 2,
      children: [{ title: '直接计时', seconds: 2 }],
    },
  ]);
});

it('使用已换算的北京时间归属记录，覆盖跨午夜边界', () => {
  const midnight = Date.UTC(2026, 11, 6, 16);
  const day = new Date(2026, 11, 7).getTime();
  const nextDay = new Date(2026, 11, 8).getTime();
  const records = recordsOnFocusCalendar(
    [
      record('before', 3000, { endedAt: midnight - 1, task: project }),
      record('after', 5000, { endedAt: midnight, task: other }),
    ],
    'Asia/Shanghai',
  );
  expect(summarizeTaskFocus(records, { start: day, end: nextDay }, [])).toMatchObject([
    { title: other.title, seconds: 5 },
  ]);
});
