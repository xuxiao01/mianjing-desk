import {
  focusModes,
  focusPresets,
  isFocusMinutes,
  isFocusTaskSnapshot,
  tomatoGrades,
  type FocusRecord,
  type FocusRound,
  type FocusSession,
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

function isRound(value: unknown): value is FocusRound {
  const round = value as Partial<FocusRound> | null;
  return (
    !!round &&
    typeof round.id === 'string' &&
    round.id.length > 0 &&
    isMs(round.elapsedMs) &&
    isTimestampOrNull(round.openedAt) &&
    isTimestampOrNull(round.runningSince)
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

function isRecord(value: unknown): value is FocusRecord {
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
    ((record.status === 'completed' && isReward(record.reward)) ||
      (record.status === 'ended-early' && record.mode === 'countdown' && record.reward === null))
  );
}

function validateTask<T extends FocusRound | FocusRecord>(entry: T): T {
  if (entry.task === undefined || isFocusTaskSnapshot(entry.task)) return entry;
  return { ...entry, task: undefined };
}

function timerKey(owner?: number) {
  return owner === undefined ? sessionKey : 'mianjing.focus-session.cloud.v1.' + owner;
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
      const pending = isRecord(saved.pending) ? validateTask(saved.pending) : null;
      return {
        mode: saved.mode === 'countdown' ? 'countdown' : 'count-up',
        minutes: isFocusMinutes(saved.minutes) ? saved.minutes : initial.minutes,
        round: !pending && isRound(saved.round) ? validateTask(saved.round) : null,
        pending,
        selectedTaskId: typeof saved.selectedTaskId === 'string' ? saved.selectedTaskId : undefined,
      };
    }

    if (owner !== undefined) return initial;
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
  return isRecord(record) && record.id === id ? validateTask(record) : null;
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
