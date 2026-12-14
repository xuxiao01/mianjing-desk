<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Pause, Play } from 'lucide-vue-next';
import { NButton, NInputNumber, NSelect, useDialog, type SelectProps } from 'naive-ui';
import { palette } from '@/styles/palette';
import FocusRecordDialog from './FocusRecordDialog.vue';
import {
  focusModeLabels,
  focusModes,
  focusPresets,
  isFocusMinutes,
  tomatoLabels,
} from './focusModel';
import { groupFocusChildren, type FocusTask } from './focusTasks';
import { useFocusTimer } from './useFocusTimer';

const props = defineProps<{ tasks: FocusTask[]; tasksUnavailable?: boolean }>();
const timer = useFocusTimer();
const dialog = useDialog();
const continueButton = ref<InstanceType<typeof NButton>>();
const primaryButton = ref<InstanceType<typeof NButton>>();
const taskSelectTheme: SelectProps['themeOverrides'] = {
  peers: {
    InternalSelectMenu: {
      optionColorActive: palette['surface-2'],
      optionColorActivePending: palette['primary-soft'],
    },
  },
};
const {
  session,
  cloud,
  accountStatus,
  accountMessage,
  controlsBlocked,
  refreshAccount,
  locked,
  roundTasks,
  roundParent,
  roundParents,
  configureSelection,
  running,
  time,
  progress,
  lastRecord,
  saving,
  saveError,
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
  setReviewOpen,
} = timer;
const needsReview = computed(() => !!(allocationDraft.value || durationDraft.value));
const roundSummary = computed(() => {
  const parent = roundParent.value;
  const tasks = roundTasks.value;
  if (parent) {
    return { title: parent.title, items: tasks.filter(({ id }) => id !== parent.id) };
  }
  if (tasks.length > 1) return { title: '', items: tasks };
  return { title: tasks[0]?.title ?? '自由专注', items: [] };
});
const tasksById = computed(() => new Map(props.tasks.map((task) => [task.id, task])));
const childrenByParent = computed(() => groupFocusChildren(props.tasks));
const currentTask = computed(() => {
  const task = tasksById.value.get(session.value.selectedTaskId ?? '');
  return !props.tasksUnavailable && task?.completedAt === null && !task.parentId ? task : undefined;
});
const availableChildren = computed(() =>
  (childrenByParent.value.get(currentTask.value?.id ?? '') ?? []).filter(
    ({ completedAt }) => completedAt === null,
  ),
);
const excluded = computed(() => new Set(session.value.excludedSubtaskIds ?? []));
const participants = computed(() =>
  availableChildren.value.filter(({ id }) => !excluded.value.has(id)),
);
const taskOptions = computed(() => {
  const options = [{ label: '自由专注', value: '' }];
  if (props.tasksUnavailable) return options;
  for (const task of props.tasks) {
    if (task.completedAt === null && !task.parentId)
      options.push({ label: task.title, value: task.id });
  }
  return options;
});
const missingTask = computed(() => !!session.value.selectedTaskId && !currentTask.value);
const noParticipants = computed(
  () => availableChildren.value.length > 0 && !participants.value.length,
);
const multi = computed(() => session.value.selectionMode === 'multi');
const parentIds = computed(() => session.value.selectedParentIds ?? []);
const multiExcluded = computed(() => new Set(session.value.multiExcludedSubtaskIds));
const groups = computed(() =>
  parentIds.value.flatMap((id) => {
    const task = tasksById.value.get(id);
    if (!task || task.parentId || task.completedAt !== null) return [];
    const children = (childrenByParent.value.get(id) ?? []).filter(
      (child) => child.completedAt === null,
    );
    const selected = children.filter((child) => !multiExcluded.value.has(child.id));
    return [{ parentTask: { id, title: task.title }, children, selected }];
  }),
);
const multiItems = computed(() =>
  groups.value.flatMap(({ parentTask, children, selected }) =>
    (children.length ? selected : [parentTask]).map(({ id, title }) => ({ id, title, parentTask })),
  ),
);
const multiWarning = computed(() => {
  if (props.tasksUnavailable) return '任务暂时不可用，请稍后重试。';
  if (parentIds.value.length !== groups.value.length)
    return '部分父任务已完成或已删除，请重新选择。';
  if (groups.value.length < 2) return '请选择至少两个父任务。';
  if (groups.value.some((group) => group.children.length && !group.selected.length))
    return '每个有子任务的分组至少勾选一项。';
  if (multiItems.value.length > 1000) return '本轮最多选择 1000 项。';
  return '';
});
const startBlocked = computed(() =>
  multi.value ? !!multiWarning.value : missingTask.value || noParticipants.value,
);
const summaryGroups = computed(() =>
  [...roundParents.value.values()].map((parent) => ({
    ...parent,
    children: roundTasks.value.filter(
      (item) => item.parentTask?.id === parent.id && item.id !== parent.id,
    ),
  })),
);
function changeParents(ids: string[]) {
  const valid = ids.filter((id) => {
    const task = tasksById.value.get(id);
    return task && !task.parentId && task.completedAt === null;
  });
  const previous = new Set(parentIds.value);
  const retained = new Set(valid.filter((id) => previous.has(id)));
  configureSelection({
    selectedParentIds: valid,
    multiExcludedSubtaskIds: [...multiExcluded.value].filter((id) =>
      retained.has(tasksById.value.get(id)?.parentId ?? ''),
    ),
  });
}
function setChecked(children: FocusTask[], checked: boolean) {
  const next = new Set(multiExcluded.value);
  for (const child of children) {
    if (checked) next.delete(child.id);
    else next.add(child.id);
  }
  configureSelection({ multiExcludedSubtaskIds: [...next] });
}
watch(
  [() => session.value.selectedTaskId, tasksById, locked, () => props.tasksUnavailable, multi],
  ([id, tasks, roundLocked, unavailable]) => {
    if (multi.value || !id || roundLocked || unavailable) return;
    const task = tasks.get(id);
    if (!task) return;
    if (task.completedAt !== null) {
      selectTask('');
      return;
    }
    if (!task.parentId) return;
    const parent = tasks.get(task.parentId);
    if (!parent || parent.parentId || parent.completedAt !== null) {
      selectTask('');
      return;
    }
    // A previously selected child stays selected within its parent's checklist.
    const siblings = (childrenByParent.value.get(parent.id) ?? [])
      .filter((child) => child.id !== task.id)
      .map((child) => child.id);
    selectTask(parent.id, siblings);
  },
  { immediate: true },
);
const minutesInput = ref<number | null>(session.value.minutes);
watch(
  () => session.value.minutes,
  (value) => (minutesInput.value = value),
);
const countdown = computed(() => session.value.mode === 'countdown');
const validDuration = computed(() => isFocusMinutes(minutesInput.value));
const canStart = computed(() => !startBlocked.value && (!countdown.value || validDuration.value));
const clockLabel = computed(() =>
  countdown.value && !locked.value && !validDuration.value ? '--:--' : time.value,
);
const primaryLabel = computed(() => {
  if (running.value) return '暂停';
  return session.value.round ? '继续' : '开始专注';
});
const resultLabel = computed(() => {
  const record = lastRecord.value;
  if (!record) return '';
  if (!record.reward) return '已记录本轮实际用时';
  const { count, grade } = record.reward;
  return `本轮完成，获得 ${count} 枚${tomatoLabels[grade]}`;
});

function toggleSubtask(id: string) {
  const next = new Set(excluded.value);
  if (!next.delete(id)) next.add(id);
  excludeSubtasks([...next]);
}

function toggleRound() {
  if (locked.value) {
    toggle();
    return;
  }
  if (!canStart.value) return;
  if (multi.value) return toggle(undefined, multiItems.value);
  const task = currentTask.value;
  const hasSelection = availableChildren.value.length > 0;
  toggle(task, hasSelection ? participants.value : undefined, hasSelection ? task : undefined);
}

function changeDuration(value: number | null) {
  minutesInput.value = value;
  if (isFocusMinutes(value)) setMinutes(value);
}

function confirmDiscard() {
  dialog.warning({
    title: '放弃本轮专注？',
    content: '本轮专注时长和番茄将不计入学习记录。',
    positiveText: '放弃本轮',
    negativeText: '保留草稿',
    onPositiveClick: discardPending,
  });
}

function restoreActionFocus() {
  (continueButton.value ?? primaryButton.value)?.$el.focus({ preventScroll: true });
}
</script>

<template>
  <section class="focus-card" aria-labelledby="focus-timer-heading">
    <header class="focus-timer-header">
      <h2 id="focus-timer-heading">专注计时</h2>
      <div class="focus-modes" role="group" aria-label="计时模式">
        <button
          v-for="mode in focusModes"
          :key="mode"
          type="button"
          :disabled="locked || controlsBlocked"
          :aria-pressed="session.mode === mode"
          @click="setMode(mode)"
        >
          {{ focusModeLabels[mode] }}
        </button>
      </div>
    </header>

    <div class="focus-dial" :style="{ '--focus-progress': `${progress}%` }">
      <div class="focus-dial-face">
        <span
          class="focus-clock"
          :class="{ 'focus-clock-long': clockLabel.length > 8 }"
          role="timer"
          aria-live="off"
          >{{ clockLabel }}</span
        >
      </div>
    </div>

    <div v-if="countdown" class="duration-controls">
      <div class="duration-field">
        <label for="focus-duration">时长</label>
        <NInputNumber
          :value="minutesInput"
          :min="1"
          :step="1"
          :disabled="locked || controlsBlocked"
          :input-props="{ id: 'focus-duration', inputmode: 'numeric' }"
          @update:value="changeDuration"
        />
        <span>分钟</span>
      </div>
      <div class="duration-presets" role="group" aria-label="时长预设">
        <NButton
          v-for="preset in focusPresets"
          :key="preset"
          :type="minutesInput === preset ? 'primary' : 'default'"
          :aria-pressed="minutesInput === preset"
          :disabled="locked || controlsBlocked"
          @click="changeDuration(preset)"
        >
          {{ preset }} 分钟
        </NButton>
      </div>
      <p v-if="!validDuration && !locked" class="focus-status" role="status">请输入正整数分钟。</p>
    </div>

    <div v-if="locked && multi" class="focus-task-summary" role="group" aria-label="本轮任务">
      <div class="focus-task-summary-heading">本轮任务 · {{ summaryGroups.length }} 个父任务</div>
      <div v-for="group in summaryGroups" :key="group.id" class="focus-task-summary-heading">
        <strong>{{ group.title }}</strong>
        <span>{{ group.children.map((child) => child.title).join(' · ') || '直接计时' }}</span>
      </div>
    </div>
    <div
      v-else-if="locked"
      class="focus-task-summary"
      role="group"
      aria-labelledby="round-task-label"
    >
      <div class="focus-task-summary-heading">
        <span id="round-task-label">本轮任务</span>
        <strong v-if="roundSummary.title">{{ roundSummary.title }}</strong>
      </div>
      <ul
        v-if="roundSummary.items.length"
        class="focus-task-summary-items"
        role="list"
        aria-label="本轮参与任务"
      >
        <li v-for="task in roundSummary.items" :key="task.id">{{ task.title }}</li>
      </ul>
    </div>
    <div v-else class="focus-task-settings">
      <div class="task-mode-row">
        <div class="focus-modes task-modes" role="group" aria-label="任务模式">
          <button
            type="button"
            :aria-pressed="!multi"
            :disabled="controlsBlocked"
            @click="multi && configureSelection({ selectionMode: 'single' })"
          >
            单任务
          </button>
          <button
            type="button"
            :aria-pressed="multi"
            :disabled="controlsBlocked"
            @click="!multi && configureSelection({ selectionMode: 'multi' })"
          >
            多任务
          </button>
        </div>
        <span v-if="multi && groups.length"
          >{{ groups.length }} 个父任务 · 已选 {{ multiItems.length }} 项</span
        >
      </div>
      <template v-if="multi">
        <div class="focus-task-entry">
          <span id="focus-task-label">父任务</span>
          <NSelect
            id="focus-task"
            class="focus-task-picker"
            multiple
            filterable
            clearable
            :value="parentIds"
            :options="taskOptions.slice(1)"
            :disabled="controlsBlocked || tasksUnavailable"
            placeholder="搜索或选择多个父任务"
            :theme-overrides="taskSelectTheme"
            placement="top-start"
            aria-labelledby="focus-task-label"
            @update:value="changeParents($event ?? [])"
          />
        </div>
        <details v-for="group in groups" :key="group.parentTask.id" class="task-group" open>
          <summary>
            <strong>{{ group.parentTask.title }}</strong>
            <span v-if="group.children.length"
              >已选 {{ group.selected.length }}/{{ group.children.length }}</span
            >
            <span v-else>直接计时</span>
          </summary>
          <div
            v-if="group.children.length"
            class="focus-subtask-options"
            role="group"
            :aria-label="group.parentTask.title"
          >
            <label v-if="group.children.length > 1" class="group-toggle">
              <input
                type="checkbox"
                :aria-label="'全选' + group.parentTask.title"
                :checked="group.selected.length === group.children.length"
                :indeterminate="
                  !!group.selected.length && group.selected.length !== group.children.length
                "
                :disabled="controlsBlocked"
                @change="
                  setChecked(group.children, group.selected.length !== group.children.length)
                "
              />
              全选
            </label>
            <label v-for="child in group.children" :key="child.id">
              <input
                type="checkbox"
                :checked="!multiExcluded.has(child.id)"
                :disabled="controlsBlocked"
                @change="setChecked([child], multiExcluded.has(child.id))"
              />
              <span>{{ child.title }}</span>
            </label>
          </div>
        </details>
        <p v-if="multiWarning" class="focus-task-warning" role="status">{{ multiWarning }}</p>
      </template>
      <template v-else>
        <div class="focus-task-entry">
          <span id="focus-task-label">任务</span>
          <NSelect
            id="focus-task"
            class="focus-task-picker"
            :value="currentTask?.id ?? (missingTask ? null : '')"
            :options="taskOptions"
            :disabled="controlsBlocked"
            :theme-overrides="taskSelectTheme"
            placement="top-start"
            aria-labelledby="focus-task-label"
            @update:value="selectTask($event)"
          />
        </div>
        <fieldset v-if="availableChildren.length" class="focus-subtasks">
          <legend>本轮子任务 · 已选 {{ participants.length }} 项</legend>
          <div class="focus-subtask-options">
            <label v-for="child in availableChildren" :key="child.id">
              <input
                type="checkbox"
                :checked="!excluded.has(child.id)"
                :disabled="controlsBlocked"
                @change="toggleSubtask(child.id)"
              />
              <span>{{ child.title }}</span>
            </label>
          </div>
        </fieldset>
        <p v-if="startBlocked" class="focus-task-warning" role="status">
          {{ missingTask ? '请选择可用的任务或自由专注。' : '请至少选择一项子任务。' }}
        </p>
      </template>
    </div>

    <p v-if="cloud && accountStatus === 'loading'" class="focus-status" role="status">
      正在同步本轮专注…
    </p>
    <p
      v-else-if="cloud && accountStatus === 'offline'"
      class="focus-status focus-error"
      role="status"
    >
      账号计时暂时离线。
      <NButton text @click="refreshAccount">重试同步</NButton>
    </p>
    <p v-if="accountMessage" class="focus-status focus-error" role="alert">{{ accountMessage }}</p>
    <slot />

    <div class="focus-footer">
      <template v-if="session.pending">
        <div class="focus-footer-status">
          <p v-if="saving" class="focus-status" role="status">正在保存学习记录…</p>
          <p v-else-if="needsReview && !saveError" class="focus-status" role="status">
            {{
              allocationDraft ? '本轮已结束，等待分配任务时长。' : '本轮已结束，等待确认记录用时。'
            }}
          </p>
          <p
            v-if="!saving && !reviewOpen && (saveError || !needsReview)"
            class="focus-status focus-error"
            role="alert"
          >
            {{ saveError || '学习记录保存失败，本轮用时已保留。' }}
          </p>
        </div>
        <div class="focus-actions">
          <template v-if="needsReview">
            <NButton
              ref="continueButton"
              type="primary"
              :disabled="saving || controlsBlocked"
              @click="setReviewOpen(true)"
            >
              {{ allocationDraft ? '继续分配' : '继续确认' }}
            </NButton>
            <NButton :disabled="saving || controlsBlocked" @click="confirmDiscard"
              >放弃本轮</NButton
            >
          </template>
          <template v-else>
            <NButton
              type="primary"
              :loading="saving"
              :disabled="saving || controlsBlocked"
              @click="retrySave"
            >
              重试保存
            </NButton>
            <NButton :disabled="saving || controlsBlocked" @click="confirmDiscard"
              >放弃本轮</NButton
            >
          </template>
        </div>
      </template>
      <template v-else>
        <div class="focus-actions">
          <NButton
            ref="primaryButton"
            class="focus-primary"
            type="primary"
            :disabled="controlsBlocked || (!session.round && !canStart)"
            @click="toggleRound"
          >
            <template #icon>
              <Pause v-if="running" :size="16" aria-hidden="true" />
              <Play v-else :size="16" aria-hidden="true" />
            </template>
            {{ primaryLabel }}
          </NButton>
          <NButton v-if="session.round" :disabled="controlsBlocked" @click="endRound">
            {{ countdown ? '结束本轮' : '结束并记录' }}
          </NButton>
        </div>
        <div v-if="resultLabel || saveError" class="focus-footer-status">
          <p class="focus-status muted" role="status">{{ resultLabel || saveError }}</p>
        </div>
      </template>
    </div>
  </section>
  <FocusRecordDialog
    :timer="timer"
    :siblings="tasksUnavailable ? [] : tasks"
    @closed="restoreActionFocus"
  />
</template>

<style scoped>
.focus-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  min-width: 0;
  padding: clamp(16px, 2.2vw, 26px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  container: focus-timer / inline-size;
}
.focus-task-settings {
  display: grid;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
}
.task-mode-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 10px;
  color: var(--muted);
  font-size: 12px;
}
.task-mode-row .task-modes {
  background: var(--line);
}
.task-mode-row .task-modes button {
  min-height: 28px;
  font-size: 13px;
}
.task-group {
  border-top: 1px solid var(--line);
  font-size: 13px;
  min-width: 0;
}
.task-group summary {
  cursor: pointer;
  padding: 8px 0 4px;
  overflow-wrap: anywhere;
}
.task-group summary span {
  float: right;
  color: var(--muted);
  font-size: 12px;
}
.task-group .group-toggle {
  border-color: transparent;
  background: transparent;
}
.focus-task-settings {
  grid-template-columns: minmax(0, 1fr);
}
.focus-task-warning {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.focus-subtasks {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.focus-subtasks legend {
  margin-bottom: 4px;
  padding: 0;
  color: var(--muted);
  font-size: 12px;
}
.focus-subtask-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.focus-subtask-options label {
  display: flex;
  min-width: 0;
  min-height: 36px;
  align-items: center;
  gap: 6px;
  padding-inline: 8px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--surface);
  font-size: 13px;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.focus-subtask-options input {
  flex: none;
  margin: 0;
  accent-color: var(--primary);
}
.focus-footer {
  display: flex;
  align-items: center;
  gap: 8px 12px;
  width: 100%;
}
.focus-footer-status {
  display: grid;
  min-width: 0;
  gap: 4px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.focus-footer-status .focus-status {
  text-align: start;
}
.focus-footer > .focus-actions {
  order: 1;
  justify-content: flex-end;
  margin-inline-start: auto;
}
.focus-footer :deep(.n-button) {
  min-height: var(--focus-toolbar-action-height, 40px);
}
.focus-timer-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  width: 100%;
}
.focus-timer-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
  color: var(--heading);
}
.focus-modes {
  display: inline-grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  max-width: 100%;
  padding: 3px;
  border-radius: 8px;
  background: var(--surface-2);
}
.focus-modes button {
  min-height: 34px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  white-space: nowrap;
}
.focus-modes button[aria-pressed='true'] {
  border-color: var(--line-strong);
  background: var(--surface);
  color: var(--heading);
  opacity: 1;
}
.focus-dial {
  display: grid;
  width: min(250px, 100%);
  aspect-ratio: 1;
  margin: 6px 0;
  padding: 4px;
  border-radius: 50%;
  background: conic-gradient(var(--primary) var(--focus-progress), var(--line-strong) 0);
}
.focus-dial-face {
  display: grid;
  place-items: center;
  min-width: 0;
  border-radius: 50%;
  background: var(--surface);
}
.focus-clock {
  color: var(--heading);
  font-size: clamp(30px, 4vw, 54px);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.035em;
  line-height: 1;
}
.focus-clock-long {
  max-width: 90%;
  overflow-wrap: anywhere;
  font-size: 30px;
  text-align: center;
}
.duration-controls {
  display: grid;
  justify-items: center;
  gap: 10px;
}
.duration-field {
  display: flex;
  align-items: center;
  gap: 8px;
}
.duration-field .n-input-number {
  width: 104px;
}
.focus-task-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--muted);
  font-size: 13px;
}
.focus-task-entry > span {
  flex: none;
}
.focus-task-summary {
  display: grid;
  gap: 4px;
  width: 100%;
  min-width: 0;
  padding-block-start: 12px;
  border-block-start: 1px solid var(--line);
  color: var(--muted);
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.focus-task-summary-heading,
.focus-task-summary-items {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
}
.focus-task-summary-heading strong {
  min-width: 0;
  color: var(--heading);
  font-size: 15px;
  font-weight: 650;
}
.focus-task-summary-items {
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.focus-task-summary-items li {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}
.focus-task-summary-items li + li::before {
  flex: none;
  content: '·' / '';
}
.focus-task-picker {
  flex: 1;
  min-width: 0;
}
.duration-presets,
.focus-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
.focus-actions .n-button {
  min-height: 40px;
}
.focus-primary {
  min-width: 148px;
}
.focus-status {
  margin: 0;
  font-size: 13px;
  text-align: center;
}
.focus-error {
  color: var(--danger);
}
@container focus-timer (width < 520px) {
  .focus-footer {
    flex-direction: column;
    align-items: stretch;
  }
}
@media (max-width: 760px) {
  .focus-card {
    --focus-toolbar-action-height: 44px;
  }
  .focus-timer-header {
    align-items: stretch;
    flex-direction: column;
  }
  .focus-modes button,
  .focus-task-picker :deep(.n-base-selection-label),
  .focus-subtask-options label,
  .focus-actions .n-button,
  .duration-presets .n-button {
    min-height: 44px;
  }
  .focus-dial {
    width: min(218px, 100%);
  }
  .focus-clock {
    font-size: 42px;
  }
  .focus-clock-long {
    font-size: 28px;
  }
}
</style>
