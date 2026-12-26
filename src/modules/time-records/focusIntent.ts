import type { FocusAllocation, FocusAllocationDraft, FocusItem, FocusRecord } from './focusModel';
import { distributeRemainingShares } from './focusAllocation';

export type EvidenceSegment = {
  thread: string;
  project?: string;
  mapping?: 'thread' | 'project' | 'note' | 'purpose' | 'manual';
  receipt: string;
  at: number;
  end: number;
  count: number;
  ms: number;
  studyMs?: number;
  recovered?: number;
  instructions?: number;
  kind: string;
  label: string;
  task: string | null;
};
export type Suggestion = {
  auto: boolean;
  ambiguous?: boolean;
  unverified?: boolean;
  unmatched: number;
  segments: EvidenceSegment[];
  candidates: FocusItem[];
};
export const behavior: Record<string, string> = {
  learn: '阅读学习',
  review: '审查',
  design: '设计',
  discuss: '讨论',
  build: '需求与实现',
  command: '简短指令',
  confirm: '确认',
  unknown: '其他',
};
export function currentRows(record?: FocusRecord | null): FocusAllocation[] {
  if (record?.allocations) return record.allocations;
  const task = record?.task;
  return task?.id
    ? [{ id: task.id, title: task.title, percent: 100, parentTask: record?.parentTask }]
    : [];
}
export function suggest(
  record: FocusRecord,
  draft: FocusAllocationDraft | undefined,
  segments: EvidenceSegment[],
  extra: FocusItem[],
) {
  const original = currentRows(record);
  const rows: FocusAllocation[] = [...original, ...extra.map((task) => ({ ...task, percent: 0 }))];
  const fixed = new Set<number>();
  const weights = rows.map((row, i) => {
    if (draft?.fixedTaskIds.includes(row.id)) fixed.add(i);
    return Math.round(segments.reduce((sum, s) => sum + (s.task === row.id ? s.ms : 0), 0));
  });
  if (
    !weights.some((w, i) => w > 0 && !fixed.has(i)) ||
    !rows.some((r, i) => r.percent > 0 && !fixed.has(i))
  )
    return;
  const values = distributeRemainingShares(
    rows.map((r) => r.percent),
    fixed,
    weights,
  );
  const next = rows.map((r, i) => ({ ...r, percent: values[i] }));
  if (rows.length === 1) return { rows: next, pending: record, draft };
  const allocations = extra.length
    ? next.map((r) => ({
        ...r,
        parentTask: r.parentTask ?? record.parentTask ?? { id: r.id, title: r.title },
      }))
    : next;
  const pending = { ...record, allocations };
  delete pending.task;
  if (extra.length) delete pending.parentTask;
  const nextDraft: FocusAllocationDraft = { fixedTaskIds: [], open: true, ...draft };
  if (extra.length) {
    nextDraft.crossGroup = true;
    nextDraft.addedTaskIds = [...(draft?.addedTaskIds ?? []), ...extra.map((r) => r.id)];
  }
  return { rows: next, pending, draft: nextDraft };
}
