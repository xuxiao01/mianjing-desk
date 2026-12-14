<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { NButton, NModal } from 'naive-ui';
import { LockKeyhole, Minus, Pencil, Plus, X } from 'lucide-vue-next';
import { allocationRows } from './focusAllocation';
import { draftFocusDuration, formatStudyTime, type FocusDurationDraft } from './focusModel';
import type { FocusTask } from './focusTasks';
import type { useFocusTimer } from './useFocusTimer';

const props = defineProps<{ timer: ReturnType<typeof useFocusTimer>; siblings: FocusTask[] }>();
const emit = defineEmits<{ closed: [] }>();
const {
  session,
  allocationDraft,
  roundTasks,
  addReviewTask,
  removeReviewTask,
  durationDraft,
  reviewOpen,
  reviewRecord,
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
const rows = computed(() => {
  const record = reviewRecord.value ?? session.value.pending;
  return record ? allocationRows(record) : [];
});
const expanded = ref(false);
const confirmingZero = ref(false);
const added = computed(() => new Set(allocationDraft.value?.addedTaskIds));
const candidates = computed(() => {
  const parent = session.value.pending?.parentTask;
  const selected = new Set(roundTasks.value.map(({ id }) => id));
  if (!parent || !selected.size || selected.size >= 1000) return [];
  return props.siblings.filter(
    (task) => task.parentId === parent.id && task.completedAt === null && !selected.has(task.id),
  );
});
const emptyAdditions = computed(() =>
  rows.value.filter((row) => added.value.has(row.task.id) && !row.percent),
);
watch([reviewOpen, () => session.value.pending?.id], () => {
  expanded.value = false;
  confirmingZero.value = false;
});
watch(rows, () => {
  confirmingZero.value = false;
});

async function supplement(task: FocusTask) {
  finishSlider();
  addReviewTask(task);
  if (!candidates.value.length) expanded.value = false;
  await nextTick();
  const input = document.getElementById('allocation-' + task.id);
  const target = input?.matches(':disabled') ? document.getElementById('undo-' + task.id) : input;
  target?.focus({ preventScroll: true });
  input?.closest('.allocation-row')?.scrollIntoView?.({ block: 'nearest' });
}

function undoSupplement(id: string) {
  finishSlider();
  removeReviewTask(id);
  if (!added.value.has(id)) focusAllocationControl('supplement-toggle');
}

const headingId = computed(() =>
  allocationDraft.value ? 'allocation-heading' : 'record-confirmation-heading',
);
const heading = ref<HTMLElement>();
const saveButton = ref<InstanceType<typeof NButton>>();
const durationButton = ref<HTMLButtonElement>();
const editStart = ref<FocusDurationDraft | null>(null);
const durationFields = [
  { field: 'minutes', label: '分钟' },
  { field: 'seconds', label: '秒' },
] as const;
const quickAdjustments = [
  { delta: -60, label: '−1 分', name: '减少 1 分钟' },
  { delta: -10, label: '−10 秒', name: '减少 10 秒' },
  { delta: 10, label: '+10 秒', name: '增加 10 秒' },
  { delta: 60, label: '+1 分', name: '增加 1 分钟' },
] as const;
const displayedDuration = computed(() => {
  const record = reviewRecord.value;
  if (!record) return null;
  const { minutes, seconds } = draftFocusDuration(record.elapsedMs);
  return { minutes: minutes.padStart(2, '0'), seconds: seconds.padStart(2, '0') };
});
const editingDuration = computed(
  () =>
    !!durationDraft.value &&
    !reviewLocked.value &&
    (editStart.value !== null || !reviewRecord.value),
);
const longDuration = computed(() => (durationDraft.value?.minutes.length ?? 0) > 5);
let sliderEdit: { index: number; keyboard: boolean; initial: readonly number[] } | null = null;
const sliderKeys = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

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
    focusAllocationControl('allocation-' + row.task.id);
    return;
  }
  const fixed = remainingShare.value
    ? row
    : rows.value.find((item, index) => fixedShares.value.has(index) && item.percent > 0);
  if (fixed) focusAllocationControl('unlock-allocation-' + fixed.task.id);
}

function finishSlider(index = sliderEdit?.index, focusUnlock = false) {
  if (!sliderEdit || sliderEdit.index !== index) return;
  const { initial } = sliderEdit;
  sliderEdit = null;
  const row = rows.value[index];
  if (!row || row.percent === initial[index]) return;
  if (fixShare(index) && focusUnlock) focusAllocationControl('unlock-allocation-' + row.task.id);
}

function startSlider(index: number, keyboard: boolean) {
  if (sliderEdit?.index === index) {
    sliderEdit.keyboard = keyboard;
    return;
  }
  finishSlider();
  const initial = session.value.pending?.allocations?.map(({ percent }) => percent);
  if (initial) sliderEdit = { index, keyboard, initial };
}

function changeSlider(index: number, event: Event) {
  if (sliderEdit?.index !== index) startSlider(index, false);
  changePercent(
    index,
    (event.currentTarget as HTMLInputElement).valueAsNumber,
    sliderEdit?.initial,
  );
}

function commitSliderChange(index: number, event: Event) {
  if (!sliderEdit?.keyboard) finishSlider(index, document.activeElement === event.currentTarget);
}

function handleSliderKey(index: number, event: KeyboardEvent) {
  if (sliderKeys.has(event.key)) startSlider(index, true);
  if (event.key === 'Enter') {
    event.preventDefault();
    finishSlider(index, true);
  }
}

function updateReviewOpen(open: boolean) {
  if (!open) {
    finishSlider();
    editStart.value = null;
  }
  setReviewOpen(open);
}

function unlockSlider(id: string) {
  unfixShare(id);
  focusAllocationControl('allocation-' + id);
}

function averageRemaining() {
  finishSlider();
  averagePercentages();
}

async function saveRecord(allowZero = false) {
  if (!reviewRecord.value || saving.value || controlsBlocked.value) return;
  finishSlider();
  editStart.value = null;
  if (!allowZero && emptyAdditions.value.length && !session.value.submitted) {
    confirmingZero.value = true;
    focusAllocationControl('adjust-zero');
    return;
  }
  confirmingZero.value = false;
  await retrySave();
  if (reviewOpen.value) focusReview();
}

function focusReview() {
  if (editingDuration.value) {
    focusDurationInput();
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

function startDurationEdit() {
  if (reviewLocked.value || !durationDraft.value || !displayedDuration.value) return;
  const { minutes, seconds } = durationDraft.value;
  editStart.value = { minutes, seconds };
  setReviewDuration(displayedDuration.value);
  focusDurationInput(Number(displayedDuration.value.minutes) === 0 ? 'seconds' : 'minutes');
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

function adjustedDuration(delta: number) {
  if (reviewLocked.value || !reviewRecord.value) return null;
  const current = Math.floor(reviewRecord.value.elapsedMs / 1000) * 1000;
  const next = Math.max(1000, current + delta * 1000);
  return next !== current && Number.isSafeInteger(next) ? next : null;
}

function adjustDuration(delta: number) {
  const elapsedMs = adjustedDuration(delta);
  if (elapsedMs === null) return;
  setReviewDuration(draftFocusDuration(elapsedMs));
  editStart.value = null;
  if (delta < 0 && elapsedMs === 1000) {
    void nextTick(() => durationButton.value?.focus({ preventScroll: true }));
  }
}
</script>

<template>
  <NModal
    :show="reviewOpen"
    :mask-closable="!saving"
    :close-on-esc="!saving && !editingDuration"
    :auto-focus="false"
    @update:show="updateReviewOpen"
    @after-enter="focusReview"
    @after-leave="emit('closed')"
  >
    <div
      class="allocation-modal"
      :class="{ 'single-record-modal': !allocationDraft }"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="headingId"
      @keydown="handleDurationKey"
    >
      <header class="allocation-header">
        <h2 :id="headingId" ref="heading" tabindex="-1">
          {{ allocationDraft ? '分配专注时长' : '记录专注' }}
        </h2>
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
        <div
          v-if="durationDraft"
          class="record-duration"
          :class="{ 'duration-long': longDuration }"
        >
          <div
            v-if="editingDuration"
            class="duration-clock duration-editor"
            role="group"
            aria-label="编辑记录用时"
          >
            <template v-for="{ field, label } in durationFields" :key="field">
              <span v-if="field === 'seconds'" aria-hidden="true">:</span>
              <input
                :id="'focus-record-' + field"
                class="duration-input"
                type="text"
                inputmode="numeric"
                :value="durationDraft[field]"
                :aria-label="label"
                :aria-invalid="!reviewRecord"
                :aria-describedby="reviewRecord ? undefined : 'focus-record-duration-error'"
                :style="{
                  inlineSize:
                    Math.min(
                      field === 'minutes' ? 12 : 2,
                      Math.max(2, durationDraft[field].length),
                    ) + 'ch',
                }"
                @input="setReviewDuration({ [field]: ($event.target as HTMLInputElement).value })"
              />
            </template>
          </div>
          <button
            v-else-if="displayedDuration"
            ref="durationButton"
            class="duration-clock duration-readout"
            type="button"
            :aria-label="
              '修改记录用时，当前 ' +
              displayedDuration.minutes +
              ' 分 ' +
              displayedDuration.seconds +
              ' 秒'
            "
            :disabled="reviewLocked"
            @click="startDurationEdit"
          >
            <span>{{ displayedDuration.minutes }}:{{ displayedDuration.seconds }}</span>
            <Pencil v-if="!reviewLocked" class="duration-pencil" :size="16" aria-hidden="true" />
          </button>
          <div class="duration-adjustments" role="group" aria-label="快速调整用时">
            <button
              v-for="{ delta, label, name } in quickAdjustments"
              :key="delta"
              class="duration-step"
              type="button"
              :aria-label="name"
              :disabled="adjustedDuration(delta) === null"
              @click="adjustDuration(delta)"
            >
              {{ label }}
            </button>
          </div>
          <p
            v-if="!reviewRecord"
            id="focus-record-duration-error"
            class="allocation-error"
            role="alert"
          >
            请输入至少 1 秒的用时，分钟和秒须为整数，秒数为 0–59。
          </p>
        </div>
        <template v-if="allocationDraft">
          <p class="allocation-overview">
            <span v-if="!durationDraft"
              >本轮专注
              <strong>{{
                reviewRecord ? formatStudyTime(reviewRecord.elapsedMs) : '—'
              }}</strong></span
            >
            <span>合计 {{ rows.reduce((total, row) => total + row.percent, 0) }}%</span>
          </p>
          <p id="allocation-help" class="allocation-help muted">
            松开滑块后固定比例，点击锁图标可解锁。
          </p>
          <div v-for="(row, index) in rows" :key="row.task.id" class="allocation-row">
            <div class="allocation-task">
              <label :for="'allocation-' + row.task.id">{{ row.task.title }}</label>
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
              <NButton
                v-if="fixedShares.has(index)"
                :id="'unlock-allocation-' + row.task.id"
                size="small"
                quaternary
                circle
                :aria-label="'解锁「' + row.task.title + '」的比例'"
                title="比例已固定，点击解锁"
                :disabled="reviewLocked"
                @click="unlockSlider(row.task.id)"
              >
                <template #icon><LockKeyhole :size="16" aria-hidden="true" /></template>
              </NButton>
              <span v-else-if="adjustableShares === 1" class="allocation-remainder muted">
                自动补足
              </span>
            </div>
            <div class="allocation-values">
              <output :for="'allocation-' + row.task.id">{{ row.percent }}%</output>
              <span class="muted">{{ reviewRecord ? row.duration : '—' }}</span>
            </div>
            <input
              :id="'allocation-' + row.task.id"
              type="range"
              min="0"
              :max="fixedShares.has(index) || !canAdjustShares ? 100 : remainingShare"
              step="1"
              :value="row.percent"
              :disabled="fixedShares.has(index) || !canAdjustShares"
              :aria-valuetext="
                row.percent +
                (reviewRecord ? '，' + row.duration : '') +
                (fixedShares.has(index) ? '，已固定' : '')
              "
              aria-describedby="allocation-help"
              @pointerdown="startSlider(index, false)"
              @pointercancel="finishSlider(index)"
              @keydown="handleSliderKey(index, $event)"
              @input="changeSlider(index, $event)"
              @change="commitSliderChange(index, $event)"
              @blur="finishSlider(index)"
            />
          </div>
        </template>
        <section v-if="candidates.length" class="supplement">
          <button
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
          <ul v-show="expanded" id="supplement-list">
            <li v-for="task in candidates" :key="task.id">
              <span>{{ task.title }}</span>
              <NButton
                size="small"
                quaternary
                :disabled="reviewLocked"
                :aria-label="'添加「' + task.title + '」'"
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
        <div class="allocation-buttons allocation-actions">
          <div class="allocation-buttons">
            <NButton quaternary :disabled="saving" @click="updateReviewOpen(false)"> 稍后 </NButton>
            <NButton v-if="allocationDraft" :disabled="!canAdjustShares" @click="averageRemaining">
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
  width: min(520px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  overflow: auto;
  box-sizing: border-box;
  padding: clamp(16px, 3vw, 24px);
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: var(--shadow-modal);
}
.single-record-modal {
  width: min(400px, calc(100vw - 32px));
}
.allocation-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.allocation-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.allocation-header h2:focus {
  outline: none;
}
.allocation-content {
  display: grid;
  gap: 14px;
}
.record-duration {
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
  font-size: clamp(35px, 8.5vw, 46px);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
}
.duration-long .duration-clock {
  padding-inline: 20px;
  font-size: clamp(18px, 5vw, 26px);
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
  border-color: var(--line-strong);
  background: var(--surface);
}
.duration-editor:focus-within {
  border-color: var(--primary);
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
.duration-adjustments {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
}
.duration-step {
  min-width: 60px;
  min-height: 36px;
  padding-inline: 8px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
  white-space: nowrap;
}
.duration-step:hover:not(:disabled) {
  background: var(--surface-3);
}
.duration-step:disabled {
  border-color: var(--line);
  background: transparent;
  color: var(--disabled);
  cursor: default;
}
.allocation-overview {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin: 0;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.allocation-overview strong,
.allocation-values output {
  color: var(--heading);
}
.allocation-help {
  margin: 0;
  font-size: 13px;
}
.allocation-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 12px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}
.allocation-row label,
.allocation-values output {
  font-weight: 600;
}
.allocation-task {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 8px;
  min-height: 28px;
}
.allocation-remainder {
  margin-inline-start: 4px;
  font-size: 12px;
}
.allocation-values {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}
.allocation-row input {
  grid-column: 1 / -1;
  width: 100%;
  height: 32px;
  margin: 0;
  accent-color: var(--primary);
  cursor: pointer;
  touch-action: pan-y;
}
.allocation-row input:disabled {
  cursor: default;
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
  justify-content: space-between;
}
.allocation-error {
  margin: 0;
  color: var(--danger);
}
</style>
