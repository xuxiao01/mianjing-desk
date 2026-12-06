import { computed, onMounted, onUnmounted, ref, shallowRef, watch, watchEffect } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { queryClient } from '@/app/query-client';
import { identity } from '@/modules/auth/session';
import { personalApi, personalKeys } from '@/modules/personal/api';
import { personalScope, requirePersonalScope } from '@/modules/personal/access';
import { ApiError } from '@/shared/api/http';
import {
  elapsedAt,
  formatClock,
  isFocusMinutes,
  minuteMs,
  tomatoFor,
  type FocusMode,
  type FocusRecord,
  type FocusRound,
  type FocusSession,
  type FocusTaskSnapshot,
} from './focusModel';
import {
  deleteFocusRecord,
  deletedFocusRecord,
  emptyFocusSession,
  focusRecordPrefix,
  readFocusRecord,
  readFocusRecords,
  readFocusSession,
  saveFocusRecord,
  writeFocusSession,
} from './focusStorage';

function readScopedSession(scope: typeof personalScope.value) {
  return scope === null
    ? emptyFocusSession()
    : readFocusSession(scope === 'local' ? undefined : scope);
}

const session = shallowRef(readScopedSession(personalScope.value));
const now = ref(Date.now());
const localRecords = shallowRef<FocusRecord[]>([]);
const lastRecord = shallowRef<FocusRecord | null>(null);
const localReadFailed = ref(false);
const saving = ref(false);
const saveError = ref('');

const running = computed(() => typeof session.value.round?.runningSince === 'number');
const locked = computed(() => !!(session.value.round || session.value.pending));
const roundTask = computed<FocusTaskSnapshot | undefined>(() => {
  const task = session.value.round?.task ?? session.value.pending?.task;
  return task?.id ? { id: task.id, title: task.title } : undefined;
});
const targetMs = computed(() => session.value.minutes * minuteMs);
const currentElapsed = computed(() => {
  const { round, pending } = session.value;
  return round ? elapsedAt(round, now.value) : (pending?.elapsedMs ?? 0);
});
const remaining = computed(() => Math.max(0, targetMs.value - currentElapsed.value));
const time = computed(() =>
  session.value.mode === 'count-up'
    ? formatClock(Math.floor(currentElapsed.value / 1000), true)
    : formatClock(Math.ceil(remaining.value / 1000)),
);
const progress = computed(() =>
  session.value.mode === 'countdown' ? 100 * (1 - remaining.value / targetMs.value) : 0,
);

function updateSession(changes: Partial<FocusSession>) {
  session.value = { ...session.value, ...changes };
  const scope = personalScope.value;
  if (scope !== null) writeFocusSession(session.value, scope === 'local' ? undefined : scope);
}

function reloadLocalRecords() {
  try {
    localRecords.value = readFocusRecords();
    localReadFailed.value = false;
    const lastId = lastRecord.value?.id;
    if (lastId && !localRecords.value.some(({ id }) => id === lastId)) lastRecord.value = null;
  } catch {
    localReadFailed.value = true;
  }
}

async function removeRecord(id: string) {
  const scope = requirePersonalScope();
  if (scope === 'local') {
    deleteFocusRecord(id);
    reloadLocalRecords();
    return;
  }
  const account = identity.value;
  await personalApi.deleteRecord(id);
  if (account !== identity.value) return;
  if (lastRecord.value?.id === id) lastRecord.value = null;
  await queryClient.invalidateQueries({ queryKey: personalKeys.records(scope) });
}

function acceptSavedRecord(record: FocusRecord | typeof deletedFocusRecord) {
  updateSession({ round: null, pending: null });
  lastRecord.value = record === deletedFocusRecord ? null : record;
  if (personalScope.value === 'local') reloadLocalRecords();
}

async function retrySave() {
  const record = session.value.pending;
  const scope = personalScope.value;
  if (!record || scope === null || saving.value) return;
  saveError.value = '';

  if (scope === 'local') {
    try {
      acceptSavedRecord(saveFocusRecord(record));
    } catch {
      saveError.value = '学习记录保存失败，本轮用时已保留。';
    }
    return;
  }

  saving.value = true;
  const account = identity.value;
  const isCurrent = () => identity.value === account;
  try {
    if (record.openedAt === null) throw new Error('本轮缺少开始时间');
    const saved = await personalApi.saveRecord(record.id, {
      openedAt: record.openedAt,
      endedAt: record.endedAt,
      elapsedMs: record.elapsedMs,
      mode: record.mode,
      status: record.status,
      ...(record.task?.id && { task: { id: record.task.id, title: record.task.title } }),
    });
    if (!isCurrent()) return;
    acceptSavedRecord(saved);
    void queryClient.invalidateQueries({ queryKey: personalKeys.records(scope) });
  } catch (failure) {
    if (!isCurrent()) return;
    if (failure instanceof ApiError && failure.status === 410) {
      acceptSavedRecord(deletedFocusRecord);
      saveError.value = '本轮专注记录已删除。';
      void queryClient.invalidateQueries({ queryKey: personalKeys.records(scope) });
    } else {
      saveError.value = '学习记录保存失败，本轮用时已保留。';
    }
  } finally {
    if (isCurrent()) saving.value = false;
  }
}

function discardPending() {
  if (!session.value.pending || saving.value) return;
  updateSession({ pending: null });
  saveError.value = '';
}

function finish(
  round: FocusRound,
  elapsedMs: number,
  endedAt: number,
  status: FocusRecord['status'],
) {
  if (elapsedMs < 1000) {
    updateSession({ round: null });
    return;
  }
  updateSession({
    round: null,
    pending: {
      id: round.id,
      mode: session.value.mode,
      openedAt: round.openedAt,
      endedAt,
      elapsedMs,
      status,
      reward: status === 'completed' ? tomatoFor(elapsedMs) : null,
      ...(round.task ? { task: round.task } : {}),
    },
  });
  void retrySave();
}

function refreshClock(timestamp = Date.now()) {
  now.value = timestamp;
  const { mode, round } = session.value;
  if (mode !== 'countdown' || !round || round.runningSince === null) return;
  const dueAt = round.runningSince + targetMs.value - round.elapsedMs;
  if (timestamp >= dueAt) finish(round, targetMs.value, dueAt, 'completed');
}

function wakeClock() {
  refreshClock();
}

function syncRecords(event: StorageEvent) {
  if (
    personalScope.value === 'local' &&
    (event.key === null || event.key.startsWith(focusRecordPrefix))
  )
    reloadLocalRecords();
}

function restoreClock() {
  const scope = personalScope.value;
  if (scope === null) return;
  const restored = session.value.pending || session.value.round;
  if (scope === 'local' && restored) {
    try {
      const saved = readFocusRecord(restored.id);
      if (saved) acceptSavedRecord(saved);
    } catch {
      // A running round can continue while record storage is unavailable.
    }
  } else if (session.value.pending) {
    void retrySave();
  }
  wakeClock();
}

export function useFocusClock() {
  watch(
    personalScope,
    (scope) => {
      session.value = readScopedSession(scope);
      localRecords.value = [];
      localReadFailed.value = false;
      lastRecord.value = null;
      saving.value = false;
      saveError.value = '';
      if (scope === 'local') reloadLocalRecords();
      restoreClock();
    },
    { flush: 'sync' },
  );

  onMounted(() => {
    session.value = readScopedSession(personalScope.value);
    restoreClock();
    document.addEventListener('visibilitychange', wakeClock);
    window.addEventListener('pageshow', wakeClock);
    window.addEventListener('storage', syncRecords);
  });

  watchEffect((onCleanup) => {
    if (!running.value) return;
    const interval = window.setInterval(wakeClock, 250);
    onCleanup(() => window.clearInterval(interval));
  });

  onUnmounted(() => {
    document.removeEventListener('visibilitychange', wakeClock);
    window.removeEventListener('pageshow', wakeClock);
    window.removeEventListener('storage', syncRecords);
  });
}

function setMode(mode: FocusMode) {
  if (locked.value || session.value.mode === mode) return;
  lastRecord.value = null;
  updateSession({ mode });
}

function setMinutes(minutes: number) {
  if (!locked.value && isFocusMinutes(minutes)) updateSession({ minutes });
}

function selectTask(id: string) {
  if (!locked.value) updateSession({ selectedTaskId: id || undefined });
}

function toggle(task?: FocusTaskSnapshot) {
  if (personalScope.value === null) return;
  const timestamp = Date.now();
  const wasActive = !!session.value.round;
  refreshClock(timestamp);
  if (!wasActive) {
    if (locked.value) return;
    lastRecord.value = null;
    saveError.value = '';
    updateSession({
      round: {
        id: crypto.randomUUID(),
        openedAt: timestamp,
        runningSince: timestamp,
        elapsedMs: 0,
        ...(task ? { task: { id: task.id, title: task.title } } : {}),
      },
    });
    return;
  }

  const { round } = session.value;
  if (!round) return;
  updateSession({
    round: {
      ...round,
      elapsedMs: elapsedAt(round, timestamp),
      runningSince: round.runningSince === null ? timestamp : null,
    },
  });
}

function endRound() {
  const timestamp = Date.now();
  refreshClock(timestamp);
  const { mode, round } = session.value;
  if (!round) return;
  finish(
    round,
    elapsedAt(round, timestamp),
    timestamp,
    mode === 'count-up' ? 'completed' : 'ended-early',
  );
}

export function useFocusTimer() {
  const cloud = computed(() => typeof personalScope.value === 'number');
  const remote = useQuery(
    {
      queryKey: computed(() => personalKeys.records(personalScope.value)),
      queryFn: ({ signal }) => personalApi.records(signal),
      enabled: cloud,
      refetchOnWindowFocus: true,
    },
    queryClient,
  );
  const records = computed(() => (cloud.value ? (remote.data.value ?? []) : localRecords.value));
  const loadingRecords = computed(() => cloud.value && remote.isPending.value);
  const readFailed = computed(() => (cloud.value ? remote.isError.value : localReadFailed.value));

  function reloadRecords() {
    if (cloud.value) return remote.refetch();
    if (personalScope.value === 'local') reloadLocalRecords();
  }

  return {
    session,
    now,
    running,
    locked,
    roundTask,
    currentElapsed,
    time,
    progress,
    records,
    readFailed,
    loadingRecords,
    saving,
    saveError,
    lastRecord,
    setMode,
    setMinutes,
    selectTask,
    toggle,
    endRound,
    retrySave,
    discardPending,
    reloadRecords,
    removeRecord,
    wakeClock,
  };
}
