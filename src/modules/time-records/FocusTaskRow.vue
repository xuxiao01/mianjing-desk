<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, MoreHorizontal } from 'lucide-vue-next';
import { NDropdown, type DropdownOption } from 'naive-ui';
import type { FocusTask } from './focusTasks';

const props = defineProps<{
  task: FocusTask;
  duration: string;
  roundNote?: string;
  saving?: boolean;
}>();
const emit = defineEmits<{
  toggle: [];
  rename: [trigger: HTMLButtonElement];
  remove: [trigger: HTMLButtonElement];
}>();

const menuOpen = ref(false);
const menuTrigger = ref<HTMLButtonElement>();
const taskLocked = computed(() => !!props.roundNote || !!props.saving);
const options = computed<DropdownOption[]>(() =>
  [
    { label: '改名', key: 'rename' },
    { label: '删除', key: 'remove' },
  ].map((option) => ({
    ...option,
    disabled: taskLocked.value,
    props: { role: 'menuitem', 'aria-disabled': taskLocked.value ? 'true' : 'false' },
  })),
);

function selectAction(action: string | number) {
  menuOpen.value = false;
  if (!menuTrigger.value || taskLocked.value) return;
  if (action === 'rename') emit('rename', menuTrigger.value);
  if (action === 'remove') emit('remove', menuTrigger.value);
}
</script>

<template>
  <li class="task-row" :class="{ 'is-done': task.completedAt !== null }">
    <button
      type="button"
      class="task-toggle"
      :aria-label="`${task.completedAt === null ? '完成' : '恢复待办'} ${task.title}`"
      :disabled="taskLocked"
      @click="emit('toggle')"
    >
      <span class="task-circle" aria-hidden="true">
        <Check v-if="task.completedAt !== null" :size="13" :stroke-width="2.5" />
      </span>
    </button>
    <div class="task-main">
      <span class="task-title">{{ task.title }}</span>
      <span v-if="roundNote" class="task-note">{{ roundNote }}</span>
    </div>
    <span class="task-duration">{{ duration }}</span>
    <NDropdown
      v-model:show="menuOpen"
      trigger="click"
      placement="bottom-end"
      :options="options"
      :menu-props="() => ({ role: 'menu', 'aria-label': task.title + '的操作' })"
      @select="selectAction"
    >
      <button
        ref="menuTrigger"
        type="button"
        class="task-menu-trigger"
        :aria-label="task.title + '的更多操作'"
        :disabled="saving"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        :title="roundNote ? '本轮结束后可改名或删除' : '更多操作'"
        @keydown.down.prevent="menuOpen = true"
      >
        <MoreHorizontal :size="19" aria-hidden="true" />
      </button>
    </NDropdown>
  </li>
</template>

<style scoped>
.task-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) minmax(0, auto) auto;
  align-items: center;
  gap: 8px;
  min-height: 58px;
  padding: 6px 12px 6px 0;
  border-bottom: 1px solid var(--line);
}
.task-row:last-child {
  border-bottom: 0;
}
.task-toggle,
.task-menu-trigger {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--heading);
}
.task-toggle:focus-visible,
.task-menu-trigger:focus-visible {
  outline-offset: -2px;
}
.task-menu-trigger {
  color: var(--muted);
}
.task-menu-trigger:hover,
.task-menu-trigger[aria-expanded='true'] {
  background: var(--surface-2);
  color: var(--heading);
}
.task-circle {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 1.5px solid var(--muted);
  border-radius: 50%;
}
.task-toggle:not(:disabled):hover .task-circle {
  border-color: var(--heading);
  box-shadow: 0 0 0 4px var(--surface-2);
}
.is-done .task-circle {
  border-color: var(--heading);
  background: var(--heading);
  color: var(--surface);
}
.task-main {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.task-title {
  color: var(--text);
  font-size: 15px;
  font-weight: 550;
  overflow-wrap: anywhere;
}
.is-done .task-title,
.task-note {
  color: var(--muted);
}
.task-note {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.task-duration {
  max-width: 154px;
  color: var(--text);
  font-size: 14px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  text-align: end;
}
@media (max-width: 760px) {
  .task-row {
    gap: 5px;
    padding-inline-end: 6px;
  }
  .task-duration {
    max-width: 100px;
    font-size: 13px;
  }
}
</style>
