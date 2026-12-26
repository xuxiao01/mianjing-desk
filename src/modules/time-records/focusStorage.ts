import {
  draftFocusDuration,
  focusModes,
  focusPresets,
  minuteMs,
  isFocusMinutes,
  isFocusTaskSnapshot,
  tomatoGrades,
  type FocusAllocation,
  type FocusAllocationDraft,
  type FocusDurationDraft,
  type FocusRecord,
  type FocusRound,
  type FocusSession,
  type FocusSelection,
  type FocusItem,
  type FocusTaskSnapshot,
  type TomatoReward,
} from './focusModel';

const sessionKey = 'mianjing.focus-session.v1';
const legacyKey = 'mianjing.stopwatch.v1';
export const focusRecordPrefix = 'mianjing.focus-record.v1.';
export const deletedFocusRecord = 'deleted';
type StoredFocusRecord = FocusRecord | typeof deletedFocusRecord;

function parseObject(raw: string | null): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(raw ?? 'null');
    return data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isTimestamp(value: unknown): value is number {
  return isMs(value) && value <= 8_640_000_000_000_000;
}

function isTimestampOrNull(value: unknown): value is number | null {
  return value === null || isTimestamp(value);
}

function isItem(value: unknown): value is FocusItem {
  if (!isFocusTaskSnapshot(value)) return false;
  const parent = (value as FocusItem).parentTask;
  return parent === undefined || isFocusTaskSnapshot(parent);
}

function uniqueTasks(value: unknown): value is FocusItem[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.every(isItem) &&
    value.every((item) => !!item.parentTask === !!value[0].parentTask) &&
    new Set(value.map(({ id }) => id)).size === value.length
  );
}

function isFocusAllocation(task: FocusTaskSnapshot): task is FocusAllocation {
  const { percent } = task as Partial<FocusAllocation>;
  return typeof percent === 'number' && Number.isInteger(percent) && percent >= 0 && percent <= 100;
}

function isFocusRound(value: unknown): value is FocusRound {
  const round = value as Partial<FocusRound> | null;
  return (
    !!round &&
    typeof round.id === 'string' &&
    round.id.length > 0 &&
    isMs(round.elapsedMs) &&
    isTimestampOrNull(round.openedAt) &&
    isTimestampOrNull(round.runningSince) &&
    (round.tasks === undefined || uniqueTasks(round.tasks))
  );
}

function isReward(value: unknown): value is TomatoReward {
  const reward = value as Partial<TomatoReward> | null;
  return (
    !!reward &&
    tomatoGrades.some((grade) => grade === reward.grade) &&
    (reward.count === 1 || (reward.count === 0.5 && reward.grade === 'regular'))
  );
}

function isFocusRecord(value: unknown): value is FocusRecord {
  const record = value as Partial<FocusRecord> | null;
  return (
    !!record &&
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    focusModes.some((mode) => mode === record.mode) &&
    isTimestampOrNull(record.openedAt) &&
    isTimestamp(record.endedAt) &&
    isMs(record.elapsedMs) &&
    record.elapsedMs > 0 &&
    (record.allocations === undefined ||
      (uniqueTasks(record.allocations) &&
        record.allocations.every(isFocusAllocation) &&
        record.allocations.reduce((sum, { percent }) => sum + percent, 0) === 100)) &&
    ((record.status === 'completed' && isReward(record.reward)) ||
      (record.status === 'ended-early' && record.mode === 'countdown' && record.reward === null))
  );
}

function taskIds(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0))]
    : [];
}

function readAllocationDraft(value: unknown, pending: FocusRecord): FocusAllocationDraft {
  const draft = value as Partial<FocusAllocationDraft> | null;
  const ids = taskIds(draft?.addedTaskIds);
  const rows = pending.allocations ?? [];
  const validAdditions =
    (pending.parentTask || rows[0]?.parentTask) &&
    ids.length &&
    ids.length < rows.length &&
    ids.every((id, index) => rows[rows.length - ids.length + index].id === id);
  return {
    open: draft?.open !== false,
    ...(validAdditions && { addedTaskIds: ids }),
    ...(validAdditions && draft?.crossGroup === true && { crossGroup: true as const }),
    ...(Array.isArray(draft?.corrections) && {
      corrections: draft.corrections.filter(
        (c) =>
          c &&
          rows.some((t) => t.id === c.taskId) &&
          [c.thread, c.receipt].every((v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)),
      ),
    }),
    fixedTaskIds: taskIds(draft?.fixedTaskIds).filter((id) =>
      pending.allocations?.some((task) => task.id === id),
    ),
  };
}

function readDurationDraft(
  value: unknown,
  hasAllocations: boolean,
  elapsedMs: number,
): FocusDurationDraft | undefined {
  const draft = value as (Partial<FocusDurationDraft> & { seconds?: unknown }) | null;
  if (typeof draft?.minutes !== 'string') return undefined;
  const state = hasAllocations ? {} : { open: draft.open !== false };
  if (typeof draft.hours === 'string') {
    return {
      hours: draft.hours,
      minutes: draft.minutes,
      ...state,
      ...(isMs(draft.legacyElapsedMs) &&
        draft.legacyElapsedMs >= 1000 && { legacyElapsedMs: draft.legacyElapsedMs }),
    };
  }
  if (typeof draft.seconds !== 'string') return undefined;
  const oldMs = Number(draft.minutes) * minuteMs + Number(draft.seconds) * 1000;
  if (
    !/^\d+$/.test(draft.minutes) ||
    !/^\d+$/.test(draft.seconds) ||
    Number(draft.seconds) >= 60 ||
    !isMs(oldMs) ||
    oldMs < 1000
  ) {
    return { hours: '', minutes: '', ...state };
  }
  const unchanged = oldMs === Math.floor(elapsedMs / 1000) * 1000;
  return {
    ...draftFocusDuration(unchanged ? elapsedMs : oldMs),
    ...state,
    ...(!unchanged && { legacyElapsedMs: oldMs }),
  };
}

function validateTask<T extends FocusRound | FocusRecord>(entry: T): T {
  const task =
    entry.task === undefined ||
    isFocusTaskSnapshot(entry.task) ||
    (entry.task?.id === null && typeof entry.task.title === 'string')
      ? entry.task
      : undefined;
  const parentTask = isFocusTaskSnapshot(entry.parentTask) ? entry.parentTask : undefined;
  if (task === entry.task && parentTask === entry.parentTask) return entry;
  return { ...entry, task, parentTask };
}

// Only restore review edits after the server confirms the same account, round and revision.
const reviewKey = (owner: number) => 'mianjing.focus-review.v1.' + owner;

export function storeAccountReview(owner: number, revision: number, session: FocusSession) {
  try {
    const { pending, durationDraft, allocationDraft } = session;
    if (!pending) sessionStorage.removeItem(reviewKey(owner));
    else
      sessionStorage.setItem(
        reviewKey(owner),
        JSON.stringify({
          revision,
          roundId: pending.id,
          correctedFrom: session.correctedFrom,
          allocations: pending.allocations,
          durationDraft,
          allocationDraft,
        }),
      );
  } catch {
    // Storage may be disabled. The live draft is still available.
  }
}

export function restoreAccountReview(
  owner: number,
  revision: number,
  session: FocusSession,
): FocusSession {
  const pending = session.pending;
  if (!pending) return session;
  try {
    const saved = parseObject(sessionStorage.getItem(reviewKey(owner)));
    if (saved?.roundId !== pending.id || saved.revision !== revision) return session;
    if (
      typeof saved.correctedFrom === 'number' &&
      Number.isSafeInteger(saved.correctedFrom) &&
      pending.openedAt &&
      Math.abs(saved.correctedFrom - pending.openedAt) <= 86400000
    )
      session = { ...session, correctedFrom: saved.correctedFrom };
    const rows = saved.allocations;
    const durationDraft = session.durationDraft
      ? (readDurationDraft(saved.durationDraft, !!rows, pending.elapsedMs) ?? session.durationDraft)
      : undefined;
    if (rows === undefined) return { ...session, durationDraft };
    const crossGroup =
      (saved.allocationDraft as FocusAllocationDraft | undefined)?.crossGroup === true;
    const record = {
      ...pending,
      ...(crossGroup && { parentTask: undefined }),
      task: undefined,
      allocations: rows,
    };
    if (!isFocusRecord(record) || !record.allocations) return session;
    const draft = readAllocationDraft(saved.allocationDraft, record);
    const original = pending.allocations ?? (pending.task ? [pending.task] : []);
    if (
      !original.length ||
      original.length + (draft.addedTaskIds?.length ?? 0) !== record.allocations.length ||
      original.some(({ id }, i) => record.allocations?.[i].id !== id)
    )
      return session;
    return { ...session, pending: record, allocationDraft: draft, durationDraft };
  } catch {
    return session;
  }
}

function timerKey(owner?: number) {
  return owner === undefined ? sessionKey : 'mianjing.focus-session.cloud.v1.' + owner;
}

const selectionKey = 'mianjing.focus-selection.v1';

function readSelection(saved: Record<string, unknown> | null): FocusSelection {
  if (!saved || !['single', 'multi'].includes(String(saved.selectionMode))) return {};
  return {
    selectionMode: saved.selectionMode === 'multi' ? 'multi' : 'single',
    selectedParentIds: taskIds(saved.selectedParentIds),
    multiExcludedSubtaskIds: taskIds(saved.multiExcludedSubtaskIds),
  };
}

export function rememberSelection(selection: FocusSelection) {
  try {
    localStorage.setItem(selectionKey, JSON.stringify(selection));
  } catch {
    // The session still holds the selection when storage is unavailable.
  }
}

export function writeFocusSession(session: FocusSession, owner?: number) {
  try {
    sessionStorage.setItem(timerKey(owner), JSON.stringify(session));
  } catch {
    // The timer remains available within the current page lifecycle.
  }
}

export function emptyFocusSession(): FocusSession {
  return {
    mode: 'count-up',
    minutes: focusPresets[0],
    round: null,
    pending: null,
  };
}

export function readFocusSession(owner?: number): FocusSession {
  const initial = emptyFocusSession();
  try {
    const raw = sessionStorage.getItem(timerKey(owner));
    if (raw !== null) {
      const saved = parseObject(raw);
      if (!saved) return initial;
      const pending = isFocusRecord(saved.pending) ? validateTask(saved.pending) : null;
      return {
        mode: saved.mode === 'countdown' ? 'countdown' : 'count-up',
        minutes: isFocusMinutes(saved.minutes) ? saved.minutes : initial.minutes,
        round: !pending && isFocusRound(saved.round) ? validateTask(saved.round) : null,
        pending,
        ...readSelection(saved),
        selectedTaskId: typeof saved.selectedTaskId === 'string' ? saved.selectedTaskId : undefined,
        ...(saved.excludedSubtaskIds !== undefined && {
          excludedSubtaskIds: taskIds(saved.excludedSubtaskIds),
        }),
        ...(pending?.allocations && {
          allocationDraft: readAllocationDraft(saved.allocationDraft, pending),
        }),
        ...(pending && {
          durationDraft: readDurationDraft(
            saved.durationDraft,
            !!pending.allocations,
            pending.elapsedMs,
          ),
          ...(saved.submitted === true && { submitted: true }),
        }),
      };
    }

    if (owner !== undefined) return initial;
    Object.assign(initial, readSelection(parseObject(localStorage.getItem(selectionKey))));
    const old = parseObject(sessionStorage.getItem(legacyKey));
    if (!old || !isMs(old.elapsedMs) || !isTimestampOrNull(old.startedAt)) return initial;
    if (old.elapsedMs === 0 && old.startedAt === null) return initial;

    initial.round = {
      id: crypto.randomUUID(),
      // The old timer only stored the start of the current running segment.
      openedAt: old.elapsedMs === 0 ? old.startedAt : null,
      elapsedMs: old.elapsedMs,
      runningSince: old.startedAt,
    };
    writeFocusSession(initial);
  } catch {
    // A blocked session store falls back to in-memory state.
  }
  return initial;
}

export function readFocusRecord(id: string): StoredFocusRecord | null {
  const raw = localStorage.getItem(focusRecordPrefix + id);
  if (raw === deletedFocusRecord) return deletedFocusRecord;
  const record = parseObject(raw);
  return isFocusRecord(record) && record.id === id ? validateTask(record) : null;
}

export function saveFocusRecord(record: FocusRecord): StoredFocusRecord {
  const existing = readFocusRecord(record.id);
  if (existing) return existing;
  localStorage.setItem(focusRecordPrefix + record.id, JSON.stringify(record));
  return record;
}

export function deleteFocusRecord(id: string) {
  // Keep the ID so a stale timer session cannot save this round again.
  localStorage.setItem(focusRecordPrefix + id, deletedFocusRecord);
}

export function readFocusRecords(): FocusRecord[] {
  const records: FocusRecord[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(focusRecordPrefix)) {
      const record = readFocusRecord(key.slice(focusRecordPrefix.length));
      if (record && record !== deletedFocusRecord) records.push(record);
    }
  }
  return records.sort((a, b) => b.endedAt - a.endedAt);
}
