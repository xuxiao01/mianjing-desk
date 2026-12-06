<script lang="ts">
import type { MasteryTone } from './MasteryPill.vue';

export interface MasteryOption {
  value: string;
  label: string;
  tone: MasteryTone;
}
</script>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { NPopover } from 'naive-ui';
import MasteryPill from './MasteryPill.vue';

const props = defineProps<{
  title: string;
  value: string;
  options: readonly MasteryOption[];
  busy?: boolean;
  save: (value: string) => boolean | Promise<boolean>;
}>();
const emit = defineEmits<{ overlay: [open: boolean] }>();
const open = ref(false);
const saving = ref(false);
const busy = computed(() => props.busy || saving.value);
const selected = computed(() => props.options.find((option) => option.value === props.value));
const trigger = ref<HTMLButtonElement>();
const menu = ref<HTMLDivElement>();
watch(open, async (value) => {
  emit('overlay', value);
  if (!value) return;
  await nextTick();
  (
    menu.value?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ||
    menu.value?.querySelector<HTMLButtonElement>('button')
  )?.focus();
});
onBeforeUnmount(() => {
  if (open.value) emit('overlay', false);
});

function hide() {
  open.value = false;
  void nextTick(() => {
    if (trigger.value?.isConnected) trigger.value.focus({ preventScroll: true });
  });
}

async function select(value: string) {
  if (busy.value) return;
  saving.value = true;
  try {
    if (value === props.value || (await props.save(value))) hide();
  } finally {
    saving.value = false;
  }
}

function navigate(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    hide();
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const items = [...(menu.value?.querySelectorAll<HTMLButtonElement>('button') || [])];
  if (!items.length) return;
  event.preventDefault();
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  const index =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[index]?.focus();
}
</script>

<template>
  <NPopover
    :show="open"
    trigger="click"
    placement="bottom-start"
    @update:show="!busy && (open = $event)"
  >
    <template #trigger>
      <button
        ref="trigger"
        type="button"
        class="cell-edit mastery-edit"
        :disabled="busy"
        :aria-busy="busy"
        :aria-expanded="open"
        aria-haspopup="menu"
        :aria-label="'编辑' + title + '的掌握程度'"
        :title="selected?.label"
        @keydown.down.prevent="!busy && (open = true)"
        @keydown.esc="open && navigate($event)"
      >
        <MasteryPill
          :label="value ? (selected?.label ?? '—') : '—'"
          :tone="selected?.tone ?? 'neutral'"
        />
      </button>
    </template>
    <div
      ref="menu"
      class="mastery-edit-menu"
      role="menu"
      aria-label="设置掌握程度"
      @keydown="navigate"
    >
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        role="menuitemradio"
        :aria-checked="option.value === value"
        :disabled="busy"
        @click="select(option.value)"
      >
        <MasteryPill :label="option.label" :tone="option.tone" />
        <span v-if="option.value === value" aria-hidden="true">✓</span>
      </button>
      <small v-if="busy">正在保存…</small>
    </div>
  </NPopover>
</template>
<style scoped>
.mastery-edit-menu {
  display: grid;
  gap: 4px;
  min-width: 156px;
}
.mastery-edit-menu :deep(.mastery-badge) {
  padding: 3px 10px;
  font-size: 16px;
  line-height: 22px;
}
.mastery-edit-menu button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 36px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--primary);
  cursor: pointer;
}
.mastery-edit-menu button:hover,
.mastery-edit-menu button:focus-visible {
  background: var(--surface-2);
  outline: 2px solid var(--primary-line);
}
.mastery-edit-menu button:disabled {
  opacity: 0.6;
  cursor: wait;
}
.mastery-edit-menu small {
  color: var(--muted);
  font-size: 12px;
  padding: 4px 8px;
}
</style>
