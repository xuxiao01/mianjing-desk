<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { NPopover } from 'naive-ui';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-vue-next';
defineProps<{ name: string; disabled?: boolean; editLabel?: string }>();
const emit = defineEmits<{ edit: [trigger: HTMLElement]; remove: [trigger: HTMLElement] }>();
const open = ref(false);
const trigger = ref<HTMLButtonElement>();
const menu = ref<HTMLDivElement>();
async function show(value: boolean) {
  open.value = value;
  if (value) {
    await nextTick();
    menu.value?.querySelector<HTMLElement>('button')?.focus();
  }
}
function close() {
  open.value = false;
  trigger.value?.focus();
}
function select(action: 'edit' | 'remove') {
  open.value = false;
  if (trigger.value) {
    if (action === 'edit') emit('edit', trigger.value);
    else emit('remove', trigger.value);
  }
}
function key(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    close();
  } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    const buttons = [...menu.value!.querySelectorAll<HTMLButtonElement>('button')];
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[index]?.focus();
  }
}
</script>
<template>
  <NPopover
    :show="open"
    trigger="click"
    placement="bottom-end"
    :show-arrow="false"
    @update:show="!disabled && show($event)"
  >
    <template #trigger>
      <button
        ref="trigger"
        type="button"
        class="notebook-menu-trigger"
        :aria-label="name + '的更多操作'"
        aria-haspopup="menu"
        :aria-expanded="open"
        :disabled="disabled"
        @keydown.down.prevent="!disabled && show(true)"
      >
        <MoreHorizontal :size="20" aria-hidden="true" />
      </button>
    </template>
    <div ref="menu" class="notebook-menu" role="menu" :aria-label="name + '的操作'" @keydown="key">
      <button type="button" role="menuitem" :disabled="disabled" @click="select('edit')">
        <Pencil :size="15" aria-hidden="true" />{{ editLabel ?? '编辑' }}
      </button>
      <button
        type="button"
        role="menuitem"
        class="delete-action"
        :disabled="disabled"
        @click="select('remove')"
      >
        <Trash2 :size="15" aria-hidden="true" />删除
      </button>
    </div>
  </NPopover>
</template>
<style scoped>
.notebook-menu-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
}
.notebook-menu-trigger:hover,
.notebook-menu-trigger[aria-expanded='true'] {
  background: var(--surface-2);
  color: var(--text);
}
.notebook-menu {
  min-width: 132px;
  display: grid;
  gap: 2px;
}
.notebook-menu button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 36px;
  padding: 6px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  text-align: left;
  font-size: 14px;
}
.notebook-menu button:hover {
  background: var(--surface-2);
}
.notebook-menu .delete-action {
  color: var(--danger);
}
</style>
