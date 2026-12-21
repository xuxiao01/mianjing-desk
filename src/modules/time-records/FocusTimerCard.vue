<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Pause, Play } from 'lucide-vue-next';
import { NButton, useDialog } from 'naive-ui';
import FocusStartDock from './FocusStartDock.vue';
import FocusPenguinFishing from './FocusPenguinFishing.vue';
import FocusRecordDialog from './FocusRecordDialog.vue';
import FocusRoundTasks from './FocusRoundTasks.vue';
import { focusModeLabels, isFocusMinutes } from './focusModel';
import type { FocusTask } from './focusTasks';
import { useFocusTimer } from './useFocusTimer';

const emit = defineEmits<{ startWarning: [message: string] }>();
defineProps<{ tasks: FocusTask[]; tasksUnavailable?: boolean }>();
const timer = useFocusTimer();
const dialog = useDialog();
const continueButton = ref<InstanceType<typeof NButton>>();
const startDock = ref<InstanceType<typeof FocusStartDock>>();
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
  running,
  time,
  saving,
  saveError,
  setMinutes,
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
const minutesInput = ref<number | null>(session.value.minutes);
watch(
  () => session.value.minutes,
  (value) => (minutesInput.value = value),
);
const countdown = computed(() => session.value.mode === 'countdown');
const validDuration = computed(() => isFocusMinutes(minutesInput.value));
const clockLabel = computed(() => {
  if (!countdown.value) return time.value;
  if (!locked.value && !validDuration.value) return '--:--';
  // Keep the original hour columns when a countdown crosses an hour boundary.
  const hours = Math.floor(session.value.minutes / 60);
  if (!hours) return time.value;
  const label = time.value.length === 5 ? '00:' + time.value : time.value;
  return label.padStart(String(hours).length + 6, '0');
});
const penguinState = computed(() => {
  if (session.value.pending) return 'finished';
  if (running.value) return 'running';
  return session.value.round ? 'paused' : 'idle';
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
  if (continueButton.value) continueButton.value.$el.focus({ preventScroll: true });
  else startDock.value?.focus();
}
</script>

<template>
  <section class="focus-card" aria-label="专注计时">
    <div v-if="locked" class="visually-hidden" role="status">
      {{ session.pending ? '本轮已结束' : running ? focusModeLabels[session.mode] : '已暂停' }}
      <span v-if="countdown"> · {{ session.minutes }} 分钟</span>
    </div>
    <div class="focus-stage">
      <span
        class="focus-clock"
        :class="{ 'focus-clock-long': clockLabel.length > 8 }"
        role="timer"
        :aria-label="clockLabel"
        aria-live="off"
      >
        <span
          v-for="(char, index) in clockLabel"
          :key="index"
          :class="{ 'clock-colon': char === ':' }"
          aria-hidden="true"
          >{{ char }}</span
        >
      </span>
      <FocusPenguinFishing :state="penguinState" />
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
    <p v-if="locked && accountMessage" class="focus-status focus-error" role="alert">
      {{ accountMessage }}
    </p>
    <slot />

    <div class="focus-footer">
      <template v-if="session.pending">
        <FocusRoundTasks :tasks="roundTasks" :parent="roundParent" />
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
              round
              type="primary"
              :disabled="saving || controlsBlocked"
              @click="setReviewOpen(true)"
            >
              {{ allocationDraft ? '继续分配' : '继续确认' }}
            </NButton>
            <NButton round :disabled="saving || controlsBlocked" @click="confirmDiscard"
              >放弃本轮</NButton
            >
          </template>
          <template v-else>
            <NButton
              round
              type="primary"
              :loading="saving"
              :disabled="saving || controlsBlocked"
              @click="retrySave"
            >
              重试保存
            </NButton>
            <NButton round :disabled="saving || controlsBlocked" @click="confirmDiscard"
              >放弃本轮</NButton
            >
          </template>
        </div>
      </template>
      <template v-else>
        <div v-if="session.round" class="focus-dock" role="group" aria-label="本轮专注">
          <FocusRoundTasks :tasks="roundTasks" :parent="roundParent" />
          <button
            type="button"
            class="dock-toggle"
            :title="running ? '暂停' : '继续'"
            :disabled="controlsBlocked"
            @click="toggle()"
          >
            <Pause v-if="running" :size="17" fill="currentColor" aria-hidden="true" />
            <Play v-else :size="17" fill="currentColor" aria-hidden="true" />
            <span class="visually-hidden">{{ running ? '暂停' : '继续' }}</span>
          </button>
          <NButton round type="primary" :disabled="controlsBlocked" @click="endRound">
            {{ countdown ? '结束本轮' : '结束并记录' }}
          </NButton>
        </div>
        <FocusStartDock
          v-else
          ref="startDock"
          class="focus-dock"
          :timer="timer"
          :tasks="tasks"
          :tasks-unavailable="tasksUnavailable"
          :minutes="minutesInput"
          @minutes="changeDuration"
          @warning="emit('startWarning', $event)"
        />
        <div v-if="saveError" class="focus-footer-status">
          <p class="focus-status muted" role="status">{{ saveError }}</p>
        </div>
      </template>
    </div>
    <slot name="today" />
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
  gap: 14px;
  min-width: 0;
  padding: clamp(20px, 2.5vw, 30px) clamp(12px, 2.5vw, 30px) 0;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: #fffefa;
  container: focus-timer / inline-size;
}
.focus-footer {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  justify-items: center;
  width: 100%;
  margin: 6px 0 12px;
}
.focus-footer-status {
  font-size: 13px;
  overflow-wrap: anywhere;
}
.focus-actions .n-button {
  min-height: 44px;
  min-width: clamp(105px, 25cqi, 148px);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.focus-dock {
  position: relative;
  display: flex;
  align-items: center;
  max-width: 100%;
  padding: 6px;
  gap: 6px;
  border: 1px solid #e5e4df;
  border-radius: 36px;
  background: var(--surface);
  box-shadow:
    0 5px 18px #2f271911,
    0 1px 2px #2f271911;
}
.focus-dock > .round-tasks::after {
  content: '';
  flex: none;
  width: 1px;
  height: 21px;
  margin-left: 6px;
  background: var(--line-strong);
}
.focus-dock :deep(.n-button) {
  flex: none;
  min-height: 44px;
  padding-inline: 21px;
}
.dock-toggle {
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  height: 44px;
  border: none;
  border-radius: 50%;
  color: var(--heading);
  background: transparent;
}
.dock-toggle:hover:enabled {
  background: var(--surface-2);
}
.focus-stage {
  --clock-size: min(13cqi, 210px);
  position: relative;
  display: grid;
  align-items: center;
  width: min(100%, 1620px);
  min-height: clamp(180px, 24cqi, 410px);
  text-align: center;
}
@container focus-timer (width < 620px) {
  .focus-stage {
    --clock-size: 18cqi;
    min-height: 0;
    row-gap: 8px;
  }
}
.focus-clock {
  display: flex;
  justify-content: center;
  align-items: center;
  height: calc(1.08 * var(--clock-size));
  color: var(--heading);
  font:
    700 var(--clock-size)/1.08 -apple-system,
    BlinkMacSystemFont,
    Arial,
    sans-serif;
  font-variant-numeric: tabular-nums;
}
.focus-clock > span {
  flex: none;
  width: 0.64em;
}
.focus-clock > .clock-colon {
  width: 0.24em;
}
.focus-clock-long {
  font-size: min(10cqi, var(--clock-size) * 84 / 108);
}
.focus-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 14px;
}
.focus-status {
  margin: 0;
  font-size: 13px;
  text-align: center;
}
.focus-error {
  color: var(--danger);
}
@container focus-timer (width < 450px) {
  .focus-dock {
    gap: 3px;
    padding: 4px;
  }
  .focus-dock :deep(.n-button) {
    padding-inline: 13px;
    font-size: 13px;
  }
  .focus-actions {
    gap: 8px;
  }
}
</style>
