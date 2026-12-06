<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { ArrowLeft, ChevronRight, Plus } from 'lucide-vue-next';
import {
  NButton,
  NInput,
  NModal,
  useDialog,
  useMessage,
  type DialogReactive,
  type InputInst,
} from 'naive-ui';
import PageHeading from '@/shared/components/PageHeading.vue';
import FocusTaskRow from './FocusTaskRow.vue';
import { formatClock, formatStudyTime, minuteMs } from './focusModel';
import { focusTaskTitleLimit, useFocusTasks, type FocusTask } from './focusTasks';
import { useFocusTimer } from './useFocusTimer';
import { allocationRows, wholeSecondShares } from './focusAllocation';

const {
  tasks,
  loading,
  readFailed,
  reloadTasks,
  addTask,
  renameTask,
  removeTask,
  setTaskCompleted,
} = useFocusTasks();
const {
  session,
  roundTasks,
  running,
  currentElapsed,
  records,
  readFailed: recordsReadFailed,
  loadingRecords,
  reloadRecords,
  selectTask,
  selectTasks,
} = useFocusTimer();
const dialog = useDialog();
const message = useMessage();
const draft = ref('');
const input = ref<HTMLInputElement>();
const pendingHeading = ref<HTMLElement>();
const completedHeading = ref<HTMLElement>();
const error = ref('');
const saving = ref(false);
const renameDraft = ref<{ id: string; title: string }>();
const renameOpen = ref(false);
const renameError = ref('');
const renameInput = ref<InputInst>();
let confirmation: DialogReactive | undefined;
let returnFocus: HTMLButtonElement | undefined;
const pending = computed(() => tasks.value.filter((task) => task.completedAt === null));
const completed = computed(() =>
  tasks.value
    .filter((task) => task.completedAt !== null)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
);
const elapsedByTask = computed(() => {
  const totals = new Map<string, number>();
  let unassignedMs = 0;
  for (const record of records.value) {
    if (record.allocations) {
      for (const row of allocationRows(record)) {
        totals.set(row.task.id, (totals.get(row.task.id) ?? 0) + row.elapsedMs);
      }
    } else if (record.task?.id) {
      const { id } = record.task;
      totals.set(id, (totals.get(id) ?? 0) + record.elapsedMs);
    } else {
      unassignedMs += record.elapsedMs;
    }
  }
  const amounts = wholeSecondShares([...totals.values(), unassignedMs]);
  return new Map([...totals.keys()].map((id, index) => [id, amounts[index] * 1000]));
});
const roundTaskIds = computed(() => new Set(roundTasks.value.map(({ id }) => id)));
const roundSeconds = computed(() => Math.floor(currentElapsed.value / 1000));
const roundNote = computed(() => {
  const status = session.value.pending ? '待保存' : running.value ? '专注中' : '已暂停';
  return `${status} · 本轮 ${formatClock(roundSeconds.value, true)}`;
});

onMounted(reloadRecords);
onBeforeUnmount(() => confirmation?.destroy());

function durationLabel(id: string) {
  if (recordsReadFailed.value || loadingRecords.value) return '—';
  const elapsedMs = elapsedByTask.value.get(id) ?? 0;
  if (elapsedMs < 1000) return '0 秒';
  const hourMs = 60 * minuteMs;
  const hours = Math.floor(elapsedMs / hourMs);
  if (!hours) return formatStudyTime(elapsedMs);
  const remainder = elapsedMs % hourMs;
  return remainder < 1000 ? `${hours} 小时` : `${hours} 小时 ${formatStudyTime(remainder)}`;
}

async function add() {
  if (!draft.value.trim() || readFailed.value || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    await addTask(draft.value);
    draft.value = '';
  } catch {
    error.value = '任务添加失败，请重试。';
  } finally {
    saving.value = false;
  }
  input.value?.focus({ preventScroll: true });
}

async function toggleTask(task: FocusTask) {
  if (roundTaskIds.value.has(task.id) || readFailed.value || saving.value) return;
  saving.value = true;
  error.value = '';
  const complete = task.completedAt === null;
  try {
    await setTaskCompleted(task.id, complete);
    await nextTick();
    const heading = complete ? completedHeading.value : pendingHeading.value;
    heading?.focus({ preventScroll: true });
  } catch {
    error.value = '任务完成状态保存失败，请重试。';
  } finally {
    saving.value = false;
  }
}

function restoreDialogFocus() {
  const trigger = returnFocus;
  returnFocus = undefined;
  void nextTick(() =>
    (trigger?.isConnected ? trigger : input.value)?.focus({ preventScroll: true }),
  );
}

function editTask(task: FocusTask, trigger: HTMLButtonElement) {
  if (renameDraft.value || confirmation || roundTaskIds.value.has(task.id)) return;
  returnFocus = trigger;
  renameDraft.value = { id: task.id, title: task.title };
  renameError.value = '';
  renameOpen.value = true;
}

async function saveName() {
  const task = renameDraft.value;
  if (!task || !renameOpen.value || !task.title.trim() || saving.value) return;
  if (roundTaskIds.value.has(task.id)) {
    renameError.value = '本轮结束后可以改名。';
    return;
  }
  saving.value = true;
  try {
    if (!(await renameTask(task.id, task.title))) message.info('这项任务已不存在。');
    renameOpen.value = false;
  } catch {
    renameError.value = '改名失败，请重试。';
  } finally {
    saving.value = false;
  }
}

function afterRename() {
  renameDraft.value = undefined;
  restoreDialogFocus();
}

function confirmTaskRemoval(task: FocusTask, trigger: HTMLButtonElement) {
  if (renameDraft.value || confirmation || roundTaskIds.value.has(task.id)) return;
  returnFocus = trigger;
  confirmation = dialog.warning({
    title: '删除任务？',
    content: `「${task.title}」将从清单移除，之前的专注记录会保留。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      if (saving.value) return false;
      if (roundTaskIds.value.has(task.id)) {
        message.error('本轮结束后可以删除任务。');
        return false;
      }
      saving.value = true;
      try {
        if (!(await removeTask(task.id))) message.info('这项任务已不存在。');
        if (session.value.selectedTaskId === task.id) selectTask('');
        if (session.value.selectedTaskIds?.includes(task.id))
          selectTasks(session.value.selectedTaskIds.filter((id) => id !== task.id));
        return true;
      } catch {
        message.error('删除任务失败，请重试。');
        return false;
      } finally {
        saving.value = false;
      }
    },
    onAfterLeave: () => {
      confirmation = undefined;
      restoreDialogFocus();
    },
  });
}
</script>

<template>
  <PageHeading title="任务清单">
    <RouterLink v-slot="{ href, navigate }" to="/time-records" custom>
      <NButton tag="a" :href="href" @click="navigate">
        <template #icon><ArrowLeft :size="16" /></template>
        返回时间记录
      </NButton>
    </RouterLink>
  </PageHeading>
  <section class="task-card" aria-label="任务管理">
    <div v-if="readFailed" class="task-read-error">
      <p class="task-message" role="status">暂时无法读取任务清单。</p>
      <NButton size="small" @click="reloadTasks">重试读取</NButton>
    </div>
    <p v-else-if="loading" class="task-message" role="status">正在读取任务…</p>
    <template v-else>
      <form class="task-add" @submit.prevent="add">
        <input
          ref="input"
          v-model="draft"
          :disabled="saving"
          type="text"
          :maxlength="focusTaskTitleLimit"
          placeholder="输入任务名称"
          aria-label="任务名称"
          autocomplete="off"
        />
        <NButton attr-type="submit" type="primary" :disabled="saving || !draft.trim()">
          <template #icon><Plus :size="16" /></template>
          添加
        </NButton>
      </form>

      <p v-if="error" class="task-message task-error" role="alert">{{ error }}</p>
      <div v-if="recordsReadFailed" class="task-read-error">
        <p class="task-message" role="status">暂时无法读取专注时长。</p>
        <NButton size="small" @click="reloadRecords">重试读取</NButton>
      </div>
      <header class="task-group-heading">
        <h2 ref="pendingHeading" tabindex="-1">
          待办 <span class="task-count">{{ pending.length }}</span>
        </h2>
        <span class="task-time-heading">累计专注</span>
      </header>
      <ul v-if="pending.length" class="task-list" aria-label="待办任务">
        <FocusTaskRow
          v-for="task in pending"
          :key="task.id"
          :task="task"
          :saving="saving"
          :duration="durationLabel(task.id)"
          :round-note="roundTaskIds.has(task.id) ? roundNote : undefined"
          @toggle="toggleTask(task)"
          @rename="editTask(task, $event)"
          @remove="confirmTaskRemoval(task, $event)"
        />
      </ul>
      <p v-else class="task-message empty-tasks">暂无待办任务</p>

      <details v-if="completed.length" class="done-tasks">
        <summary ref="completedHeading" class="task-group-heading">
          <span class="task-done-title">
            <ChevronRight class="task-chevron" :size="16" aria-hidden="true" />
            已完成 <span class="task-count">{{ completed.length }}</span>
          </span>
          <span class="task-time-heading">累计专注</span>
        </summary>
        <ul class="task-list" aria-label="已完成任务">
          <FocusTaskRow
            v-for="task in completed"
            :key="task.id"
            :task="task"
            :saving="saving"
            :duration="durationLabel(task.id)"
            :round-note="roundTaskIds.has(task.id) ? roundNote : undefined"
            @toggle="toggleTask(task)"
            @rename="editTask(task, $event)"
            @remove="confirmTaskRemoval(task, $event)"
          />
        </ul>
      </details>
    </template>
  </section>
  <NModal
    v-model:show="renameOpen"
    preset="card"
    title="改名任务"
    class="task-rename-dialog"
    role="dialog"
    aria-modal="true"
    aria-label="改名任务"
    :auto-focus="false"
    :mask-closable="!saving"
    :close-on-esc="!saving"
    :closable="!saving"
    @after-enter="renameInput?.select()"
    @after-leave="afterRename"
  >
    <form v-if="renameDraft" class="task-rename-form" @submit.prevent="saveName">
      <label for="focus-task-new-title">任务名称</label>
      <NInput
        ref="renameInput"
        v-model:value="renameDraft.title"
        :disabled="saving"
        :maxlength="focusTaskTitleLimit"
        :input-props="{ id: 'focus-task-new-title', 'aria-required': 'true' }"
        :status="renameError ? 'error' : undefined"
        @update:value="renameError = ''"
      />
      <p v-if="renameError" class="task-message task-error" role="alert">{{ renameError }}</p>
      <div class="task-rename-actions">
        <NButton :disabled="saving" @click="renameOpen = false">取消</NButton>
        <NButton type="primary" attr-type="submit" :disabled="saving || !renameDraft.title.trim()">
          保存
        </NButton>
      </div>
    </form>
  </NModal>
</template>

<style scoped>
.task-card {
  min-width: 0;
  max-width: 860px;
  padding: clamp(16px, 2.2vw, 26px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}
.task-add {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  max-width: 500px;
  margin-bottom: 20px;
}
.task-add :is(input, .n-button) {
  min-height: 40px;
}
.task-add input {
  width: 100%;
  min-width: 0;
  padding: 6px 10px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--text);
}
.task-add input::placeholder,
.task-message {
  color: var(--muted);
}
.task-add input:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.task-read-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.task-message {
  margin: 10px 0 0;
  font-size: 13px;
}
.task-error {
  color: var(--danger);
}
.task-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.task-group-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 40px;
  padding: 6px 12px;
  border-radius: 6px;
  background: var(--surface-2);
}
.task-group-heading h2,
.task-done-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--heading);
  font-size: 14px;
  font-weight: 650;
}
.task-count {
  min-width: 21px;
  padding: 1px 5px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--surface);
  color: var(--muted);
  font-size: 12px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.task-time-heading {
  padding-inline-end: 52px;
  color: var(--muted);
  font-size: 12px;
}
.task-rename-dialog {
  width: min(440px, calc(100vw - 32px));
}
.task-rename-form {
  display: grid;
  gap: 8px;
}
.task-rename-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
.empty-tasks {
  margin: 0;
  padding: 20px 12px;
}
.done-tasks {
  margin-top: 14px;
}
.done-tasks summary {
  cursor: pointer;
  list-style: none;
}
.done-tasks summary::-webkit-details-marker {
  display: none;
}
.task-chevron {
  color: var(--muted);
}
.done-tasks[open] .task-chevron {
  transform: rotate(90deg);
}
@media (max-width: 760px) {
  .task-add :is(input, .n-button) {
    min-height: 44px;
  }
  .task-group-heading {
    padding-inline: 8px 6px;
  }
  .task-time-heading {
    padding-inline-end: 49px;
  }
}
</style>
