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
import { attributionEnabled } from './focusAnalysis';
import FocusTaskRow from './FocusTaskRow.vue';
import { formatStudyTime } from './focusModel';
import {
  focusTaskTitleLimit,
  groupFocusChildren,
  useFocusTasks,
  type FocusTask,
} from './focusTasks';
import { useFocusTimer } from './useFocusTimer';
import { summarizeTaskFocus } from './focusTaskStats';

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
  roundParents,
  records,
  readFailed: recordsReadFailed,
  loadingRecords,
  loadLocalHistory,
  reloadRecords,
  selectTask,
} = useFocusTimer();
const dialog = useDialog();
const message = useMessage();
const draft = ref('');
const note = ref('');
const input = ref<HTMLInputElement>();
const card = ref<HTMLElement>();
const expanded = ref(new Set<string>());
const error = ref('');
const saving = ref(false);
const renameDraft = ref<{ id: string; title: string; note: string; addingChild?: boolean }>();
const renameOpen = ref(false);
const renameError = ref('');
const renameInput = ref<InputInst>();
let confirmation: DialogReactive | undefined;
let returnFocus: HTMLButtonElement | undefined;
const tasksById = computed(() => new Map(tasks.value.map((task) => [task.id, task])));
const groups = computed(() => groupFocusChildren(tasks.value));
const roots = computed(() =>
  tasks.value.filter((task) => !task.parentId || !tasksById.value.has(task.parentId)),
);
const pending = computed(() => roots.value.filter((task) => task.completedAt === null));
const completed = computed(() =>
  roots.value
    .filter((task) => task.completedAt !== null)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
);
const sections = computed(() => [
  { tasks: pending.value, completed: false, label: '待办任务' },
  ...(completed.value.length
    ? [{ tasks: completed.value, completed: true, label: '已完成任务' }]
    : []),
]);
const elapsedByTask = computed(() => {
  // Use the same rounding and historical parent attribution as the statistics page.
  const groups = summarizeTaskFocus(records.value, { start: 0, end: Infinity }, tasks.value);
  const totals = new Map<string, { elapsedMs: number; displayMinutes: number }>();
  for (const group of groups) {
    for (const { key, elapsedMs, displayMinutes } of [group, ...group.children]) {
      if (!key.startsWith('task:')) continue;
      const id = key.slice('task:'.length);
      const previous = totals.get(id);
      totals.set(id, {
        elapsedMs: (previous?.elapsedMs ?? 0) + elapsedMs,
        displayMinutes: (previous?.displayMinutes ?? 0) + displayMinutes,
      });
    }
  }
  return totals;
});
const roundTaskIds = computed(() => {
  const ids = new Set(roundTasks.value.map(({ id }) => id));
  for (const id of roundParents.value.keys()) ids.add(id);
  return ids;
});

onMounted(loadLocalHistory);
onBeforeUnmount(() => confirmation?.destroy());

function durationLabel(id: string) {
  if (recordsReadFailed.value || loadingRecords.value) return '—';
  const total = elapsedByTask.value.get(id);
  return formatStudyTime(total?.elapsedMs ?? 0, total?.displayMinutes);
}

const childrenOf = (id: string) => groups.value.get(id) ?? [];

function toggleBlock(task: FocusTask) {
  if (
    task.completedAt === null &&
    childrenOf(task.id).some((child) => child.completedAt === null)
  ) {
    return '请先完成全部子任务';
  }
  const parent = tasksById.value.get(task.parentId ?? '');
  if (task.completedAt !== null && parent && parent.completedAt !== null) {
    return '请先恢复父任务';
  }
}

function rowState(task: FocusTask) {
  const children = childrenOf(task.id);
  return {
    task,
    saving: saving.value,
    duration: durationLabel(task.id),
    inCurrentRound: roundTaskIds.value.has(task.id),
    toggleBlock: toggleBlock(task),
    hasChildren: children.length > 0,
    canAddChild: !task.parentId && task.completedAt === null,
    expanded: expanded.value.has(task.id),
  };
}

function toggleExpanded(id: string) {
  if (!expanded.value.delete(id)) expanded.value.add(id);
}

async function add() {
  if (!draft.value.trim() || readFailed.value || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    await addTask(draft.value, undefined, note.value.trim() || undefined);
    note.value = '';
    draft.value = '';
  } catch {
    error.value = '任务添加失败，请重试。';
  } finally {
    saving.value = false;
  }
  input.value?.focus({ preventScroll: true });
}

async function toggleTask(task: FocusTask) {
  if (roundTaskIds.value.has(task.id) || readFailed.value || saving.value || toggleBlock(task))
    return;
  saving.value = true;
  error.value = '';
  const complete = task.completedAt === null;
  try {
    await setTaskCompleted(task.id, complete);
  } catch {
    error.value = '任务完成状态保存失败，请重试。';
  } finally {
    saving.value = false;
    await nextTick();
    const target = task.parentId
      ? document.getElementById('focus-task-toggle-' + task.id)
      : card.value?.querySelector<HTMLElement>(
          complete ? '.done-tasks summary' : '.task-group-heading h2',
        );
    target?.focus({ preventScroll: true });
  }
}

function restoreDialogFocus() {
  const trigger = returnFocus;
  returnFocus = undefined;
  void nextTick(() =>
    (trigger?.isConnected ? trigger : input.value)?.focus({ preventScroll: true }),
  );
}

function editTask(task: FocusTask, trigger: HTMLButtonElement, addingChild = false) {
  if (renameDraft.value || confirmation || roundTaskIds.value.has(task.id)) return;
  returnFocus = trigger;
  renameDraft.value = {
    id: task.id,
    title: addingChild ? '' : task.title,
    note: addingChild ? '' : (task.attributionNote ?? ''),
    addingChild,
  };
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
    if (task.addingChild) {
      if ((await addTask(task.title, task.id, task.note.trim() || undefined)) === false) {
        renameError.value = '父任务已不存在。';
        return;
      }
      expanded.value.add(task.id);
    } else if (
      !(await renameTask(task.id, task.title, attributionEnabled ? task.note.trim() : undefined))
    ) {
      message.info('这项任务已不存在。');
    }
    renameOpen.value = false;
  } catch {
    renameError.value = task.addingChild
      ? '添加子任务失败，请检查父任务后重试。'
      : '改名失败，请重试。';
  } finally {
    saving.value = false;
  }
}

function afterRename() {
  renameDraft.value = undefined;
  restoreDialogFocus();
}

function confirmTaskRemoval(task: FocusTask, trigger: HTMLButtonElement) {
  if (
    renameDraft.value ||
    confirmation ||
    roundTaskIds.value.has(task.id) ||
    childrenOf(task.id).length
  )
    return;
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
        if (session.value.selectionMode !== 'multi' && session.value.selectedTaskId === task.id)
          selectTask('');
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
  <section ref="card" class="task-card" aria-label="任务管理">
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

      <details v-if="attributionEnabled" class="task-note">
        <summary>AI 归因说明（选填）</summary>
        <NInput
          v-model:value="note"
          type="textarea"
          :rows="2"
          :disabled="saving"
          :maxlength="300"
          placeholder="例如，为面试复习项目技术细节也属于简历准备"
        />
      </details>
      <p v-if="error" class="task-message task-error" role="alert">{{ error }}</p>
      <div v-if="recordsReadFailed" class="task-read-error">
        <p class="task-message" role="status">暂时无法读取专注时长。</p>
        <NButton size="small" @click="reloadRecords">重试读取</NButton>
      </div>
      <component
        :is="section.completed ? 'details' : 'div'"
        v-for="section in sections"
        :key="section.label"
        :class="{ 'done-tasks': section.completed }"
      >
        <summary v-if="section.completed" class="task-group-heading">
          <span class="task-done-title">
            <ChevronRight class="task-chevron" :size="16" aria-hidden="true" />
            已完成 <span class="task-count">{{ section.tasks.length }}</span>
          </span>
          <span class="task-time-heading">累计专注</span>
        </summary>
        <header v-else class="task-group-heading">
          <h2 tabindex="-1">
            待办 <span class="task-count">{{ section.tasks.length }}</span>
          </h2>
          <span class="task-time-heading">累计专注</span>
        </header>
        <ul v-if="section.tasks.length" class="task-list" :aria-label="section.label">
          <FocusTaskRow
            v-for="task in section.tasks"
            :key="task.id"
            v-bind="rowState(task)"
            @toggle="toggleTask(task)"
            @rename="editTask(task, $event)"
            @remove="confirmTaskRemoval(task, $event)"
            @add-child="editTask(task, $event, true)"
            @expand="toggleExpanded(task.id)"
          >
            <ul
              v-if="expanded.has(task.id) && childrenOf(task.id).length"
              class="task-list task-children"
              :aria-label="task.title + '的子任务'"
            >
              <FocusTaskRow
                v-for="child in childrenOf(task.id)"
                :key="child.id"
                v-bind="rowState(child)"
                @toggle="toggleTask(child)"
                @rename="editTask(child, $event)"
                @remove="confirmTaskRemoval(child, $event)"
              />
            </ul>
          </FocusTaskRow>
        </ul>
        <p v-else class="task-message empty-tasks">暂无待办任务</p>
      </component>
    </template>
  </section>
  <NModal
    v-model:show="renameOpen"
    preset="card"
    :title="renameDraft?.addingChild ? '添加子任务' : '改名任务'"
    style="width: 440px; max-width: calc(100vw - 32px)"
    role="dialog"
    aria-modal="true"
    :aria-label="renameDraft?.addingChild ? '添加子任务' : '改名任务'"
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
      <template v-if="attributionEnabled">
        <label for="focus-note">AI 归因说明（选填）</label>
        <NInput
          v-model:value="renameDraft.note"
          type="textarea"
          :rows="3"
          :input-props="{ id: 'focus-note' }"
          :disabled="saving"
          :maxlength="300"
          placeholder="分析时会提供给已授权的模型，请勿填写敏感信息"
        />
      </template>
      <p v-if="renameError" class="task-message task-error" role="alert">{{ renameError }}</p>
      <div class="task-rename-actions">
        <NButton :disabled="saving" @click="renameOpen = false">取消</NButton>
        <NButton type="primary" attr-type="submit" :disabled="saving || !renameDraft.title.trim()">
          {{ renameDraft.addingChild ? '添加' : '保存' }}
        </NButton>
      </div>
    </form>
  </NModal>
</template>

<style scoped>
.task-note {
  max-width: 500px;
  margin: -6px 0 16px;
  color: var(--muted);
  font-size: 13px;
}
.task-note summary {
  cursor: pointer;
  margin-bottom: 6px;
}
.task-card {
  min-width: 0;
  max-width: 860px;
  padding: clamp(16px, 2.2vw, 26px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}
.task-list.task-children {
  margin-inline-start: clamp(16px, 4vw, 36px);
  padding-inline-start: 4px;
  border-inline-start: 1px solid var(--line-strong);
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
