import { analysisJob, attributionEnabled } from './focusAnalysis';
import { computed, onMounted, onUnmounted, ref, shallowRef, watch, watchEffect } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { queryClient } from '@/app/query-client';
import { identity } from '@/modules/auth/session';
import { personalApi, personalKeys, type FocusHistoryResponse } from '@/modules/personal/api';
import { personalScope, requirePersonalScope } from '@/modules/personal/access';
import { focusAccountApi, type AccountFocusSnapshot, type FocusAction } from './focusAccount';
import { readTask, type FocusTask } from './focusTasks';
import { ApiError } from '@/shared/api/http';
import {
  averageFocusShares,
  changeFocusShare,
  remainingFocusShare,
  removeFocusShare,
  splitByWeight,
} from './focusAllocation';
import {
  draftFocusDuration,
  elapsedAt,
  formatClock,
  isFocusMinutes,
  minuteMs,
  resolveFocusDuration,
  tomatoFor,
  type FocusDurationDraft,
  type FocusMode,
  type FocusItem,
  type FocusSelection,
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
  rememberSelection,
  storeAccountReview,
  restoreAccountReview,
  saveFocusRecord,
  writeFocusSession,
} from './focusStorage';

function readScopedSession(scope: typeof personalScope.value) {
  return scope === 'local' ? readFocusSession() : emptyFocusSession();
}

const session = shallowRef(readScopedSession(personalScope.value));
const now = ref(Date.now());
const localRecords = shallowRef<FocusRecord[]>([]);
const lastRecord = shallowRef<FocusRecord | null>(null);
const localReadFailed = ref(false);
const saving = ref(false);
const saveError = ref('');

// Only completed actions publish feedback. Restoring a session must stay silent.
type FocusActionResult =
  | { type: 'start' | 'pause' | 'resume' | 'discard' | 'defer' }
  | { type: 'saved'; record: FocusRecord }
  | { type: 'error'; reason: string };
const actionResult = shallowRef<FocusActionResult>();

const cloud = computed(() => typeof personalScope.value === 'number');
const accountStatus = ref<'loading' | 'ready' | 'offline'>('loading');
const accountBusy = ref(false);
const accountMessage = ref('');
const statsTimeZone = computed(() => (cloud.value ? 'Asia/Shanghai' : undefined));
const controlsBlocked = computed(
  () => cloud.value && (accountStatus.value !== 'ready' || accountBusy.value),
);
const versionedHistory = ref(false);
let accountSnapshot: AccountFocusSnapshot | undefined;
let anchor: { server: number; monotonic: number } | undefined;
let activeRead: AbortController | undefined;
let channel: BroadcastChannel | undefined;
const channelName = 'mianjing.focus.account.v1';
let accountGeneration = 0;

function resetAccount() {
  analysisJob.value = null;
  accountGeneration++;
  actionResult.value = undefined;
  activeRead?.abort();
  activeRead = undefined;
  draftDirty = false;
  accountSnapshot = undefined;
  versionedHistory.value = false;
  anchor = undefined;
  accountStatus.value = 'loading';
  accountBusy.value = false;
  accountMessage.value = '';
}

// The list owns its revision. A status response alone must never mark a
// failed or in-flight fetch as current, even when the session has not changed.
function checkHistory(snapshot: AccountFocusSnapshot) {
  const key = personalKeys.records(personalScope.value);
  const state = queryClient.getQueryState<FocusHistoryResponse>(key);
  const cached = state?.data;
  const versioned = typeof snapshot.recordsRevision === 'string';
  const fallback = versionedHistory.value && !versioned;
  versionedHistory.value = versioned;
  if (!state || state.fetchStatus !== 'idle' || (state.isInvalidated && state.status !== 'error'))
    return;
  if (
    fallback ||
    (versioned && (Array.isArray(cached) || cached?.recordsRevision !== snapshot.recordsRevision))
  ) {
    void queryClient.invalidateQueries({ queryKey: key }, { cancelRefetch: false });
  }
}

function applyAccountSnapshot(snapshot: AccountFocusSnapshot, openReview = false) {
  const previous = accountSnapshot;
  if (previous && snapshot.revision < previous.revision) return;
  anchor = { server: snapshot.serverNow, monotonic: performance.now() };
  accountStatus.value = 'ready';
  now.value = snapshot.serverNow;
  if (!attributionEnabled || !snapshot.pending) analysisJob.value = null;
  else if (snapshot.attribution !== undefined) analysisJob.value = snapshot.attribution;
  checkHistory(snapshot);
  if (previous?.revision === snapshot.revision) return;
  accountSnapshot = snapshot;
  const keepDraft = !!snapshot.pending && snapshot.pending.id === session.value.pending?.id;
  openReview ||= previous?.phase === 'running' && !!snapshot.pending && !snapshot.editableDuration;
  session.value = {
    mode: snapshot.mode,
    minutes: snapshot.minutes,
    selectionMode: snapshot.selectionMode,
    selectedParentIds: snapshot.selectedParentIds,
    multiExcludedSubtaskIds: snapshot.multiExcludedSubtaskIds,
    selectedTaskId: snapshot.selectedTaskId ?? undefined,
    excludedSubtaskIds: snapshot.excludedSubtaskIds,
    round: snapshot.round,
    correctedFrom: keepDraft ? session.value.correctedFrom : undefined,
    pending: keepDraft ? session.value.pending : snapshot.pending,
    durationDraft: keepDraft
      ? session.value.durationDraft
      : snapshot.pending && snapshot.editableDuration
        ? {
            ...draftFocusDuration(snapshot.pending.elapsedMs),
            open: openReview && !snapshot.pending.allocations,
          }
        : undefined,
    allocationDraft: keepDraft
      ? session.value.allocationDraft
      : snapshot.pending?.allocations
        ? { fixedTaskIds: [], open: openReview }
        : undefined,
  };
  const owner = personalScope.value;
  if (!keepDraft && typeof owner === 'number') {
    if (snapshot.pending)
      session.value = restoreAccountReview(owner, snapshot.revision, session.value);
    else storeAccountReview(owner, snapshot.revision, session.value);
  }
  if (!versionedHistory.value && (previous?.round || previous?.pending))
    void queryClient.invalidateQueries({ queryKey: personalKeys.records(personalScope.value) });
  if (!keepDraft) saveError.value = '';
}

async function refreshAccount() {
  const scope = personalScope.value;
  if (typeof scope !== 'number' || activeRead || accountBusy.value) return;
  const account = identity.value;
  const read = new AbortController();
  activeRead = read;
  try {
    const snapshot = await focusAccountApi.status(read.signal);
    if (!read.signal.aborted && identity.value === account) applyAccountSnapshot(snapshot);
  } catch {
    if (!read.signal.aborted && identity.value === account) accountStatus.value = 'offline';
  } finally {
    if (activeRead === read) activeRead = undefined;
  }
}

async function accountAction(input: FocusAction) {
  const generation = accountGeneration;
  if (!cloud.value || controlsBlocked.value || !accountSnapshot) return false;
  activeRead?.abort();
  activeRead = undefined;
  accountBusy.value = true;
  accountMessage.value = '';
  try {
    const result = await focusAccountApi.send(input, accountSnapshot.revision);
    if (generation !== accountGeneration) return false;
    applyAccountSnapshot(result.session, input.action === 'finish');
    if (result.record) {
      lastRecord.value = result.record;
      actionResult.value = { type: 'saved', record: result.record };
      if (!versionedHistory.value)
        void queryClient.invalidateQueries({ queryKey: personalKeys.records(personalScope.value) });
    } else if (
      input.action === 'start' ||
      input.action === 'pause' ||
      input.action === 'resume' ||
      input.action === 'discard'
    ) {
      if (input.action === 'start') lastRecord.value = null;
      actionResult.value = { type: input.action };
    }
    channel?.postMessage('refresh');
    return true;
  } catch (error) {
    if (generation !== accountGeneration) return false;
    accountMessage.value = error instanceof Error ? error.message : '计时操作失败，请重试';
    if (input.action !== 'save') {
      actionResult.value = { type: 'error', reason: accountMessage.value };
    }
    accountBusy.value = false;
    if (error instanceof ApiError && error.status === 409) await refreshAccount();
    else if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) {
      accountStatus.value = 'offline';
      void refreshAccount();
    }
    return false;
  } finally {
    if (generation === accountGeneration) accountBusy.value = false;
  }
}

const running = computed(() => typeof session.value.round?.runningSince === 'number');
const locked = computed(() => !!(session.value.round || session.value.pending));
const roundTask = computed<FocusTaskSnapshot | undefined>(() => {
  const task = session.value.round?.task ?? session.value.pending?.task;
  return task?.id ? { id: task.id, title: task.title } : undefined;
});
const roundTasks = computed<FocusItem[]>(() => {
  const { round, pending } = session.value;
  return round?.tasks ?? pending?.allocations ?? (roundTask.value ? [roundTask.value] : []);
});
const roundParent = computed(
  () => session.value.round?.parentTask ?? session.value.pending?.parentTask,
);
const roundParents = computed(() => {
  const parents = new Map<string, FocusTaskSnapshot>();
  if (roundParent.value) parents.set(roundParent.value.id, roundParent.value);
  for (const { parentTask } of roundTasks.value) {
    if (parentTask) parents.set(parentTask.id, parentTask);
  }
  return parents;
});
const allocations = computed(() => session.value.pending?.allocations ?? []);
const allocationDraft = computed(() => session.value.allocationDraft);
const durationDraft = computed(() => session.value.durationDraft);
const reviewOpen = computed(
  () => allocationDraft.value?.open ?? durationDraft.value?.open ?? false,
);
const reviewLocked = computed(
  () => saving.value || controlsBlocked.value || !!session.value.submitted,
);
const reviewDuration = computed(() => {
  const pending = session.value.pending;
  if (pending && durationDraft.value && !session.value.submitted)
    return resolveFocusDuration(durationDraft.value, pending.elapsedMs);
  return undefined;
});
const reviewRecord = computed(() => {
  const pending = session.value.pending;
  if (!pending || !reviewDuration.value) return pending;
  const { elapsedMs } = reviewDuration.value;
  if (elapsedMs === null) return null;
  return {
    ...pending,
    elapsedMs,
    reward: pending.status === 'completed' ? tomatoFor(elapsedMs) : null,
  };
});
const reviewRange = computed(() => {
  const record = reviewRecord.value,
    pending = session.value.pending;
  if (!record || !pending?.openedAt || !cloud.value) return null;
  const changed =
    session.value.correctedFrom !== undefined || record.elapsedMs !== pending.elapsedMs;
  const fromMs = session.value.correctedFrom ?? pending.openedAt;
  const toMs = changed ? fromMs + record.elapsedMs : record.endedAt;
  return { fromMs, toMs, changed };
});
function setRange(fromMs: number, toMs: number) {
  const record = reviewRecord.value;
  if (
    !record ||
    reviewLocked.value ||
    !Number.isSafeInteger(fromMs) ||
    !Number.isSafeInteger(toMs) ||
    toMs - fromMs < 1000
  )
    return;
  const elapsedMs = durationDraft.value ? toMs - fromMs : record.elapsedMs;
  updateSession({
    correctedFrom: fromMs,
    durationDraft: durationDraft.value
      ? { ...durationDraft.value, ...draftFocusDuration(elapsedMs), legacyElapsedMs: elapsedMs }
      : undefined,
  });
}
function applyShares(values: number[], lockedIds?: string[]) {
  const draft = allocationDraft.value;
  if (
    !draft ||
    reviewLocked.value ||
    values.length !== allocations.value.length ||
    values.some((v) => !Number.isInteger(v) || v < 0) ||
    values.reduce((a, b) => a + b, 0) !== 100
  )
    return;
  setPercentages(values);
  if (lockedIds) updateSession({ allocationDraft: { ...draft, fixedTaskIds: [...lockedIds] } });
}
const percentages = computed(() => allocations.value.map(({ percent }) => percent));
const fixedShares = computed(() => {
  const ids = allocationDraft.value?.fixedTaskIds ?? [];
  return new Set(ids.map((id) => allocations.value.findIndex((task) => task.id === id)));
});
const remainingShare = computed(() => remainingFocusShare(percentages.value, fixedShares.value));
const adjustableShares = computed(() => allocations.value.length - fixedShares.value.size);
const canAdjustShares = computed(
  () => !reviewLocked.value && adjustableShares.value > 1 && remainingShare.value > 0,
);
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

let draftDirty = false;
function updateSession(changes: Partial<FocusSession>, preview = false) {
  session.value = { ...session.value, ...changes };
  draftDirty = true;
  if (!preview) flushDraft();
}

function flushDraft() {
  if (!draftDirty) return;
  draftDirty = false;
  const scope = personalScope.value;
  if (scope === 'local') writeFocusSession(session.value);
  else if (typeof scope === 'number' && accountSnapshot && session.value.pending)
    storeAccountReview(scope, accountSnapshot.revision, session.value);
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
  channel?.postMessage('refresh');
  await queryClient.invalidateQueries({ queryKey: personalKeys.records(scope) });
}

function clearPending() {
  updateSession({
    round: null,
    pending: null,
    allocationDraft: undefined,
    durationDraft: undefined,
    submitted: undefined,
  });
}

function acceptSavedRecord(record: FocusRecord | typeof deletedFocusRecord) {
  clearPending();
  lastRecord.value = record === deletedFocusRecord ? null : record;
  if (personalScope.value === 'local') reloadLocalRecords();
}

function reportSaveFailure(detail = '学习记录保存失败，本轮用时已保留。') {
  saveError.value = detail;
  actionResult.value = { type: 'error', reason: '保存失败，本轮用时已保留，请重试' };
}

async function retrySave() {
  const record = reviewRecord.value;
  const scope = personalScope.value;
  if (!record || scope === null || saving.value) return;
  const additions = allocationDraft.value?.addedTaskIds;
  saveError.value = '';
  if (typeof scope === 'number') {
    if (controlsBlocked.value) return;
    const account = identity.value;
    saving.value = true;
    try {
      const completed = await accountAction({
        action: 'save',
        roundId: record.id,
        ...(reviewRange.value?.changed && {
          fromMs: reviewRange.value.fromMs,
          toMs: reviewRange.value.toMs,
        }),
        elapsedMs: record.elapsedMs,
        ...(record.allocations?.[0]?.parentTask
          ? { taskShares: record.allocations.map(({ id, percent }) => ({ id, percent })) }
          : { shares: record.allocations?.map(({ percent }) => percent) }),
        ...(additions?.length && {
          additionalTaskIds: additions,
          crossGroup: allocationDraft.value?.crossGroup,
        }),
        ...(attributionEnabled && allocationDraft.value?.corrections?.length
          ? { corrections: allocationDraft.value.corrections }
          : {}),
      });
      if (!completed && identity.value === account) {
        if (session.value.pending?.id !== record.id) {
          actionResult.value = { type: 'error', reason: accountMessage.value || '计时状态已变化' };
          return;
        }
        if (additions?.length)
          void queryClient.invalidateQueries({ queryKey: personalKeys.tasks(scope) });
        reportSaveFailure(accountMessage.value || undefined);
      }
    } finally {
      if (identity.value === account) saving.value = false;
    }
    return;
  }
  try {
    if (!session.value.submitted) {
      if (
        additions?.some((id) => {
          const task = readTask(id);
          const parent =
            record.parentTask ?? record.allocations?.find((row) => row.id === id)?.parentTask;
          return !task || !parent || task.completedAt !== null || task.parentId !== parent.id;
        })
      ) {
        saveError.value = '补选的子任务已不可用，请撤销后重新选择';
        actionResult.value = { type: 'error', reason: saveError.value };
        return;
      }
      updateSession({ pending: record, submitted: true });
    }
    const saved = saveFocusRecord(record);
    acceptSavedRecord(saved);
    if (saved !== deletedFocusRecord) actionResult.value = { type: 'saved', record: saved };
  } catch {
    reportSaveFailure();
  }
}

function discardPending() {
  if (!session.value.pending || saving.value) return;
  if (cloud.value) return accountAction({ action: 'discard', roundId: session.value.pending.id });
  clearPending();
  saveError.value = '';
  actionResult.value = { type: 'discard' };
}

export function openAnalysisReview(roundId: string) {
  if (session.value.pending?.id === roundId) setReviewOpen(true);
}

function setReviewOpen(open: boolean) {
  if (saving.value) return;
  if (!open && reviewOpen.value) actionResult.value = { type: 'defer' };
  if (allocationDraft.value) {
    updateSession({ allocationDraft: { ...allocationDraft.value, open } });
  } else if (durationDraft.value) {
    updateSession({ durationDraft: { ...durationDraft.value, open } });
  }
}

function setReviewDuration(values: Partial<Pick<FocusDurationDraft, 'hours' | 'minutes'>>) {
  if (!durationDraft.value || reviewLocked.value) return;
  updateSession({ durationDraft: { ...durationDraft.value, ...values } });
}

function addReviewTask(task: FocusTask) {
  const pending = session.value.pending;
  if (
    !pending ||
    reviewLocked.value ||
    !task.parentId ||
    !roundParents.value.has(task.parentId) ||
    task.completedAt !== null ||
    roundTasks.value.some(({ id }) => id === task.id)
  )
    return;
  const original =
    pending.allocations ??
    (pending.task?.id ? [{ id: pending.task.id, title: pending.task.title, percent: 100 }] : []);
  if (!original.length || original.length >= 1000) return;
  const draft = allocationDraft.value;
  const rest = { ...pending };
  delete rest.task;
  saveError.value = '';
  updateSession({
    pending: {
      ...rest,
      allocations: [
        ...original,
        {
          id: task.id,
          title: task.title,
          percent: 0,
          ...(!pending.parentTask && { parentTask: roundParents.value.get(task.parentId) }),
        },
      ],
    },
    allocationDraft: {
      ...draft,
      open: true,
      fixedTaskIds: draft?.fixedTaskIds ?? [],
      addedTaskIds: [...(draft?.addedTaskIds ?? []), task.id],
    },
  });
}

function removeReviewTask(id: string) {
  const pending = session.value.pending;
  const draft = allocationDraft.value;
  if (reviewLocked.value || !pending?.allocations || !draft?.addedTaskIds?.includes(id)) return;
  const remaining = removeFocusShare(pending.allocations, id, draft.fixedTaskIds);
  if (!remaining) {
    saveError.value = '请先解锁其他任务，以便接收撤销后释放的时长。';
    return;
  }
  saveError.value = '';
  if (remaining.length === 1) {
    const { id, title } = remaining[0];
    const rest = { ...pending };
    delete rest.allocations;
    updateSession({
      pending: {
        ...rest,
        task: { id, title },
        ...(draft.crossGroup &&
          remaining[0].parentTask?.id !== id && { parentTask: remaining[0].parentTask }),
      },
      allocationDraft: undefined,
      durationDraft: durationDraft.value && { ...durationDraft.value, open: true },
    });
    return;
  }
  const revert =
    draft.crossGroup && draft.addedTaskIds.length === 1 && session.value.selectionMode !== 'multi';
  updateSession({
    pending: revert
      ? {
          ...pending,
          parentTask: remaining[0].parentTask,
          allocations: remaining.map(({ id, title, percent }) => ({ id, title, percent })),
        }
      : { ...pending, allocations: remaining },
    allocationDraft: {
      ...draft,
      fixedTaskIds: draft.fixedTaskIds.filter((key) => key !== id),
      crossGroup: revert ? undefined : draft.crossGroup,
      corrections: draft.corrections?.filter((c) => c.taskId !== id),
      addedTaskIds: draft.addedTaskIds.filter((key) => key !== id),
    },
  });
}

function changePercent(index: number, value: number, weights?: readonly number[], preview = false) {
  const current = percentages.value;
  if (!canAdjustShares.value || fixedShares.value.has(index)) return;
  if (!Number.isInteger(value) || value < 0 || value > remainingShare.value) return;
  if (current[index] !== undefined && current[index] !== value) {
    setPercentages(changeFocusShare(current, index, value, fixedShares.value, weights), preview);
  }
}

function setPercentages(values: number[], preview = false) {
  const pending = session.value.pending;
  if (!pending) return;
  updateSession(
    {
      pending: {
        ...pending,
        allocations: allocations.value.map((task, index) => ({ ...task, percent: values[index] })),
      },
    },
    preview,
  );
}

function fixShare(index: number) {
  const draft = allocationDraft.value;
  const task = allocations.value[index];
  if (!draft || !task || !canAdjustShares.value || fixedShares.value.has(index)) return false;
  updateSession({ allocationDraft: { ...draft, fixedTaskIds: [...draft.fixedTaskIds, task.id] } });
  return true;
}

function unfixShare(id: string) {
  const draft = allocationDraft.value;
  if (!draft || reviewLocked.value) return;
  updateSession({
    allocationDraft: {
      ...draft,
      fixedTaskIds: draft.fixedTaskIds.filter((taskId) => taskId !== id),
    },
  });
}

function averagePercentages() {
  if (canAdjustShares.value)
    setPercentages(averageFocusShares(percentages.value, fixedShares.value));
}

function finish(
  round: FocusRound,
  elapsedMs: number,
  endedAt: number,
  status: FocusRecord['status'],
  confirmDuration = false,
) {
  if (elapsedMs < 1000) {
    updateSession({ round: null });
    return;
  }
  const tasks = round.tasks;
  const shares = tasks
    ? splitByWeight(
        100,
        tasks.map(() => 1),
      )
    : [];
  updateSession({
    round: null,
    allocationDraft: tasks ? { open: true, fixedTaskIds: [] } : undefined,
    durationDraft: confirmDuration
      ? { ...draftFocusDuration(elapsedMs), ...(!tasks && { open: true }) }
      : undefined,
    pending: {
      id: round.id,
      mode: session.value.mode,
      openedAt: round.openedAt,
      endedAt,
      elapsedMs,
      status,
      reward: status === 'completed' ? tomatoFor(elapsedMs) : null,
      ...(round.task ? { task: round.task } : {}),
      ...(round.parentTask && { parentTask: round.parentTask }),
      ...(tasks && {
        allocations: tasks.map((task, index) => ({ ...task, percent: shares[index] })),
      }),
    },
  });
  if (!tasks && !confirmDuration) void retrySave();
}

function refreshClock(timestamp = Date.now()) {
  if (cloud.value) {
    now.value = anchor
      ? anchor.server + Math.max(0, performance.now() - anchor.monotonic)
      : timestamp;
    return;
  }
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
  }
  if (typeof scope === 'number') void refreshAccount();
  wakeClock();
}

export function useFocusClock() {
  watch(
    personalScope,
    (scope) => {
      resetAccount();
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

  let poll: number | undefined;
  function refreshView() {
    wakeClock();
    void refreshAccount();
  }
  const idle = computed(() => !session.value.round && !session.value.pending);
  function schedulePoll() {
    window.clearTimeout(poll);
    if (!cloud.value) return;
    poll = window.setTimeout(
      () => {
        refreshView();
        schedulePoll();
      },
      document.hidden ? 15_000 : idle.value ? 10_000 : 3_000,
    );
  }

  watch([cloud, idle], schedulePoll);
  function visibilityChanged() {
    if (document.hidden) flushDraft();
    else refreshView();
    schedulePoll();
  }

  onMounted(() => {
    resetAccount();
    session.value = readScopedSession(personalScope.value);
    restoreClock();
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('pageshow', refreshView);
    window.addEventListener('pagehide', flushDraft);
    window.addEventListener('blur', flushDraft);
    window.addEventListener('online', refreshView);
    window.addEventListener('storage', syncRecords);
    if (typeof window.BroadcastChannel === 'function') {
      channel = new window.BroadcastChannel(channelName);
      channel.onmessage = refreshView;
    }
    schedulePoll();
  });

  watchEffect((onCleanup) => {
    if (!running.value) return;
    const interval = window.setInterval(wakeClock, 250);
    onCleanup(() => window.clearInterval(interval));
  });

  onUnmounted(() => {
    flushDraft();
    window.removeEventListener('pagehide', flushDraft);
    window.removeEventListener('blur', flushDraft);
    resetAccount();
    window.clearTimeout(poll);
    channel?.close();
    channel = undefined;
    document.removeEventListener('visibilitychange', visibilityChanged);
    window.removeEventListener('pageshow', refreshView);
    window.removeEventListener('online', refreshView);
    window.removeEventListener('storage', syncRecords);
  });
}

function setMode(mode: FocusMode) {
  if (locked.value || session.value.mode === mode) return;
  if (cloud.value) return void accountAction({ action: 'configure', mode });
  lastRecord.value = null;
  updateSession({ mode });
}

function setMinutes(minutes: number) {
  if (locked.value || !isFocusMinutes(minutes)) return;
  if (cloud.value) return void accountAction({ action: 'configure', minutes });
  updateSession({ minutes });
}

function configureSelection(change: FocusSelection) {
  if (locked.value || controlsBlocked.value) return;
  if (cloud.value) return void accountAction({ action: 'configure', ...change });
  updateSession(change);
  const { selectionMode, selectedParentIds, multiExcludedSubtaskIds } = session.value;
  rememberSelection({ selectionMode, selectedParentIds, multiExcludedSubtaskIds });
}

function selectTask(id: string, excludedSubtaskIds?: string[]) {
  if (locked.value || id === (session.value.selectedTaskId ?? '')) return;
  if (cloud.value)
    return void accountAction({
      action: 'configure',
      selectedTaskId: id || null,
      excludedSubtaskIds,
    });
  updateSession({ selectedTaskId: id || undefined, excludedSubtaskIds });
}

function excludeSubtasks(excludedSubtaskIds: string[]) {
  if (locked.value) return;
  if (cloud.value) return void accountAction({ action: 'configure', excludedSubtaskIds });
  updateSession({ excludedSubtaskIds });
}

function toggle(task?: FocusItem, selected?: FocusItem[], parentTask?: FocusTaskSnapshot) {
  if (personalScope.value === null) return;
  if (cloud.value) {
    const round = session.value.round;
    if (round)
      return void accountAction({ action: running.value ? 'pause' : 'resume', roundId: round.id });
    if (!locked.value) void accountAction({ action: 'start' });
    return;
  }
  const timestamp = Date.now();
  const wasActive = !!session.value.round;
  refreshClock(timestamp);
  if (!wasActive) {
    if (locked.value) return;
    const participants = [
      ...new Map(
        (selected ?? (task ? [task] : [])).map(({ id, title, parentTask }) => [
          id,
          { id, title, ...(parentTask && { parentTask }) },
        ]),
      ).values(),
    ];
    if (selected && !participants.length) return;
    lastRecord.value = null;
    saveError.value = '';
    updateSession({
      round: {
        id: crypto.randomUUID(),
        openedAt: timestamp,
        runningSince: timestamp,
        elapsedMs: 0,
        ...(participants.length >= 2
          ? { tasks: participants }
          : participants[0]
            ? { task: participants[0] }
            : {}),
        ...(parentTask && { parentTask: { id: parentTask.id, title: parentTask.title } }),
      },
    });
    actionResult.value = { type: 'start' };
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
  actionResult.value = { type: round.runningSince === null ? 'resume' : 'pause' };
}

function endRound() {
  if (cloud.value) {
    const round = session.value.round;
    if (round) void accountAction({ action: 'finish', roundId: round.id });
    return;
  }
  const timestamp = Date.now();
  refreshClock(timestamp);
  const { mode, round } = session.value;
  if (!round) return;
  finish(
    round,
    elapsedAt(round, timestamp),
    timestamp,
    mode === 'count-up' ? 'completed' : 'ended-early',
    true,
  );
}

export function useFocusTimer() {
  const remote = useQuery(
    {
      queryKey: computed(() => personalKeys.records(personalScope.value)),
      queryFn: ({ signal }) => personalApi.records(signal),
      enabled: cloud,
      staleTime: computed(() => (versionedHistory.value ? Infinity : 0)),
      refetchOnWindowFocus: computed(() => !versionedHistory.value),
      refetchInterval: computed(() => (versionedHistory.value ? (false as const) : 3000)),
    },
    queryClient,
  );
  const records = computed(() => {
    if (!cloud.value) return localRecords.value;
    const data = remote.data.value;
    return Array.isArray(data) ? data : (data?.records ?? []);
  });
  const loadingRecords = computed(() => cloud.value && remote.isPending.value);
  const readFailed = computed(() => (cloud.value ? remote.isError.value : localReadFailed.value));

  function loadLocalHistory() {
    if (personalScope.value === 'local') reloadLocalRecords();
  }

  function reloadRecords() {
    if (cloud.value) return remote.refetch();
    if (personalScope.value === 'local') reloadLocalRecords();
  }

  return {
    session,
    now,
    cloud,
    accountStatus,
    accountMessage,
    controlsBlocked,
    statsTimeZone,
    refreshAccount,
    running,
    locked,
    roundTask,
    roundTasks,
    roundParent,
    roundParents,
    configureSelection,
    currentElapsed,
    time,
    progress,
    records,
    readFailed,
    loadingRecords,
    saving,
    saveError,
    lastRecord,
    actionResult,
    setMode,
    setMinutes,
    selectTask,
    excludeSubtasks,
    toggle,
    endRound,
    retrySave,
    discardPending,
    allocationDraft,
    durationDraft,
    reviewOpen,
    reviewRecord,
    reviewRange,
    setRange,
    applyShares,
    replaceReview: (pending: FocusRecord, allocationDraft: FocusSession['allocationDraft']) => {
      if (reviewLocked.value || session.value.pending?.id !== pending.id) return;
      updateSession({ pending, allocationDraft });
    },
    revision: () => accountSnapshot?.revision,
    reviewDuration,
    reviewLocked,
    fixedShares,
    remainingShare,
    adjustableShares,
    canAdjustShares,
    setReviewOpen,
    setReviewDuration,
    addReviewTask,
    removeReviewTask,
    flushDraft,
    changePercent,
    fixShare,
    unfixShare,
    averagePercentages,
    loadLocalHistory,
    reloadRecords,
    removeRecord,
    wakeClock,
  };
}
