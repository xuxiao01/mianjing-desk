<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, ChevronRight, MoreHorizontal } from 'lucide-vue-next';
import { NDropdown, type DropdownOption } from 'naive-ui';
import type { FocusTask } from './focusTasks';

const props = defineProps<{
  task: FocusTask;
  duration: string;
  roundNote?: string;
  saving?: boolean;
  progress?: string;
  expanded?: boolean;
  canAddChild?: boolean;
  hasChildren?: boolean;
  toggleBlock?: string;
}>();
const emit = defineEmits<{
  toggle: [];
  rename: [trigger: HTMLButtonElement];
  remove: [trigger: HTMLButtonElement];
  addChild: [trigger: HTMLButtonElement];
  expand: [];
}>();

const menuOpen = ref(false);
const menuTrigger = ref<HTMLButtonElement>();
const taskLocked = computed(() => !!props.roundNote || !!props.saving);
const options = computed<DropdownOption[]>(() =>
  [
    ...(props.canAddChild ? [{ label: '添加子任务', key: 'add-child' }] : []),
    { label: '改名', key: 'rename' },
    { label: props.hasChildren ? '删除（请先删除子任务）' : '删除', key: 'remove' },
  ].map((option) => {
    const disabled = taskLocked.value || (option.key === 'remove' && !!props.hasChildren);
    return {
      ...option,
      disabled,
      props: { role: 'menuitem', 'aria-disabled': disabled ? 'true' : 'false' },
    };
  }),
);

function selectAction(action: string | number) {
  menuOpen.value = false;
  if (!menuTrigger.value || taskLocked.value) return;
  if (action === 'rename') emit('rename', menuTrigger.value);
  if (action === 'remove' && !props.hasChildren) emit('remove', menuTrigger.value);
  if (action === 'add-child' && props.canAddChild) emit('addChild', menuTrigger.value);
}
</script>

<template>
  <li :class="{ 'is-done': task.completedAt !== null }">
    <div class="task-row">
      <button
        :id="'focus-task-toggle-' + task.id"
        type="button"
        class="task-toggle"
        :aria-label="`${task.completedAt === null ? '完成' : '恢复待办'} ${task.title}`"
        :disabled="taskLocked || !!toggleBlock"
        :title="toggleBlock"
        @click="emit('toggle')"
      >
        <span class="task-circle" aria-hidden="true">
          <Check v-if="task.completedAt !== null" :size="13" :stroke-width="2.5" />
        </span>
      </button>
      <div class="task-main">
        <div class="task-name">
          <button
            v-if="hasChildren"
            class="task-expand"
            type="button"
            :aria-label="(expanded ? '收起 ' : '展开 ') + task.title + '的子任务'"
            :aria-expanded="expanded"
            @click="emit('expand')"
          >
            <ChevronRight :size="16" aria-hidden="true" />
          </button>
          <span class="task-title">{{ task.title }}</span>
        </div>
        <span v-if="progress || toggleBlock" class="task-note">
          {{ [progress, toggleBlock].filter(Boolean).join(' · ') }}
        </span>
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
    </div>
    <slot />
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
li:last-child > .task-row {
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
.is-done > .task-row .task-circle {
  border-color: var(--heading);
  background: var(--heading);
  color: var(--surface);
}
.task-main {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.task-name {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.task-expand {
  flex: none;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
}
.task-expand:hover {
  background: var(--surface-2);
}
.task-expand[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
.task-title {
  color: var(--text);
  font-size: 15px;
  font-weight: 550;
  overflow-wrap: anywhere;
}
.is-done > .task-row .task-title,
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
