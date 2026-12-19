<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { Check, ChevronDown, Layers, Play, Search, Timer, X } from 'lucide-vue-next';
import { NButton, NInputNumber, NPopover } from 'naive-ui';
import { focusModeLabels, focusModes, focusPresets, isFocusMinutes } from './focusModel';
import { groupFocusChildren, type FocusTask } from './focusTasks';
import type { useFocusTimer } from './useFocusTimer';

const props = defineProps<{
  timer: ReturnType<typeof useFocusTimer>;
  tasks: FocusTask[];
  tasksUnavailable?: boolean;
  minutes: number | null;
}>();
const emit = defineEmits<{ minutes: [value: number | null]; warning: [message: string] }>();
const {
  session,
  controlsBlocked,
  locked,
  setMode,
  configureSelection,
  selectTask,
  excludeSubtasks,
  toggle,
} = props.timer;
const startButton = ref<InstanceType<typeof NButton>>();
defineExpose({ focus: () => startButton.value?.$el.focus({ preventScroll: true }) });

const tasksById = computed(() => new Map(props.tasks.map((task) => [task.id, task])));
const search = ref('');
const multi = computed(() => session.value.selectionMode === 'multi');
const parentIds = computed(() => session.value.selectedParentIds ?? []);
const excluded = computed(
  () =>
    new Set(multi.value ? session.value.multiExcludedSubtaskIds : session.value.excludedSubtaskIds),
);
const pending = computed(() => props.tasks.filter((task) => task.completedAt === null));
const childrenByParent = computed(() => groupFocusChildren(pending.value));
const options = computed(() => {
  if (props.tasksUnavailable) return [];
  return pending.value
    .filter((task) => !task.parentId)
    .map((task) => {
      const items = childrenByParent.value.get(task.id) ?? [];
      return {
        task,
        children: items,
        selected: items.filter((item) => !excluded.value.has(item.id)),
      };
    });
});
const visibleOptions = computed(() => {
  const term = search.value.trim().toLowerCase();
  if (!term) return options.value;
  return options.value.filter(
    ({ task, children }) =>
      task.title.toLowerCase().includes(term) ||
      children.some((child) => child.title.toLowerCase().includes(term)),
  );
});
const groups = computed(() => {
  const available = new Map(options.value.map((group) => [group.task.id, group]));
  const ids = multi.value ? parentIds.value : [session.value.selectedTaskId ?? ''];
  return ids.flatMap((id) => available.get(id) ?? []);
});
const taskTitle = computed(() => {
  if (groups.value.length) return groups.value.map(({ task }) => task.title).join(' · ');
  if (multi.value) return '多任务';
  return session.value.selectedTaskId ? '选择任务' : '自由专注';
});
const count = computed(() =>
  groups.value.reduce((sum, group) => sum + (group.children.length ? group.selected.length : 1), 0),
);

function checked(id: string) {
  return multi.value ? parentIds.value.includes(id) : session.value.selectedTaskId === id;
}
function choose(id: string) {
  if (!multi.value) return selectTask(id);
  changeParents(
    checked(id) ? parentIds.value.filter((item) => item !== id) : [...parentIds.value, id],
  );
}
function changeParents(ids: string[]) {
  const valid = ids.filter((id) => {
    const task = tasksById.value.get(id);
    return task && !task.parentId && task.completedAt === null;
  });
  const previous = new Set(parentIds.value);
  const retained = new Set(valid.filter((id) => previous.has(id)));
  configureSelection({
    selectedParentIds: valid,
    multiExcludedSubtaskIds: [...excluded.value].filter((id) =>
      retained.has(tasksById.value.get(id)?.parentId ?? ''),
    ),
  });
}
function setChecked(children: FocusTask[], checked: boolean) {
  const next = new Set(excluded.value);
  for (const child of children) {
    if (checked) next.delete(child.id);
    else next.add(child.id);
  }
  if (multi.value) configureSelection({ multiExcludedSubtaskIds: [...next] });
  else excludeSubtasks([...next]);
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

type Picker = 'mode' | 'tasks';
const open = ref<Picker | null>(null);
const panelId = useId();
const panel = ref<HTMLElement>();
const triggers = ref<HTMLElement>();
function close(restore = false) {
  const previous = open.value;
  open.value = null;
  search.value = '';
  if (restore && previous)
    triggers.value
      ?.querySelector<HTMLButtonElement>('[data-picker="' + previous + '"]')
      ?.focus({ preventScroll: true });
}
async function show(picker: Picker) {
  if (open.value === picker) return close(true);
  search.value = '';
  open.value = picker;
  await nextTick();
  panel.value?.focus({ preventScroll: true });
}
function outside(event: MouseEvent) {
  if (!triggers.value?.contains(event.target as Node)) close();
}
function start() {
  close();
  if (controlsBlocked.value || locked.value) return;
  if (session.value.mode === 'countdown' && !isFocusMinutes(props.minutes)) {
    emit('warning', '请输入正整数分钟。');
    return;
  }
  if (session.value.mode === 'countdown' && props.minutes !== session.value.minutes) {
    emit('warning', '倒计时时长尚未同步，请重新设置。');
    return;
  }
  if (props.tasksUnavailable && (multi.value || session.value.selectedTaskId)) {
    emit('warning', '任务暂时不可用，请稍后重试。');
    return;
  }
  if (multi.value && parentIds.value.length !== groups.value.length) {
    emit('warning', '部分父任务已完成或已删除，请重新选择。');
    return;
  }
  if (multi.value && groups.value.length < 2) {
    emit('warning', '多任务模式下，请至少选择两个父任务。');
    return;
  }
  if (!multi.value && session.value.selectedTaskId && !groups.value.length) {
    emit('warning', '请选择可用的任务或自由专注。');
    return;
  }
  const empty = groups.value.find((group) => group.children.length && !group.selected.length);
  if (empty) {
    emit(
      'warning',
      multi.value ? `请为「${empty.task.title}」至少勾选一项子任务。` : '请至少选择一项子任务。',
    );
    return;
  }
  if (multi.value) {
    if (count.value > 1000) {
      emit('warning', '本轮最多选择 1000 项。');
      return;
    }
    const items = groups.value.flatMap(({ task, children, selected }) =>
      (children.length ? selected : [task]).map(({ id, title }) => ({
        id,
        title,
        parentTask: { id: task.id, title: task.title },
      })),
    );
    return toggle(undefined, items);
  }
  const group = groups.value[0];
  if (group?.children.length) toggle(group.task, group.selected, group.task);
  else toggle(group?.task);
}
</script>

<template>
  <div class="start-dock" role="group" aria-label="准备专注">
    <NPopover
      raw
      style="background: transparent; box-shadow: none; padding-block: 6px"
      trigger="manual"
      placement="top"
      :show-arrow="false"
      :show="!!open"
      :animated="false"
      @clickoutside="outside"
    >
      <template #trigger>
        <div class="start-controls">
          <div ref="triggers" class="start-triggers" @keydown.esc="close(true)">
            <button
              type="button"
              data-picker="mode"
              :disabled="controlsBlocked"
              aria-haspopup="dialog"
              :aria-expanded="open === 'mode'"
              :aria-controls="open === 'mode' ? panelId : undefined"
              @click="show('mode')"
            >
              <Timer class="lead" :size="18" aria-hidden="true" />
              {{ focusModeLabels[session.mode] }}
              <ChevronDown :size="15" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-picker="tasks"
              :disabled="controlsBlocked"
              aria-haspopup="dialog"
              :aria-expanded="open === 'tasks'"
              :aria-controls="open === 'tasks' ? panelId : undefined"
              :aria-label="'选择任务，' + taskTitle + (count > 1 ? '，' + count + ' 项' : '')"
              @click="show('tasks')"
            >
              <Layers class="lead" :size="18" aria-hidden="true" />
              <span class="selection">{{ taskTitle }}</span>
              <span v-if="count > 1" class="count">{{ count }} 项</span>
              <ChevronDown :size="15" aria-hidden="true" />
            </button>
          </div>
          <NButton
            ref="startButton"
            round
            type="primary"
            :disabled="controlsBlocked"
            @click="start"
          >
            <template #icon><Play :size="14" fill="currentColor" aria-hidden="true" /></template>
            开始专注
          </NButton>
        </div>
      </template>
      <section
        v-if="open"
        :id="panelId"
        ref="panel"
        class="start-panel"
        :class="{ 'task-panel': open === 'tasks' && options.length > 0 }"
        role="dialog"
        tabindex="-1"
        :aria-labelledby="panelId + '-label'"
        @keydown.esc.stop.prevent="close(true)"
      >
        <header>
          <strong :id="panelId + '-label'">{{ open === 'mode' ? '计时方式' : '选择任务' }}</strong>
          <button
            v-if="open === 'tasks' && multi && parentIds.length"
            type="button"
            class="clear"
            :disabled="controlsBlocked"
            @click="changeParents([])"
          >
            清空已选
          </button>
          <button type="button" class="close" aria-label="关闭" @click="close(true)">
            <X :size="18" />
          </button>
        </header>
        <div v-if="open === 'mode'" class="panel-options" role="group" aria-label="计时模式">
          <button
            v-for="mode in focusModes"
            :key="mode"
            type="button"
            class="choice"
            :aria-pressed="session.mode === mode"
            :disabled="controlsBlocked"
            @click="setMode(mode)"
          >
            {{ focusModeLabels[mode]
            }}<Check v-if="session.mode === mode" :size="17" aria-hidden="true" />
          </button>
          <div v-if="session.mode === 'countdown'" class="duration">
            <button
              v-for="preset in focusPresets"
              :key="preset"
              type="button"
              :aria-pressed="minutes === preset"
              :disabled="controlsBlocked"
              @click="emit('minutes', preset)"
            >
              {{ preset }} 分
            </button>
            <NInputNumber
              :value="minutes"
              :show-button="false"
              :disabled="controlsBlocked"
              :input-props="{ inputmode: 'numeric', 'aria-label': '自定义分钟' }"
              @update:value="emit('minutes', $event)"
            >
              <template #suffix>分</template>
            </NInputNumber>
          </div>
        </div>
        <template v-else>
          <div class="task-modes" role="group" aria-label="任务模式">
            <button
              type="button"
              :aria-pressed="!multi"
              :disabled="controlsBlocked"
              @click="multi && configureSelection({ selectionMode: 'single' })"
            >
              单任务<Check v-if="!multi" :size="15" aria-hidden="true" />
            </button>
            <button
              type="button"
              :aria-pressed="multi"
              :disabled="controlsBlocked"
              @click="!multi && configureSelection({ selectionMode: 'multi' })"
            >
              多任务<Check v-if="multi" :size="15" aria-hidden="true" />
            </button>
          </div>
          <label v-if="options.length > 5" class="search">
            <Search :size="16" aria-hidden="true" />
            <input
              v-model="search"
              type="search"
              aria-label="搜索任务"
              placeholder="搜索父任务或子任务"
            />
          </label>
          <div :key="multi ? 'multi' : 'single'" class="panel-options">
            <button
              v-if="!multi"
              type="button"
              class="choice free"
              :disabled="controlsBlocked"
              :aria-pressed="!session.selectedTaskId"
              @click="selectTask('')"
            >
              自由专注<Check v-if="!session.selectedTaskId" :size="17" aria-hidden="true" />
            </button>
            <p v-if="!visibleOptions.length" class="muted">
              {{ search ? '没有匹配的任务' : '暂无可选父任务' }}
            </p>
            <div v-for="group in visibleOptions" :key="group.task.id" class="task-group">
              <label class="parent-option">
                <input
                  :type="multi ? 'checkbox' : 'radio'"
                  :name="multi ? undefined : panelId"
                  :value="group.task.id"
                  :checked="checked(group.task.id)"
                  :disabled="controlsBlocked || tasksUnavailable"
                  @change="choose(group.task.id)"
                />
                <span>{{ group.task.title }}</span>
              </label>
              <div
                v-if="checked(group.task.id) && group.children.length"
                class="focus-subtask-options"
                role="group"
                :aria-label="group.task.title"
              >
                <label v-if="multi && group.children.length > 1" class="group-toggle">
                  <input
                    type="checkbox"
                    :checked="group.selected.length === group.children.length"
                    :indeterminate="
                      !!group.selected.length && group.selected.length !== group.children.length
                    "
                    :disabled="controlsBlocked"
                    @change="
                      setChecked(group.children, group.selected.length !== group.children.length)
                    "
                  />
                  全选（{{ group.selected.length }}/{{ group.children.length }}）
                </label>
                <label v-for="child in group.children" :key="child.id">
                  <input
                    type="checkbox"
                    :checked="!excluded.has(child.id)"
                    :disabled="controlsBlocked"
                    @change="setChecked([child], excluded.has(child.id))"
                  />
                  <span>{{ child.title }}</span>
                </label>
              </div>
            </div>
          </div>
        </template>
        <NButton block round type="primary" @click="close(true)">完成</NButton>
      </section>
    </NPopover>
  </div>
</template>

<style scoped>
.start-controls {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: inherit;
}
.start-triggers,
.start-triggers button,
.start-panel header,
.start-panel button:not(.n-button),
.search,
.task-group label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.start-triggers button,
.start-panel button:not(.n-button) {
  justify-content: center;
  border: 0;
  color: var(--heading);
  background: transparent;
  font-size: 14px;
  font-weight: 550;
}
.start-triggers button {
  min-height: 44px;
  padding-inline: 12px;
  border-radius: 22px;
  white-space: nowrap;
}
.start-triggers button:first-child {
  position: relative;
  flex: none;
}
.start-triggers button:first-child::after {
  position: absolute;
  content: '';
  right: -5px;
  width: 1px;
  height: 20px;
  background: var(--line);
}
.start-triggers button:last-child {
  max-width: 260px;
}
.start-triggers svg,
.count {
  flex: none;
}
.start-triggers svg:last-child {
  color: var(--muted);
}
.selection {
  text-overflow: ellipsis;
  overflow: hidden;
}
.count {
  background: var(--surface-2);
  font-size: 12px;
  padding: 2px 7px;
  border-radius: 12px;
}
.start-triggers button:hover:enabled,
.start-triggers button[aria-expanded='true'],
.start-panel button:not(.n-button):hover:enabled,
.start-panel button[aria-pressed='true'],
.task-group label:hover {
  background: var(--surface-2);
}
.start-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(344px, calc(100vw - 24px));
  /* Reserve space for the dock and popover gap on short landscape screens. */
  max-height: min(380px, 42dvh, 50dvh - 46px);
  padding: 14px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 18px;
  box-shadow:
    0 8px 32px #27231a1a,
    0 1px 4px #27231a0a;
  outline: none;
}
.task-panel {
  height: 380px;
}
.task-panel .panel-options {
  flex: 1;
}
.start-panel header strong {
  margin-right: auto;
}
.start-panel header {
  justify-content: space-between;
  padding-left: 6px;
  font-size: 16px;
}
.start-panel .close {
  width: 30px;
  height: 30px;
  border-radius: 50%;
}
.start-panel > .n-button {
  flex: none;
  min-height: 38px;
}
.panel-options {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.start-panel .choice,
.task-group label {
  width: 100%;
  min-height: 38px;
  padding: 6px 10px;
  border-radius: 9px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.start-panel button.choice {
  justify-content: space-between;
}
.start-panel button.clear {
  color: var(--muted);
  border-radius: 8px;
  min-height: 30px;
  font-size: 13px;
}
.task-modes,
.duration {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.duration {
  grid-template-columns: repeat(3, 1fr) 1.45fr;
  margin: 10px 0 2px;
}
.start-panel .task-modes button,
.start-panel .duration button {
  border: 1px solid var(--line);
  min-height: 36px;
  border-radius: 9px;
  font-size: 13px;
  padding: 0;
}
.start-panel .task-modes button[aria-pressed='true'],
.start-panel .duration button[aria-pressed='true'] {
  border-color: var(--heading);
}
.search {
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--surface-2);
}
.search input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  font: inherit;
}
.task-group input {
  width: 16px;
  height: 16px;
  flex: none;
  margin: 0;
  accent-color: var(--heading);
}
.parent-option {
  font-weight: 600;
}
.focus-subtask-options {
  padding-left: 22px;
}
.focus-subtask-options label {
  font-size: 13px;
  min-height: 34px;
}
.muted {
  text-align: center;
}
@container focus-timer (width < 510px) {
  .start-triggers .lead,
  .count {
    display: none;
  }
  .start-triggers button {
    padding-inline: 8px;
    gap: 3px;
    font-size: 13px;
  }
}
@container focus-timer (width < 355px) {
  .start-triggers button {
    padding-inline: 5px;
  }
  .start-dock :deep(.n-button__icon) {
    display: none;
  }
}
@media (height < 650px) {
  .start-panel {
    gap: 6px;
    padding: 8px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .start-panel .panel-options {
    flex: none;
    overflow: visible;
  }
}
</style>
