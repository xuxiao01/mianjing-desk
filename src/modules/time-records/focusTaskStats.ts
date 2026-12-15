import { allocationPortions, minuteShares } from './focusAllocation';
import type { FocusRecord } from './focusModel';
import { focusRecordTime, type FocusRange } from './focusStats';
import type { FocusTask } from './focusTasks';

interface TaskPortion {
  parentTask?: FocusRecord['parentTask'];
  task?: FocusRecord['task'];
  elapsedMs: number;
}

interface TaskAmount {
  key: string;
  title: string;
  elapsedMs: number;
  lastEndedAt: number;
}

interface TaskGroup extends TaskAmount {
  children: Map<string, TaskAmount>;
}

export interface FocusTaskStat {
  key: string;
  title: string;
  elapsedMs: number;
  displayMinutes: number;
}

export interface FocusTaskStatGroup extends FocusTaskStat {
  children: FocusTaskStat[];
}

const historicalTitle = '历史未分项';

function portionsOf(record: FocusRecord): TaskPortion[] {
  return record.allocations?.length
    ? allocationPortions(record).filter(({ elapsedMs }) => elapsedMs > 0)
    : [{ task: record.task, elapsedMs: record.elapsedMs }];
}

function splitHistoricalRecord(
  portions: TaskPortion[],
  parentId: string,
  parentMs: number,
  outsideMs: number,
  tasks: ReadonlyMap<string, FocusTask>,
) {
  const children: TaskPortion[] = [];
  const outside: TaskPortion[] = [];
  const unknown: TaskPortion[] = [];
  let parentRemainder = parentMs;
  let outsideRemainder = outsideMs;
  for (const portion of portions) {
    const task = portion.task?.id ? tasks.get(portion.task.id) : undefined;
    if (!task) unknown.push(portion);
    else if (task.parentId === parentId) {
      children.push(portion);
      parentRemainder -= portion.elapsedMs;
    } else {
      outside.push(portion);
      outsideRemainder -= portion.elapsedMs;
    }
  }

  // Current task links can only explain the saved partial share within its original limits.
  if (parentRemainder < 0 || outsideRemainder < 0)
    return { children: [], outside: [], parentRemainder: parentMs, outsideRemainder: outsideMs };
  if (parentRemainder === 0) {
    outside.push(...unknown);
    outsideRemainder = 0;
  } else if (outsideRemainder === 0) {
    children.push(...unknown);
    parentRemainder = 0;
  }
  return { children, outside, parentRemainder, outsideRemainder };
}

export function summarizeTaskFocus(
  records: readonly FocusRecord[],
  range: FocusRange,
  tasks: readonly FocusTask[],
  timeZone?: string,
): FocusTaskStatGroup[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const parents = new Set<string>();
  for (const { parentId } of tasks) {
    if (parentId) parents.add(`task:${parentId}`);
  }
  for (const { parentTask, allocations } of records) {
    for (const item of allocations ?? []) {
      if (item.parentTask && item.id !== item.parentTask.id)
        parents.add('task:' + item.parentTask.id);
    }
    if (parentTask) parents.add(`task:${parentTask.id}`);
  }

  const groups = new Map<string, TaskGroup>();

  function getGroup(key: string, title: string, endedAt: number) {
    let group = groups.get(key);
    if (!group) {
      group = { key, title, elapsedMs: 0, lastEndedAt: endedAt, children: new Map() };
      groups.set(key, group);
    } else if (endedAt > group.lastEndedAt) {
      group.title = title;
      group.lastEndedAt = endedAt;
    }
    return group;
  }

  function ident(task: TaskPortion['task'], record: FocusRecord) {
    if (!task) return { key: 'free', title: '自由专注' };
    // Deleted single-task records can retain a title without an ID.
    return {
      key: task.id ? `task:${task.id}` : `record:${record.id}`,
      title: (task.id && byId.get(task.id)?.title) || task.title,
    };
  }

  function addChild(
    group: TaskGroup,
    key: string,
    title: string,
    endedAt: number,
    elapsedMs: number,
  ) {
    const child = group.children.get(key);
    if (!child) group.children.set(key, { key, title, elapsedMs, lastEndedAt: endedAt });
    else {
      child.elapsedMs += elapsedMs;
      if (endedAt > child.lastEndedAt) {
        child.title = title;
        child.lastEndedAt = endedAt;
      }
    }
  }

  function addStandalone(portion: TaskPortion, record: FocusRecord) {
    const { key, title } = ident(portion.task, record);
    getGroup(key, title, record.endedAt).elapsedMs += portion.elapsedMs;
  }

  for (const record of records) {
    const { endedAt, elapsedMs, parentTask } = record;
    const time = focusRecordTime(record, timeZone);
    if (time < range.start || time >= range.end || elapsedMs <= 0) continue;
    const portions = portionsOf(record);
    if (record.allocations?.[0]?.parentTask) {
      for (const portion of portions) {
        const parent = portion.parentTask;
        if (!parent || parent.id === portion.task?.id) {
          addStandalone(portion, record);
          continue;
        }
        const group = ident(parent, record);
        const child = ident(portion.task, record);
        addChild(
          getGroup(group.key, group.title, endedAt),
          child.key,
          child.title,
          endedAt,
          portion.elapsedMs,
        );
      }
      continue;
    }
    const parentMs = parentTask ? (parentTask.elapsedMs ?? elapsedMs) : 0;
    if (!parentTask || !Number.isSafeInteger(parentMs) || parentMs <= 0 || parentMs > elapsedMs) {
      for (const portion of portions) addStandalone(portion, record);
      continue;
    }

    const parent = ident(parentTask, record);
    const group = getGroup(parent.key, parent.title, endedAt);
    const split =
      parentMs === elapsedMs
        ? { children: portions, outside: [], parentRemainder: 0, outsideRemainder: 0 }
        : splitHistoricalRecord(portions, parentTask.id, parentMs, elapsedMs - parentMs, byId);

    for (const { task, elapsedMs: share } of split.children) {
      if (task?.id === parentTask.id) group.elapsedMs += share;
      else {
        const child = task ? ident(task, record) : { key: 'historical', title: historicalTitle };
        addChild(group, child.key, child.title, endedAt, share);
      }
    }
    if (split.parentRemainder)
      addChild(group, 'historical', historicalTitle, endedAt, split.parentRemainder);
    for (const portion of split.outside) addStandalone(portion, record);
    if (split.outsideRemainder)
      getGroup('historical', historicalTitle, endedAt).elapsedMs += split.outsideRemainder;
  }

  // Round each disjoint amount once so expanded rows and the overall total agree.
  const ordered = [...groups.values()];
  const minutes = minuteShares(
    ordered.flatMap((group) => [
      group.elapsedMs,
      ...[...group.children.values()].map((row) => row.elapsedMs),
    ]),
  );
  let index = 0;
  const byDuration = (a: FocusTaskStat, b: FocusTaskStat) =>
    b.elapsedMs - a.elapsedMs ||
    a.title.localeCompare(b.title, 'zh-CN') ||
    a.key.localeCompare(b.key);
  return ordered
    .map((group) => {
      const directMinutes = minutes[index++]!;
      const children = [...group.children.values()]
        .map(({ key, title, elapsedMs }) => ({
          key,
          title,
          elapsedMs,
          displayMinutes: minutes[index++]!,
        }))
        .sort(byDuration);
      const elapsedMs = children.reduce((total, child) => total + child.elapsedMs, group.elapsedMs);
      const displayMinutes = children.reduce(
        (total, child) => total + child.displayMinutes,
        directMinutes,
      );
      if (group.elapsedMs > 0 && (parents.has(group.key) || children.length))
        children.unshift({
          key: 'direct',
          title: '直接计时',
          elapsedMs: group.elapsedMs,
          displayMinutes: directMinutes,
        });
      return { key: group.key, title: group.title, elapsedMs, displayMinutes, children };
    })
    .sort(byDuration);
}
