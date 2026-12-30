<script setup lang="ts">
import { computed, onBeforeUnmount, nextTick, ref, watch } from 'vue';
import { NButton, NModal } from 'naive-ui';
import {
  LockKeyhole,
  LockKeyholeOpen,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-vue-next';
import FocusTimeRange from './FocusTimeRange.vue';
import { analysisJob, attributionEnabled } from './focusAnalysis';
import FocusAttribution from './FocusAttribution.vue';
import FocusAllocationRing from './FocusAllocationRing.vue';
import { focusTaskColors } from './focusTaskColors';
import { allocationRows } from './focusAllocation';
import { draftFocusDuration, formatStudyTime, type FocusDurationDraft } from './focusModel';
import type { FocusTask } from './focusTasks';
import type { useFocusTimer } from './useFocusTimer';

const ai = ref<InstanceType<typeof FocusAttribution>>();
const aiMode = ref(false);
const props = defineProps<{ timer: ReturnType<typeof useFocusTimer>; siblings: FocusTask[] }>();
const emit = defineEmits<{ closed: [] }>();
const {
  session,
  allocationDraft,
  roundTasks,
  roundParents,
  addReviewTask,
  removeReviewTask,
  durationDraft,
  reviewOpen,
  reviewRecord,
  reviewDuration,
  reviewLocked,
  controlsBlocked,
  saving,
  saveError,
  retrySave,
  setReviewOpen,
  setReviewDuration,
  changePercent,
  fixShare,
  unfixShare,
  fixedShares,
  remainingShare,
  adjustableShares,
  canAdjustShares,
  averagePercentages,
} = props.timer;
const timeRange = ref<InstanceType<typeof FocusTimeRange>>();
const canEditRange = computed(() =>
  Boolean(props.timer.cloud.value && (allocationDraft.value || session.value.pending?.task?.id)),
);
const hasAI = computed(() => attributionEnabled && canEditRange.value);
watch(
  [reviewOpen, () => session.value.pending?.id],
  ([open, id]) => {
    if (!open) return;
    const job = hasAI.value && analysisJob.value;
    aiMode.value = !!job && job.roundId === id && job.expiresAt > Date.now();
  },
  { immediate: true },
);
function enterAnalysis() {
  if (!ai.value || aiMode.value || !ai.value.commitTime()) return;
  commitPercent();
  expanded.value = false;
  aiMode.value = true;
  void ai.value.enter();
}
// Keep colors stable when a supplemental task is removed or added again.
const taskColors = new Map<string, string>();
watch(
  () => session.value.pending?.id,
  () => taskColors.clear(),
  { flush: 'sync' },
);
watch(
  () => session.value.pending?.allocations,
  (allocations) => {
    for (const task of allocations ?? []) {
      if (!taskColors.has(task.id))
        taskColors.set(task.id, focusTaskColors[taskColors.size % focusTaskColors.length]);
    }
  },
  { immediate: true, flush: 'sync' },
);
const rows = computed(() => {
  const record = reviewRecord.value ?? session.value.pending;
  return record
    ? allocationRows(record).map((row) => ({ ...row, color: taskColors.get(row.task.id)! }))
    : [];
});
// Keep editor indices tied to the snapshot even when a new row is shown in an earlier group.
const groups = computed(() => {
  type Row = (typeof rows.value)[number];
  const result = new Map<
    string,
    {
      title?: string;
      percent: number;
      entries: { row: Row; index: number }[];
    }
  >();
  rows.value.forEach((row, index) => {
    const key = row.parentTask?.id ?? '';
    if (!result.has(key))
      result.set(key, {
        title: row.parentTask?.title,
        percent: 0,
        entries: [],
      });
    const group = result.get(key)!;
    group.entries.push({ row, index });
    group.percent += row.percent;
  });
  return result;
});
function taskLabel(task: FocusTask) {
  const parent = roundParents.value.get(task.parentId ?? '');
  return !session.value.pending?.parentTask && parent
    ? parent.title + ' / ' + task.title
    : task.title;
}
const ringRows = computed(() =>
  [...groups.value.values()].flatMap((group) =>
    group.entries.map(({ row, index }) => ({ ...row, locked: fixedShares.value.has(index) })),
  ),
);
const selectedId = ref<string>();
const activeIndex = computed(() => {
  const selected = rows.value.findIndex((row) => row.task.id === selectedId.value);
  if (selected >= 0) return selected;
  return Math.max(
    0,
    rows.value.findIndex((_, i) => !fixedShares.value.has(i)),
  );
});
const active = computed(() => rows.value[activeIndex.value]);
const adjustable = computed(
  () => canAdjustShares.value && !fixedShares.value.has(activeIndex.value),
);
// A sole locked task is the only unambiguous counterpart for the auto-balanced row.
const unlockTarget = computed(() => {
  if (reviewLocked.value || adjustable.value) return undefined;
  if (fixedShares.value.has(activeIndex.value)) return active.value;
  if (fixedShares.value.size === 1) return rows.value.find((_, i) => fixedShares.value.has(i));
  return undefined;
});
function unlockForAdjustment() {
  if (!unlockTarget.value) return;
  resetSlider();
  selectedId.value = active.value.task.id;
  unfixShare(unlockTarget.value.task.id);
  focusAllocationControl('share-slider');
}

const expanded = ref(false);
const confirmingZero = ref(false);
const added = computed(() => new Set(allocationDraft.value?.addedTaskIds));
const candidates = computed(() => {
  const parents = roundParents.value;
  const selected = new Set(roundTasks.value.map(({ id }) => id));
  if (!parents.size || !selected.size || selected.size >= 1000) return [];
  return props.siblings.filter(
    (task) =>
      task.parentId &&
      parents.has(task.parentId) &&
      task.completedAt === null &&
      !selected.has(task.id),
  );
});
const emptyAdditions = computed(() =>
  rows.value.filter((row) => added.value.has(row.task.id) && !row.percent),
);
watch([reviewOpen, () => session.value.pending?.id], () => {
  selectedId.value = undefined;
  percentEdit.value = null;
  resetSlider();
  expanded.value = false;
  confirmingZero.value = false;
});
watch(rows, () => {
  confirmingZero.value = false;
});

async function supplement(task: FocusTask) {
  resetSlider();
  addReviewTask(task);
  selectedId.value = task.id;
  if (!candidates.value.length) expanded.value = false;
  await nextTick();
  const input = document.getElementById('allocation-' + task.id);
  const target = input?.matches(':disabled') ? document.getElementById('undo-' + task.id) : input;
  target?.focus({ preventScroll: true });
  input?.closest('.allocation-row')?.scrollIntoView?.({ block: 'nearest' });
}

function undoSupplement(id: string) {
  resetSlider();
  removeReviewTask(id);
  if (!added.value.has(id)) {
    if (selectedId.value === id) selectedId.value = undefined;
    focusAllocationControl('supplement-toggle');
  }
}

const headingId = computed(() =>
  allocationDraft.value ? 'allocation-heading' : 'record-confirmation-heading',
);
const heading = ref<HTMLElement>();
const saveButton = ref<InstanceType<typeof NButton>>();
const durationButton = ref<HTMLButtonElement>();
const editStart = ref<FocusDurationDraft | null>(null);
const durationFields = [
  { field: 'hours', label: '小时' },
  { field: 'minutes', label: '分钟' },
] as const;
const displayedDuration = computed(
  () => reviewRecord.value && formatStudyTime(reviewRecord.value.elapsedMs),
);
const editingDuration = computed(
  () =>
    !!durationDraft.value &&
    !reviewLocked.value &&
    (editStart.value !== null || !reviewRecord.value),
);
const durationSize = computed(() => {
  if (editingDuration.value)
    return (durationDraft.value?.hours.length ?? 0) > 3 ? 'long' : 'medium';
  const length = displayedDuration.value?.length ?? 0;
  return length > 12 ? 'long' : length > 6 ? 'medium' : 'short';
});
const percentEdit = ref<{ id: string; value: string } | null>(null);
let sliderEdit: { id: string; weights: number[]; keyboard: boolean } | undefined;

function selectTask(id: string, reveal = false) {
  resetSlider();
  selectedId.value = id;
  if (reveal) focusAllocationControl('pick-' + id);
}

function toggleLock(index: number) {
  const id = rows.value[index].task.id;
  selectTask(id);
  if (fixedShares.value.has(index)) unfixShare(id);
  else fixShare(index);
}

function editPercent(id: string, event: FocusEvent) {
  selectTask(id);
  (event.currentTarget as HTMLInputElement).select();
}

function commitPercent() {
  const edit = percentEdit.value;
  if (!edit) return;
  percentEdit.value = null;
  const index = rows.value.findIndex((row) => row.task.id === edit.id);
  const text = edit.value.trim();
  if (index >= 0 && /^\d+$/.test(text))
    changePercent(index, Math.min(Number(text), remainingShare.value));
}

function closePercent(event: KeyboardEvent) {
  if (event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Escape') percentEdit.value = null;
  (event.currentTarget as HTMLInputElement).blur();
}

function focusAllocationControl(id: string) {
  void nextTick(() => {
    const control = document.getElementById(id);
    const target = control && !control.matches(':disabled') ? control : heading.value;
    target?.focus({ preventScroll: true });
    const region = target?.closest('.zero-review, .allocation-row') ?? target;
    region?.scrollIntoView?.({ block: 'nearest' });
  });
}

async function toggleCandidates() {
  expanded.value = !expanded.value;
  if (!expanded.value) return;
  await nextTick();
  document.querySelector('#supplement-list li')?.scrollIntoView?.({ block: 'nearest' });
}

function adjustZero() {
  confirmingZero.value = false;
  const row = emptyAdditions.value[0];
  if (!row) return;
  if (canAdjustShares.value && !allocationDraft.value?.fixedTaskIds.includes(row.task.id)) {
    selectTask(row.task.id);
    focusAllocationControl('allocation-' + row.task.id);
    return;
  }
  const fixed =
    allocationDraft.value?.fixedTaskIds.includes(row.task.id) && remainingShare.value
      ? row
      : rows.value.find((item, index) => fixedShares.value.has(index) && item.percent > 0);
  if (fixed) focusAllocationControl('lock-allocation-' + fixed.task.id);
}

onBeforeUnmount(props.timer.flushDraft);
function resetSlider() {
  props.timer.flushDraft();
  sliderEdit = undefined;
}

function beginSlider(keyboard: boolean) {
  // Reuse the initial weights even if a drag passes through 100%.
  sliderEdit ??= {
    id: active.value.task.id,
    weights: rows.value.map((row) => row.percent),
    keyboard,
  };
  return sliderEdit;
}

function adjustRing(id: string, value: number) {
  if (active.value?.task.id !== id || !adjustable.value) return;
  changePercent(activeIndex.value, value, beginSlider(false).weights, true);
}
function finishRing(id: string, cancel: boolean) {
  if (sliderEdit?.id !== id || active.value?.task.id !== id) return;
  if (!cancel) return commitSlider();
  props.timer.applyShares(sliderEdit.weights);
  resetSlider();
}

function changeSlider(event: Event) {
  const edit = beginSlider(false);
  changePercent(
    activeIndex.value,
    (event.currentTarget as HTMLInputElement).valueAsNumber,
    edit.weights,
  );
}

function commitSlider() {
  const edit = sliderEdit;
  sliderEdit = undefined;
  const index = activeIndex.value;
  if (!edit || active.value?.task.id !== edit.id || active.value.percent === edit.weights[index])
    return props.timer.flushDraft();
  // Keep the just-locked row selected even when it was the default selection.
  if (fixShare(index)) selectedId.value = edit.id;
  else props.timer.flushDraft();
}

function sliderKeydown(event: KeyboardEvent) {
  // Native range inputs fire change after every key, including key repeats.
  if (event.key === 'Enter') {
    event.preventDefault();
    commitSlider();
  } else if (
    [
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'PageUp',
      'PageDown',
    ].includes(event.key)
  ) {
    beginSlider(true);
  }
}

function assignRemaining() {
  resetSlider();
  changePercent(activeIndex.value, remainingShare.value);
}

function updateReviewOpen(open: boolean) {
  if (!open) {
    commitPercent();
    resetSlider();
    editStart.value = null;
  }
  setReviewOpen(open);
}

function averageRemaining() {
  resetSlider();
  averagePercentages();
}

async function saveRecord(allowZero = false) {
  if (!reviewRecord.value || saving.value || controlsBlocked.value) return;
  if (timeRange.value && !timeRange.value.commitTime()) return;
  if (ai.value && !ai.value.commitTime()) return;
  commitPercent();
  resetSlider();
  editStart.value = null;
  if (!allowZero && emptyAdditions.value.length && !session.value.submitted) {
    confirmingZero.value = true;
    focusAllocationControl('adjust-zero');
    return;
  }
  confirmingZero.value = false;
  await retrySave();
  if (reviewOpen.value) {
    focusReview();
    await nextTick();
    document
      .querySelector('.allocation-modal .allocation-error')
      ?.scrollIntoView?.({ block: 'nearest' });
  }
}

function focusReview() {
  if (editingDuration.value) {
    focusDurationInput(reviewDuration.value?.field);
    return;
  }
  void nextTick(() => saveButton.value?.$el.focus({ preventScroll: true }));
}

function focusDurationInput(field = 'minutes') {
  void nextTick(() => {
    const input = document.getElementById('focus-record-' + field) as HTMLInputElement | null;
    input?.focus({ preventScroll: true });
    input?.select();
  });
}

function selectDurationField(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  input.focus({ preventScroll: true });
  input.select();
}

function updateDurationField(field: 'hours' | 'minutes', event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  // Keep a restored invalid draft in edit mode while the user types the second digit.
  if (!editStart.value && session.value.pending)
    editStart.value = draftFocusDuration(session.value.pending.elapsedMs);
  const value = input.value
    .trim()
    .replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 0xff10));
  if (value !== input.value) input.value = value;
  setReviewDuration({ [field]: value });
}

function startDurationEdit() {
  if (reviewLocked.value || !durationDraft.value || !displayedDuration.value) return;
  editStart.value = { ...durationDraft.value };
  const { hours, minutes } = durationDraft.value;
  setReviewDuration({ hours: hours.padStart(2, '0'), minutes: minutes.padStart(2, '0') });
  focusDurationInput(Number(hours) ? 'hours' : 'minutes');
}

function handleDurationKey(event: KeyboardEvent) {
  if (!editingDuration.value || event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    if (!session.value.pending) return;
    setReviewDuration(editStart.value ?? draftFocusDuration(session.value.pending.elapsedMs));
    editStart.value = null;
    void nextTick(() => durationButton.value?.focus({ preventScroll: true }));
  } else if (
    event.key === 'Enter' &&
    (event.target as HTMLElement).classList.contains('duration-input')
  ) {
    event.preventDefault();
    if (!reviewRecord.value) return;
    editStart.value = null;
    focusReview();
  }
}
</script>

<template>
  <NModal
    :show="reviewOpen"
    :mask-closable="!saving"
    :close-on-esc="!saving && !editingDuration && !percentEdit"
    :auto-focus="false"
    @update:show="updateReviewOpen"
    @after-enter="focusReview"
    @after-leave="emit('closed')"
  >
    <div
      class="allocation-modal"
      :class="{
        'single-record-modal': !allocationDraft,
        'single-ai': hasAI && session.pending?.task?.id,
      }"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="headingId"
      @keydown="handleDurationKey"
    >
      <header class="allocation-header">
        <h2 :id="headingId" ref="heading" tabindex="-1">
          {{ allocationDraft ? '分配专注时长' : '记录专注' }}
        </h2>
        <div v-if="hasAI" class="mode-switch" role="group" aria-label="分配方式">
          <button type="button" :aria-pressed="!aiMode" @click="aiMode = false">
            <Pencil :size="15" />自由分配
          </button>
          <button type="button" :aria-pressed="aiMode" @click="enterAnalysis">
            <Sparkles :size="16" />AI 分析
            <span
              v-if="!aiMode && (ai?.status || ai?.hasResult || ai?.failure)"
              class="mode-dot"
              aria-hidden="true"
              :title="ai.status || ai.failure || '查看分析结果'"
            ></span>
          </button>
        </div>
        <span v-else-if="allocationDraft" class="allocation-overview muted"
          >合计 {{ rows.reduce((total, row) => total + row.percent, 0) }}%</span
        >
        <NButton
          quaternary
          circle
          :aria-label="allocationDraft ? '关闭分配弹窗' : '关闭记录弹窗'"
          :disabled="saving"
          @click="updateReviewOpen(false)"
        >
          <template #icon><X :size="18" aria-hidden="true" /></template>
        </NButton>
      </header>
      <form v-if="session.pending" class="allocation-content" @submit.prevent="saveRecord()">
        <div class="allocation-body">
          <FocusAttribution v-if="hasAI" ref="ai" :timer="timer" :active="aiMode" />
          <FocusTimeRange v-else-if="canEditRange" ref="timeRange" :timer="timer" />
          <div :class="{ 'allocation-layout': allocationDraft }">
            <div class="record-duration" :class="'duration-' + durationSize">
              <div class="duration-dial">
                <FocusAllocationRing
                  v-if="allocationDraft && active"
                  :rows="ringRows"
                  :active-id="active.task.id"
                  :maximum="canAdjustShares ? remainingShare : 0"
                  @select="selectTask($event)"
                  @adjust="adjustRing"
                  @finish="finishRing"
                />
                <div class="duration-center">
                  <span v-if="allocationDraft" class="duration-caption muted">总时长</span>
                  <div
                    v-if="durationDraft && editingDuration"
                    class="duration-clock duration-editor"
                    role="group"
                    aria-label="编辑记录用时"
                  >
                    <template v-for="{ field, label } in durationFields" :key="field">
                      <input
                        :id="'focus-record-' + field"
                        class="duration-input"
                        type="text"
                        inputmode="numeric"
                        :value="durationDraft[field]"
                        :aria-label="label"
                        :aria-invalid="reviewDuration?.field === field"
                        :aria-describedby="
                          reviewDuration?.field === field
                            ? 'focus-record-duration-error'
                            : undefined
                        "
                        :style="{
                          inlineSize:
                            Math.min(
                              field === 'hours' ? 10 : 4,
                              Math.max(2, durationDraft[field].length),
                            ) + 'ch',
                        }"
                        @mousedown.left.prevent
                        @focus="selectDurationField"
                        @click="selectDurationField"
                        @input="updateDurationField(field, $event)"
                      />
                      <span class="duration-unit" aria-hidden="true">{{ label }}</span>
                    </template>
                  </div>
                  <button
                    v-else-if="durationDraft && displayedDuration"
                    ref="durationButton"
                    class="duration-clock duration-readout"
                    type="button"
                    :aria-label="'修改记录用时，当前 ' + displayedDuration"
                    :disabled="reviewLocked"
                    @click="startDurationEdit"
                  >
                    <span>{{ displayedDuration }}</span>
                    <Pencil
                      v-if="!reviewLocked"
                      class="duration-pencil"
                      :size="16"
                      aria-hidden="true"
                    />
                  </button>
                  <strong v-else-if="reviewRecord" class="readonly-time">{{
                    formatStudyTime(reviewRecord.elapsedMs)
                  }}</strong>
                </div>
              </div>
              <p
                v-if="reviewDuration?.error"
                id="focus-record-duration-error"
                class="allocation-error"
                role="alert"
              >
                {{ reviewDuration.error }}
              </p>
            </div>
            <div v-if="allocationDraft && active" class="allocation-pane">
              <div class="allocation-list" role="group" aria-label="任务分配">
                <template v-for="[key, group] in groups" :key="key">
                  <div v-if="group.title && !aiMode" class="allocation-group">
                    <strong>{{ group.title }}</strong>
                    <span>{{ group.percent }}%</span>
                  </div>
                  <div
                    v-for="{ row, index } in group.entries"
                    :key="row.task.id"
                    class="allocation-row"
                    :class="{ chosen: index === activeIndex }"
                  >
                    <div class="allocation-task">
                      <button
                        :id="'pick-' + row.task.id"
                        type="button"
                        class="task-pick"
                        :aria-pressed="index === activeIndex"
                        @click="selectTask(row.task.id)"
                      >
                        <span class="task-dot" :style="{ backgroundColor: row.color }"></span>
                        <span>
                          <span class="task-name">{{
                            row.parentTask?.id === row.task.id && !aiMode
                              ? '直接计时'
                              : row.task.title
                          }}</span>
                          <span class="task-time muted">{{
                            reviewRecord ? row.duration : '—'
                          }}</span>
                        </span>
                      </button>
                      <button
                        v-if="added.has(row.task.id)"
                        :id="'undo-' + row.task.id"
                        type="button"
                        class="added-task"
                        :disabled="reviewLocked"
                        :aria-label="'撤销补选「' + row.task.title + '」'"
                        title="撤销补选"
                        @click="undoSupplement(row.task.id)"
                      >
                        补选 <X :size="13" aria-hidden="true" />
                      </button>
                    </div>
                    <label
                      class="share-input"
                      :class="{ readonly: fixedShares.has(index) || !canAdjustShares }"
                    >
                      <input
                        :id="'allocation-' + row.task.id"
                        type="text"
                        inputmode="numeric"
                        :aria-label="'「' + row.task.title + '」的百分比'"
                        :value="percentEdit?.id === row.task.id ? percentEdit.value : row.percent"
                        :disabled="fixedShares.has(index) || !canAdjustShares"
                        @focus="editPercent(row.task.id, $event)"
                        @input="
                          ai?.markEdited();
                          percentEdit = {
                            id: row.task.id,
                            value: ($event.target as HTMLInputElement).value,
                          };
                        "
                        @blur="commitPercent"
                        @keydown.enter="closePercent"
                        @keydown.esc="closePercent"
                      />%
                    </label>
                    <button
                      :id="'lock-allocation-' + row.task.id"
                      type="button"
                      class="share-lock"
                      :aria-pressed="fixedShares.has(index)"
                      :aria-label="
                        (fixedShares.has(index) ? '解锁' : '锁定') +
                        '「' +
                        row.task.title +
                        '」的比例'
                      "
                      :title="fixedShares.has(index) ? '解锁比例' : '锁定比例'"
                      :disabled="reviewLocked || (!fixedShares.has(index) && !canAdjustShares)"
                      @click="toggleLock(index)"
                    >
                      <component
                        :is="fixedShares.has(index) ? LockKeyhole : LockKeyholeOpen"
                        :size="16"
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </template>
              </div>
              <div v-if="!aiMode" class="share-editor">
                <div class="share-heading">
                  <label for="share-slider"
                    ><span
                      >{{
                        active.parentTask && active.parentTask.id !== active.task.id
                          ? active.parentTask.title + ' / '
                          : ''
                      }}{{ active.task.title }}</span
                    >
                    <strong>{{ active.percent }}%</strong></label
                  >
                  <button
                    v-if="adjustable"
                    type="button"
                    class="share-all"
                    @click="assignRemaining"
                  >
                    {{ remainingShare === 100 ? '全部分给此项' : '剩余全给此项' }}
                  </button>
                  <button
                    v-else-if="unlockTarget"
                    class="share-all"
                    type="button"
                    :title="'解锁「' + unlockTarget.task.title + '」的比例'"
                    @click="unlockForAdjustment"
                  >
                    {{ fixedShares.has(activeIndex) ? '解锁此项' : '解锁另一项' }}
                  </button>
                  <span v-else-if="!reviewLocked" class="muted">{{
                    adjustableShares === 1 ? '自动补足，先解锁一项' : '请先解锁'
                  }}</span>
                </div>
                <input
                  id="share-slider"
                  type="range"
                  min="0"
                  :max="adjustable ? remainingShare : 100"
                  step="1"
                  :value="active.percent"
                  :style="{
                    '--share-color': active.color,
                    '--share-fill':
                      (adjustable ? (active.percent / remainingShare) * 100 : active.percent) + '%',
                  }"
                  :disabled="!adjustable"
                  :aria-valuetext="
                    active.percent + '%' + (reviewRecord ? '，' + active.duration : '')
                  "
                  @pointerdown="resetSlider"
                  @pointercancel="resetSlider"
                  @input="changeSlider"
                  @change="!sliderEdit?.keyboard && commitSlider()"
                  @blur="sliderEdit?.keyboard && commitSlider()"
                  @keydown="sliderKeydown"
                />
              </div>
            </div>
          </div>
          <p v-if="aiMode && ai?.summary" class="insight">
            <Sparkles :size="18" />{{ ai.summary }}
          </p>
          <section v-if="candidates.length" v-show="expanded" class="supplement">
            <ul id="supplement-list">
              <li v-for="task in candidates" :key="task.id">
                <span>{{ taskLabel(task) }}</span>
                <NButton
                  size="small"
                  quaternary
                  :disabled="reviewLocked"
                  :aria-label="'添加「' + taskLabel(task) + '」'"
                  @click="supplement(task)"
                >
                  <template #icon><Plus :size="14" aria-hidden="true" /></template>
                  添加
                </NButton>
              </li>
            </ul>
          </section>
          <p v-if="added.size && !remainingShare" class="allocation-help muted" role="status">
            已锁定 100%，请先解锁部分任务，再分配时长。
          </p>
          <div v-if="confirmingZero" class="zero-review" role="alert">
            <span
              >补选的「{{ emptyAdditions.map((row) => row.task.title).join('」、「') }}」仍为
              0%，本轮不会计入这些任务的用时。</span
            >
            <div class="allocation-buttons">
              <NButton id="adjust-zero" size="small" @click="adjustZero">返回调整</NButton>
              <NButton size="small" :disabled="reviewLocked" @click="saveRecord(true)"
                >继续保存</NButton
              >
            </div>
          </div>
          <p v-if="saveError" class="allocation-error" role="alert">{{ saveError }}</p>
        </div>
        <div class="allocation-buttons allocation-actions">
          <NButton quaternary :disabled="saving" @click="updateReviewOpen(false)">稍后</NButton>
          <button
            v-if="candidates.length && !aiMode"
            id="supplement-toggle"
            type="button"
            class="supplement-toggle"
            :disabled="reviewLocked"
            :aria-expanded="expanded"
            aria-controls="supplement-list"
            @click="toggleCandidates"
          >
            <component :is="expanded ? Minus : Plus" :size="16" aria-hidden="true" />
            补选子任务（{{ candidates.length }}）
          </button>

          <div class="action-secondary">
            <NButton
              v-if="aiMode && ai && !ai.failure"
              quaternary
              :disabled="ai.changing || (!ai.status && (!ai.canAnalyze || !reviewRecord))"
              @click="ai.analyze()"
            >
              <template v-if="!ai.status" #icon><RotateCcw :size="16" /></template>
              {{ ai.status ? '停止分析' : ai.hasResult ? '重新分析' : '开始分析' }}
            </NButton>
            <NButton
              v-if="allocationDraft && !aiMode"
              :disabled="!canAdjustShares"
              @click="averageRemaining"
            >
              {{ fixedShares.size ? '均分剩余' : '平均分配' }}
            </NButton>
          </div>
          <NButton
            ref="saveButton"
            attr-type="submit"
            type="primary"
            :loading="saving"
            :disabled="saving || controlsBlocked || !reviewRecord || confirmingZero"
          >
            {{ session.submitted && !saving ? '重试保存' : '保存记录' }}
          </NButton>
        </div>
      </form>
    </div>
  </NModal>
</template>

<style scoped>
.allocation-buttons {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.allocation-modal {
  width: min(720px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  display: flex;
  flex-direction: column;
  overflow: auto;
  box-sizing: border-box;
  padding: clamp(16px, 3vw, 24px);
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--shadow-modal);
}
.single-record-modal {
  width: min(400px, calc(100vw - 32px));
}
.single-record-modal.single-ai {
  width: min(490px, calc(100vw - 32px));
}
.allocation-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 6px;
}
.allocation-header h2 {
  margin: 0 auto 0 0;
  font-size: 21px;
  font-weight: 700;
}
.allocation-header h2:focus {
  outline: none;
}
.allocation-content {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.allocation-body {
  min-height: 0;
  overflow-y: auto;
  padding: 3px;
  margin: -3px;
  display: grid;
  flex: 0 1 auto;
  grid-auto-rows: max-content;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
}
.single-record-modal .record-duration {
  display: grid;
  justify-items: center;
  gap: 12px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-2);
}
.duration-clock {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: min(100%, 256px);
  min-width: 0;
  min-height: 60px;
  box-sizing: border-box;
  padding: 4px 30px;
  border: 1px solid transparent;
  border-radius: var(--radius);
  color: var(--heading);
  background: transparent;
  font-size: clamp(24px, 7vw, 36px);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
}
.duration-medium .duration-clock {
  font-size: clamp(19px, 5.3vw, 26px);
}
.duration-long .duration-clock {
  padding-inline: 20px;
  font-size: clamp(14px, 4vw, 18px);
}
.duration-readout {
  position: relative;
  cursor: pointer;
}
.duration-readout:hover:not(:disabled) {
  border-color: var(--line-strong);
  background: var(--surface);
}
.duration-readout:disabled {
  cursor: default;
}
.duration-pencil {
  position: absolute;
  inset-inline-end: 10px;
  color: var(--muted);
}
.duration-editor {
  column-gap: 3px;
  border-color: var(--line-strong);
  background: var(--surface);
}
#focus-record-duration-error {
  overflow-wrap: anywhere;
}
.duration-input[aria-invalid='true'] {
  color: var(--danger);
}
.duration-editor:focus-within {
  border-color: var(--primary);
}
.duration-unit:not(:last-child) {
  margin-inline-end: 4px;
}
.duration-unit {
  color: var(--muted);
  font-size: max(12px, 0.6em);
  font-weight: 500;
}
.duration-input {
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 2px;
  outline: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-variant-numeric: inherit;
  text-align: center;
}
.duration-input:focus-visible {
  background: var(--surface-2);
}
.single-record-modal .duration-dial,
.single-record-modal .duration-center {
  width: 100%;
}
.duration-dial,
.duration-center {
  display: grid;
  place-items: center;
  min-width: 0;
}
.duration-dial > * {
  grid-area: 1/1;
}
.duration-center {
  gap: 2px;
  z-index: 1;
}
.allocation-layout {
  display: grid;
  grid-template-columns: minmax(248px, 42%) minmax(0, 1fr);
  gap: clamp(16px, 3vw, 28px);
  margin-block: 6px;
  align-items: center;
}
.allocation-layout .record-duration {
  display: grid;
  justify-items: center;
  gap: 12px;
}
.allocation-layout .duration-dial {
  width: min(100%, 276px);
}
.allocation-layout .duration-center {
  width: 58%;
  container-type: inline-size;
}
.allocation-layout .duration-clock {
  width: 100%;
  min-height: 0;
  padding: 3px 0 18px;
  font-size: min(18cqi, 28px);
}
.allocation-layout .duration-medium .duration-clock {
  font-size: 12.5cqi;
}
.allocation-layout .duration-long .duration-clock {
  font-size: 11cqi;
}
.duration-readout span,
.readonly-time {
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.25;
}
.allocation-layout .duration-editor {
  font-size: min(15cqi, 22px);
  padding-bottom: 3px;
}
.allocation-layout .duration-pencil {
  inset-inline-end: calc(50% - 8px);
  bottom: 2px;
}
.duration-caption,
.allocation-overview,
.allocation-help,
.share-heading {
  font-size: 13px;
}
.readonly-time {
  font-size: min(13cqi, 20px);
  text-align: center;
  overflow-wrap: anywhere;
}
.allocation-pane {
  min-width: 0;
  font-variant-numeric: tabular-nums;
}
.allocation-list {
  max-height: max(340px, 42dvh);
  overflow-y: auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
}
.allocation-group {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 6px 3px;
  font-size: 13px;
  overflow-wrap: anywhere;
  color: var(--heading);
}
.allocation-group:not(:first-child) {
  border-top: 1px solid var(--line);
}
.allocation-group span {
  white-space: nowrap;
  text-align: right;
  color: var(--muted);
  font-size: 12px;
}
.allocation-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 6px;
  align-items: center;
  padding: 7px 3px 7px 12px;
}
.allocation-row:hover {
  background: var(--surface-2);
}
.allocation-task {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.task-pick,
.share-all,
.share-lock {
  display: flex;
  align-items: center;
  gap: 10px;
  border: 0;
  background: none;
  cursor: pointer;
  color: var(--heading);
  font: inherit;
  padding: 0;
  text-align: left;
  border-radius: var(--radius);
}
.task-pick {
  flex: 1;
  min-width: min(100%, 92px);
  min-height: 48px;
  overflow-wrap: anywhere;
}
.task-dot {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  flex: none;
}
.task-name {
  font-weight: 600;
}
.task-time {
  font-size: 13px;
  display: block;
  margin-top: 3px;
}
.share-input {
  display: flex;
  align-items: center;
  padding: 0 8px 0 0;
  border-radius: var(--radius);
  font-weight: 600;
  background: var(--surface);
  border: 1px solid var(--line-strong);
}
.share-input:focus-within {
  border-color: var(--primary);
  box-shadow: 0 0 0 2px var(--focus-ring);
}
.share-input.readonly {
  background: transparent;
  border-color: transparent;
}
.share-input input {
  border: 0;
  outline: none;
  width: 42px;
  padding: 6px 2px;
  text-align: right;
  font: inherit;
  background: none;
  color: inherit;
}
.share-lock {
  width: 36px;
  height: 40px;
  justify-content: center;
  color: var(--muted);
}
.share-lock[aria-pressed='true'] {
  color: var(--heading);
}
.share-lock:hover:not(:disabled) {
  background: var(--surface-3);
}
.share-lock:disabled {
  color: var(--disabled);
  cursor: default;
}
.share-editor {
  border-top: 1px solid var(--line);
  margin-top: 12px;
  padding: 10px 6px 0;
}
.share-heading,
.share-heading label {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
}
.share-heading {
  justify-content: space-between;
}
.share-heading label {
  min-width: 0;
}
.share-heading label span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.share-heading > :last-child {
  flex: none;
}
.share-all {
  min-height: 32px;
  font-weight: 500;
}
.share-all:hover {
  text-decoration: underline;
}
#share-slider {
  width: 100%;
  height: 30px;
  margin: 0;
  display: block;
  cursor: pointer;
  touch-action: pan-y;
  appearance: none;
  border-radius: 5px;
  accent-color: var(--share-color);
  background: linear-gradient(
      to right,
      var(--share-color) var(--share-fill),
      var(--line) var(--share-fill)
    )
    center / 100% 5px no-repeat;
}
#share-slider::-webkit-slider-thumb {
  appearance: none;
  height: 16px;
  width: 16px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--share-color);
  box-shadow: 0 1px 4px #0002;
}
#share-slider::-moz-range-thumb {
  background: var(--share-color);
  border: 2px solid var(--surface);
  border-radius: 50%;
}
#share-slider:disabled {
  opacity: 0.55;
  cursor: default;
}
.allocation-help {
  margin: 0;
}
@media (max-width: 639px) {
  .allocation-layout {
    grid-template-columns: minmax(0, 1fr);
    margin: 0;
    gap: 12px;
  }
  .allocation-layout .duration-dial {
    width: clamp(166px, 22dvh, 200px);
    max-width: 100%;
  }
  .allocation-list {
    max-height: none;
    overflow: visible;
  }
  .allocation-row {
    padding: 3px 0 3px 5px;
    gap: 3px;
  }
  .share-input input {
    font-size: 16px;
  }

  .allocation-modal .allocation-actions {
    margin-top: 10px;
    padding-top: 10px;
  }
  .allocation-layout .duration-editor {
    padding-block: 3px;
  }
}
@media (pointer: coarse) {
  .share-lock,
  .share-all,
  .task-pick,
  #share-slider {
    min-height: 44px;
  }
  .share-lock {
    width: 44px;
  }
}
.supplement-toggle,
.added-task {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font: inherit;
  font-size: 13px;
  color: var(--text);
  border: 0;
  padding: 0;
  min-height: 32px;
  background: transparent;
  cursor: pointer;
}
.added-task {
  color: var(--muted);
  background: var(--surface-2);
  padding: 0 6px;
  border-radius: 5px;
  min-height: 26px;
  font-size: 12px;
}
.supplement-toggle:hover,
.added-task:hover {
  color: var(--heading);
}
.supplement-toggle:disabled,
.added-task:disabled {
  color: var(--disabled);
  cursor: default;
}
.supplement ul,
.zero-review {
  list-style: none;
  padding: 4px 10px;
  margin: 6px 0 0;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  overflow-wrap: anywhere;
}
.supplement li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 42px;
}
.supplement li + li {
  border-top: 1px solid var(--line);
}
.zero-review {
  display: grid;
  gap: 8px;
  font-size: 13px;
  padding: 12px;
  background: var(--surface-2);
}
.allocation-task {
  overflow-wrap: anywhere;
}
.allocation-actions {
  flex-shrink: 0;
  margin-top: 14px;
  border-top: 1px solid var(--line);
  padding: 15px 0 0;
}
.allocation-actions .action-secondary {
  margin-left: auto;
}
.allocation-actions :deep(.n-button) {
  height: 38px;
  font-weight: 500;
}
.allocation-actions :deep([type='submit']) {
  font-weight: 600;
  padding: 0 20px;
}
.supplement ul {
  max-height: 160px;
  overflow-y: auto;
}

.allocation-error {
  margin: 0;
  color: var(--danger);
}

.mode-switch {
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--surface-2);
  border-radius: 11px;
  margin-right: auto;
}
.mode-switch button {
  position: relative;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-weight: 500;
  border: 0;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 128px;
  height: 34px;
  cursor: pointer;
}
.mode-switch button[aria-pressed='true'] {
  color: var(--heading);
  background: var(--surface);
  box-shadow:
    0 1px 4px #1018281a,
    0 0 0 1px #10182809;
  font-weight: 600;
}
.mode-dot {
  position: absolute;
  top: 6px;
  right: 9px;
  width: 6px;
  height: 6px;
  background: #398d83;
  border-radius: 50%;
}
.insight {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 0;
  overflow-wrap: anywhere;
  color: var(--heading);
}
.insight svg {
  flex: none;
  color: #398d83;
}
.single-ai .mode-switch button {
  width: 108px;
}
.allocation-row + .allocation-row {
  border-top: 1px solid var(--line);
}
.allocation-row.chosen .task-dot {
  box-shadow:
    0 0 0 3px var(--surface),
    0 0 0 4px var(--line);
}
.task-name,
.share-input {
  font-size: 15px;
}
@media (max-width: 639px) {
  .allocation-body {
    gap: 8px;
  }
  .allocation-header {
    flex-wrap: wrap;
    gap: 8px;
  }
  .allocation-header h2 {
    font-size: 18px;
  }
  .mode-switch {
    order: 3;
    width: 100%;
  }
  .mode-switch button {
    flex: 1;
    width: auto;
  }
  .allocation-actions {
    gap: 3px;
  }
  .allocation-actions .supplement-toggle {
    order: -1;
    flex-basis: 100%;
  }
  .allocation-actions :deep(.n-button) {
    padding-inline: 9px;
    font-size: 13px;
  }
  .task-name {
    font-size: 14px;
  }
  .share-input input {
    width: 34px;
  }
}
</style>
