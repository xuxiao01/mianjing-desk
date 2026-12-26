import { it, expect } from 'vitest';
import { currentRows, suggest, type EvidenceSegment } from './focusIntent';
import { emptyFocusSession, storeAccountReview, restoreAccountReview } from './focusStorage';
import type { FocusRecord } from './focusModel';
const single: FocusRecord = {
  id: 'round',
  mode: 'count-up',
  openedAt: 100000,
  endedAt: 3700000,
  elapsedMs: 3600000,
  status: 'completed',
  reward: { grade: 'gold', count: 1 },
  parentTask: { id: 'p', title: '工作' },
  task: { id: 'a', title: '项目' },
};
const missing = { id: 'b', title: '简历', parentTask: { id: 'r', title: '求职' } };
function segment(task: string, ms: number): EvidenceSegment {
  return {
    task,
    ms,
    thread: 'a'.repeat(64),
    receipt: 'b'.repeat(64),
    at: 100000,
    end: 100100,
    count: 1,
    kind: 'learn',
    label: '同目录',
  };
}
it('单项查漏，跨组补选后刷新恢复，原始草稿可直接撤销', () => {
  const evidence = [segment('a', 300), segment('b', 700)];
  expect(currentRows(single)[0].percent).toBe(100);
  const added = suggest(single, undefined, evidence, [missing])!;
  expect(added.rows.map((t) => t.percent)).toEqual([30, 70]);
  expect(added.pending.allocations?.map((t) => t.parentTask?.id)).toEqual(['p', 'r']);
  expect(added.draft?.crossGroup).toBe(true);
  const session = { ...emptyFocusSession(), pending: single };
  storeAccountReview(21, 5, { ...session, pending: added.pending, allocationDraft: added.draft });
  expect(restoreAccountReview(21, 5, session).pending).toEqual(added.pending);
  expect(restoreAccountReview(21, 6, session)).toEqual(session);
  expect(restoreAccountReview(22, 5, session)).toEqual(session);
  expect(single.task?.id).toBe('a');
  expect(single.allocations).toBeUndefined();
});
it('锁定项不动，只纠正选中片段，整数合计一百', () => {
  const record = {
    ...single,
    task: undefined,
    allocations: [
      { id: 'a', title: '开发', percent: 29 },
      { id: 'c', title: '研究', percent: 71 },
    ],
  };
  const draft = { open: true, fixedTaskIds: ['a'] };
  expect(suggest(record, draft, [segment('a', 70)], [])).toBeUndefined();
  const list = [segment('a', 110), segment('c', 30), segment('b', 70)];
  expect(suggest(record, draft, list, [missing])?.rows.map((t) => t.percent)).toEqual([29, 21, 50]);
  list[2].task = 'c';
  expect(suggest(record, draft, list, [missing])?.rows.map((t) => t.percent)).toEqual([29, 71, 0]);
  expect(record.allocations[1].percent).toBe(71);
});
