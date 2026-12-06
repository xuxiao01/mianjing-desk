<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronDown, Pause, Play } from 'lucide-vue-next';
import { NButton, NInputNumber } from 'naive-ui';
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
const {
  session,
  locked,
  roundTask,
  running,
  time,
  progress,
  lastRecord,
  saving,
  saveError,
  setMode,
  setMinutes,
  selectTask,
  toggle,
  endRound,
  retrySave,
  discardPending,
} = useFocusTimer();
const currentTask = computed(() =>
  locked.value
    ? roundTask.value
    : props.tasks.find(({ id }) => id === session.value.selectedTaskId),
);
const showRoundTaskOption = computed(() => {
  const task = roundTask.value;
  return task && !props.tasks.some(({ id }) => id === task.id);
});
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

function changeTask(event: Event) {
  selectTask((event.currentTarget as HTMLSelectElement).value);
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

    <div class="focus-task-field">
      <label for="focus-task">选择任务</label>
      <div class="focus-task-select">
        <select
          id="focus-task"
          :value="currentTask?.id ?? ''"
          :title="currentTask?.title"
          :disabled="locked"
          @change="changeTask"
        >
          <option value="">自由专注</option>
          <option v-if="showRoundTaskOption && roundTask" :value="roundTask.id">
            {{ roundTask.title }}
          </option>
          <option v-for="task in tasks" :key="task.id" :value="task.id">{{ task.title }}</option>
        </select>
        <ChevronDown :size="16" aria-hidden="true" />
      </div>
    </div>

    <slot />

    <template v-if="session.pending">
      <p v-if="saving" class="focus-status" role="status">正在保存学习记录…</p>
      <p v-else class="focus-status focus-error" role="alert">
        {{ saveError || '学习记录保存失败，本轮用时已保留。' }}
      </p>
      <div class="focus-actions">
        <NButton type="primary" :loading="saving" :disabled="saving" @click="retrySave"
          >重试保存</NButton
        >
        <NButton :disabled="saving" @click="discardPending">放弃本轮</NButton>
      </div>
    </template>
    <template v-else>
      <div class="focus-actions">
        <NButton
          class="focus-primary"
          type="primary"
          :disabled="countdown && !validDuration && !session.round"
          @click="toggle(currentTask)"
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
      <p v-if="resultLabel || saveError" class="focus-status muted" role="status">
        {{ resultLabel || saveError }}
      </p>
    </template>
  </section>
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
.focus-task-field {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  width: min(320px, 100%);
  color: var(--muted);
  font-size: 13px;
}
.focus-task-select {
  position: relative;
  min-width: 0;
}
.focus-task-select select {
  appearance: none;
  width: 100%;
  min-width: 0;
  min-height: 36px;
  padding: 6px 32px 6px 11px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  text-overflow: ellipsis;
}
.focus-task-select select:disabled {
  background: var(--surface-2);
}
.focus-task-select select:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.focus-task-select svg {
  position: absolute;
  top: 50%;
  inset-inline-end: 10px;
  transform: translateY(-50%);
  pointer-events: none;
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
@media (max-width: 760px) {
  .focus-timer-header {
    align-items: stretch;
    flex-direction: column;
  }
  .focus-modes button,
  .focus-task-select select,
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
