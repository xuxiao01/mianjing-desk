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
  type FocusTaskSnapshot,
} from './focusModel';
import { useFocusTimer } from './useFocusTimer';

const props = defineProps<{ tasks: FocusTaskSnapshot[] }>();
const timer = useFocusTimer();
const dialog = useDialog();
const continueButton = ref<InstanceType<typeof NButton>>();
const primaryButton = ref<InstanceType<typeof NButton>>();
const taskModes = [
  { value: 'single', label: '单任务' },
  { value: 'multi', label: '多任务' },
] as const;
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
  locked,
  roundTasks,
  running,
  time,
  progress,
  lastRecord,
  saving,
  saveError,
  setMode,
  setMinutes,
  selectTask,
  selectTasks,
  setTaskMode,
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
const taskMode = computed(() => session.value.taskMode ?? 'single');
const tasksById = computed(() => new Map(props.tasks.map((task) => [task.id, task])));
const currentTask = computed(() => tasksById.value.get(session.value.selectedTaskId ?? ''));
const selectedTasks = computed(() =>
  (session.value.selectedTaskIds ?? [])
    .map((id) => tasksById.value.get(id))
    .filter((task) => task !== undefined),
);
const taskOptions = computed(() =>
  props.tasks.map(({ id, title }) => ({ label: title, value: id })),
);
const singleTaskOptions = computed(() => [{ label: '自由专注', value: '' }, ...taskOptions.value]);
const startBlocked = computed(() => taskMode.value === 'multi' && selectedTasks.value.length < 2);
const minutesInput = ref<number | null>(session.value.minutes);
watch(
  () => session.value.minutes,
  (value) => (minutesInput.value = value),
);
const countdown = computed(() => session.value.mode === 'countdown');
const validDuration = computed(() => isFocusMinutes(minutesInput.value));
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
          :disabled="locked"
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
          :disabled="locked"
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
          :disabled="locked"
          @click="changeDuration(preset)"
        >
          {{ preset }} 分钟
        </NButton>
      </div>
      <p v-if="!validDuration && !locked" class="focus-status" role="status">请输入正整数分钟。</p>
    </div>

    <div class="focus-task-settings">
      <div class="focus-task-mode">
        <div class="focus-task-entry">
          <span id="focus-task-mode-label">任务模式</span>
          <div class="task-mode-buttons" role="group" aria-labelledby="focus-task-mode-label">
            <button
              v-for="mode in taskModes"
              :key="mode.value"
              type="button"
              :disabled="locked"
              :aria-pressed="taskMode === mode.value"
              @click="setTaskMode(mode.value)"
            >
              {{ mode.label }}
            </button>
          </div>
        </div>
      </div>
      <div class="focus-task-selection">
        <div class="focus-task-entry">
          <span id="focus-task-label">任务</span>
          <ul v-if="locked" class="focus-task-tags" role="list" aria-label="本轮任务">
            <li v-for="task in roundTasks" :key="task.id">{{ task.title }}</li>
            <li v-if="!roundTasks.length">自由专注</li>
          </ul>
          <NSelect
            v-else-if="taskMode === 'multi'"
            id="focus-task"
            class="focus-task-picker"
            :value="selectedTasks.map(({ id }) => id)"
            :options="taskOptions"
            :theme-overrides="taskSelectTheme"
            multiple
            max-tag-count="responsive"
            placement="top-start"
            placeholder="至少选择 2 个任务"
            aria-labelledby="focus-task-label"
            @update:value="selectTasks"
          />
          <NSelect
            v-else
            id="focus-task"
            class="focus-task-picker"
            :value="currentTask?.id ?? ''"
            :options="singleTaskOptions"
            :theme-overrides="taskSelectTheme"
            placement="top-start"
            aria-labelledby="focus-task-label"
            @update:value="selectTask"
          />
        </div>
      </div>
    </div>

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
              :disabled="saving"
              @click="setReviewOpen(true)"
            >
              {{ allocationDraft ? '继续分配' : '继续确认' }}
            </NButton>
            <NButton :disabled="saving" @click="confirmDiscard">放弃本轮</NButton>
          </template>
          <template v-else>
            <NButton type="primary" :loading="saving" :disabled="saving" @click="retrySave">
              重试保存
            </NButton>
            <NButton :disabled="saving" @click="confirmDiscard">放弃本轮</NButton>
          </template>
        </div>
      </template>
      <template v-else>
        <div class="focus-actions">
          <NButton
            ref="primaryButton"
            class="focus-primary"
            type="primary"
            :disabled="!session.round && (startBlocked || (countdown && !validDuration))"
            @click="toggle(currentTask, selectedTasks)"
          >
            <template #icon>
              <Pause v-if="running" :size="16" aria-hidden="true" />
              <Play v-else :size="16" aria-hidden="true" />
            </template>
            {{ primaryLabel }}
          </NButton>
          <NButton v-if="session.round" @click="endRound">
            {{ countdown ? '结束本轮' : '结束并记录' }}
          </NButton>
        </div>
        <div v-if="resultLabel || saveError" class="focus-footer-status">
          <p class="focus-status muted" role="status">{{ resultLabel || saveError }}</p>
        </div>
      </template>
    </div>
  </section>
  <FocusRecordDialog :timer="timer" @closed="restoreActionFocus" />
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
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
}
.focus-task-selection {
  flex: 1;
  min-width: 0;
}
.focus-task-mode + .focus-task-selection {
  padding-inline-start: 12px;
  border-inline-start: 1px solid var(--line-strong);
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
.task-mode-buttons {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding: 3px;
  border-radius: var(--radius);
  gap: 3px;
  background: var(--surface-3);
}
.task-mode-buttons button {
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.task-mode-buttons button[aria-pressed='true'] {
  border-color: var(--line-strong);
  background: var(--surface);
  color: var(--heading);
  opacity: 1;
}
.task-mode-buttons button:disabled {
  cursor: default;
}
.focus-task-tags {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.focus-task-tags li {
  max-width: 100%;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--surface-3);
  color: var(--text);
  line-height: 20px;
  overflow-wrap: anywhere;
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
  .focus-task-settings {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .focus-task-selection {
    flex: none;
  }
  .focus-task-mode + .focus-task-selection {
    padding-block-start: 8px;
    padding-inline-start: 0;
    border-block-start: 1px solid var(--line);
    border-inline-start: 0;
  }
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
  .task-mode-buttons button,
  .focus-task-picker :deep(.n-base-selection-label),
  .focus-task-picker :deep(.n-base-selection-tags),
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
